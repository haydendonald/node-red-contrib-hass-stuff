import * as NodeRED from "node-red";
import { assignBaseNode } from "../baseNode";
import { BoostMobileDataLeftNode, BoostMobileDataLeftNodeConfig } from "./BoostMobileDataLeftTypes";
import { ConnectionsConfigNode } from "../Connections/connectionsTypes";
import { getEntityId } from "../utility";

const MS_PER_MONTH = 1000 * 60 * 60 * 24 * 30.44;
const TO_GB: Record<string, number> = { MB: 1 / 1024, GB: 1, TB: 1024 };

type DataBalances = ReturnType<typeof parseDataBalances>;

//Parse the data balances from the Boost Mobile notification message.
//Pure function (pass `now` in for testing). Returns no balances if the text is missing or doesn't match.
function parseDataBalances(msg: any, now: number = Date.now()) {
    const text = msg?.payload?.event?.text;
    const regex = /(\d+(?:\.\d+)?)\s*(GB|MB|TB)\s+[^\n]*?\s+expires\s+(\d{2})\/(\d{2})\/(\d{4})/gi;

    const balances = (typeof text === "string" ? [...text.matchAll(regex)] : [])
        .map(([, amount, unit, day, month, year]: string[]) => ({
            left: parseFloat(amount) * TO_GB[unit.toUpperCase()],
            ends: new Date(Number(year), Number(month) - 1, Number(day)),
        }))
        //Drop anything whose expiry day has fully passed
        .filter(({ ends }) => new Date(ends).setHours(23, 59, 59, 999) >= now)
        .map((b) => {
            //Months remaining (rounded up, minimum 1) -> GB to use per month
            const monthsLeft = Math.max(1, Math.ceil((b.ends.getTime() - now) / MS_PER_MONTH));
            return { ...b, monthsLeft, perMonth: b.left / monthsLeft };
        });

    return {
        total: balances.reduce((sum, b) => sum + b.left, 0),
        perMonth: balances.reduce((sum, b) => sum + b.perMonth, 0),
        balances,
    };
}

//Start (midnight) of the current billing period, as epoch ms.
//Clamps startDay for short months (e.g. startDay 31 in February -> 28th/29th).
function getPeriodStart(now: Date, startDay: number): number {
    const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

    let start = new Date(now.getFullYear(), now.getMonth(), Math.min(startDay, daysIn(now.getFullYear(), now.getMonth())));
    if (start > now) {
        const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        start = new Date(prev.getFullYear(), prev.getMonth(), Math.min(startDay, daysIn(prev.getFullYear(), prev.getMonth())));
    }
    return start.getTime();
}

export = function BoostMobileDataLeftNode(RED: NodeRED.NodeAPI) {
    function register(this: BoostMobileDataLeftNode, config: BoostMobileDataLeftNodeConfig) {
        const self = this;

        RED.nodes.createNode(this, config);
        assignBaseNode(this);

        //Used for entity names/ids. Falls back to the node id so unnamed nodes don't collide.
        const name = self.name || self.id;

        //Validate the config
        const startDay = Number(config.startDay);
        let hasValidationError: boolean = false;
        if (config.connectionsConfigNode === undefined || config.connectionsConfigNode === "") { self.error("Connections config node is required"); hasValidationError = true; }
        if (!Number.isInteger(startDay) || startDay < 1 || startDay > 31) { self.error("Start day must be a whole number between 1 and 31"); hasValidationError = true; }
        if (config.shortcutsEvent === undefined || config.shortcutsEvent === "") { self.error("Shortcuts event is required"); hasValidationError = true; }
        if (config.notificationId === undefined || config.notificationId === "") { self.error("Notification target is required"); hasValidationError = true; }
        if (hasValidationError) { return; }

        const connectionsConfigNode = RED.nodes.getNode(config.connectionsConfigNode) as ConnectionsConfigNode | null;
        if (!connectionsConfigNode) { self.error("Connections config node could not be found"); return; }

        //Remembered state. Each value is backed by an entity so it survives restarts.
        //The setters are no-ops until HASS is ready.
        let hassReady = false;
        let initialRequestSent = false;

        //Data (GB) left in total, as of the last reading
        let setDataLeftTotal: (value: number) => void = () => { };

        //Data (GB) used so far this period
        let setDataUsedMonth: (value: number) => void = () => { };

        //Data (GB) left of this period's allowance
        let setDataLeftMonth: (value: number) => void = () => { };

        //Total data (GB) we started this period with (-1 = not set yet)
        let setDataStartMonth: (value: number) => void = () => { };
        let dataStartMonth = -1;

        //Allowance (GB) for this period, fixed when the period starts
        let setMonthAllowance: (value: number) => void = () => { };
        let monthAllowance = 0;

        //Start of the current billing period (epoch ms)
        let setPeriodStart: (value: number) => void = () => { };
        let periodStartMs = 0;

        //Highest notification level (0, 50, 80, 100) already sent this period
        let setLastNotifiedLevel: (value: number) => void = () => { };
        let lastNotifiedLevel = 0;

        //Press the button to request the current data usage
        let requestDataUsage: () => void = () => { };

        //Interval to keep requesting the data usage every 6 hours
        const interval = setInterval(() => {
            requestDataUsage();
        }, 6 * 60 * 60 * 1000);

        //Clean up
        this.on("close", () => {
            clearInterval(interval);
            delete connectionsConfigNode.hassEventCallbacks[self.id];
            delete connectionsConfigNode.hassEventReadyCallbacks[self.id];
        });

        //When HASS is ready
        connectionsConfigNode.hassEventReadyCallbacks[this.id] = function (msg: NodeRED.NodeMessage) {
            //Add a button to request the current data usage
            requestDataUsage = connectionsConfigNode.addHASSButton({
                friendlyName: `${name} - Request Data Usage`,
                id: getEntityId("button", `${name}_request_data_usage`),
                pressedCallback: () => {
                    sendNotification("Requesting to get the data from Boost Mobile", config.shortcutsEvent,
                        {
                            tag: config.shortcutsEvent,
                            push: {
                                sound: "none",
                                "interruption-level": "passive"
                            }
                        }
                    );
                }
            });

            //Add a button to reset all entities
            connectionsConfigNode.addHASSButton({
                friendlyName: `${name} - Reset`,
                id: getEntityId("button", `${name}_reset`),
                pressedCallback: () => {
                    dataStartMonth = -1;
                    monthAllowance = 0;
                    periodStartMs = 0;
                    lastNotifiedLevel = 0;

                    setDataUsedMonth(0);
                    setDataStartMonth(-1);
                    setDataLeftMonth(0);
                    setDataLeftTotal(0);
                    setMonthAllowance(0);
                    setPeriodStart(0);
                    setLastNotifiedLevel(0);
                }
            });

            //Add a number to keep track of the data we have used this period
            setDataUsedMonth = connectionsConfigNode.addHASSSensor({
                friendlyName: `${name} - Used Data This Month`,
                type: "number",
                id: `${name}_used_data_month`,
                defaultState: 0
            });

            //Add a number to keep track of the start data (left total) for this period
            setDataStartMonth = connectionsConfigNode.addHASSSensor({
                friendlyName: `${name} - Start Data This Month`,
                type: "number",
                id: `${name}_start_data_month`,
                defaultState: -1,
                creationCallback: (state) => {
                    dataStartMonth = state;
                },
                changedCallback: (state) => {
                    dataStartMonth = state;
                }
            });

            //Add a number to keep track of the allowance left this period
            setDataLeftMonth = connectionsConfigNode.addHASSSensor({
                friendlyName: `${name} - Left Data This Month`,
                type: "number",
                id: `${name}_left_data_month`,
                defaultState: 0
            });

            //Add a number to keep track of the total data left
            setDataLeftTotal = connectionsConfigNode.addHASSSensor({
                friendlyName: `${name} - Left Data Total`,
                type: "number",
                id: `${name}_left_data_total`,
                defaultState: 0
            });

            //Add a number to keep track of the allowance (GB) for this period
            setMonthAllowance = connectionsConfigNode.addHASSSensor({
                friendlyName: `${name} - Allowance This Month`,
                type: "number",
                id: `${name}_allowance_month`,
                defaultState: 0,
                creationCallback: (state) => {
                    monthAllowance = state;
                },
                changedCallback: (state) => {
                    monthAllowance = state;
                }
            });

            //Add a number to keep track of when this period started (epoch ms)
            setPeriodStart = connectionsConfigNode.addHASSSensor({
                friendlyName: `${name} - Period Start`,
                type: "number",
                id: `${name}_period_start`,
                defaultState: 0,
                creationCallback: (state) => {
                    periodStartMs = state;
                },
                changedCallback: (state) => {
                    periodStartMs = state;
                }
            });

            //Add a number to keep track of the last notification level sent this period
            setLastNotifiedLevel = connectionsConfigNode.addHASSSensor({
                friendlyName: `${name} - Last Notified Level`,
                type: "number",
                id: `${name}_last_notified_level`,
                defaultState: 0,
                creationCallback: (state) => {
                    lastNotifiedLevel = state;
                },
                changedCallback: (state) => {
                    lastNotifiedLevel = state;
                }
            });

            hassReady = true;

            //Ask for a reading straight away rather than waiting for the first interval
            if (!initialRequestSent) {
                initialRequestSent = true;
                requestDataUsage();
            }
        }

        //When a state change happens in home assistant
        connectionsConfigNode.hassEventCallbacks[this.id] = function (msg: any) {

            //When we get the response back from boost
            if (msg?.payload?.event_type == config.shortcutsEvent) {
                //Ignore events until our entities exist and their state has been restored
                if (!hassReady) {
                    self.warn("Received Boost data before Home Assistant was ready, ignoring");
                    return;
                }

                update(parseDataBalances(msg));

                //Clear the request notification
                sendNotification("clear_notification", undefined,
                    {
                        tag: config.shortcutsEvent
                    }
                );
            }
        }

        //Send a notification to the target
        function sendNotification(message: string, title?: string, data?: any) {
            connectionsConfigNode!.sendCompanionNotification({
                entityIds: [config.notificationId],
                message,
                title,
                data
            });
        }

        //Update the data usage based on the parsed data balances
        function update(data: DataBalances) {
            //Nothing parsed (format changed, or everything has expired). Don't touch the state.
            if (data.balances.length === 0) {
                self.warn("No active data balances found in the Boost message");
                return;
            }

            setDataLeftTotal(data.total);

            const periodStart = getPeriodStart(new Date(), startDay);
            const toppedUp = dataStartMonth >= 0 && data.total > dataStartMonth;

            //New period (or first run / reset / top-up): take a fresh baseline
            if (dataStartMonth < 0 || periodStartMs < periodStart || toppedUp) {
                dataStartMonth = data.total;
                monthAllowance = data.perMonth;
                periodStartMs = periodStart;
                lastNotifiedLevel = 0;

                setDataStartMonth(dataStartMonth);
                setMonthAllowance(monthAllowance);
                setPeriodStart(periodStartMs);
                setLastNotifiedLevel(0);
            }

            const used = Math.max(0, dataStartMonth - data.total);
            setDataUsedMonth(used);
            setDataLeftMonth(Math.max(0, monthAllowance - used));

            //Work out which threshold we are at (compared against the allowance fixed at the start of the period)
            const level = used > monthAllowance ? 100
                : used > monthAllowance * 0.8 ? 80
                    : used > monthAllowance * 0.5 ? 50
                        : 0;

            //Only notify when we cross into a higher level
            if (level > lastNotifiedLevel) {
                lastNotifiedLevel = level;
                setLastNotifiedLevel(level);

                const text = `used ${used.toFixed(1)}GB of ${monthAllowance.toFixed(1)}GB. ${data.total.toFixed(1)}GB left in total.`;
                if (level === 100) {
                    sendNotification(`Over your monthly data allowance: ${text}`, "Data allowance exceeded!");
                }
                else {
                    sendNotification(`You have used over ${level}% of your monthly data allowance: ${text}`, "Data allowance warning!");
                }
            }
        }
    }

    RED.nodes.registerType("boost-mobile-data-left-node", register);
}
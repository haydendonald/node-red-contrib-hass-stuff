import * as NodeRED from "node-red";
import { assignBaseNode } from "../baseNode";
import { PingSensorNode, PingSensorNodeConfig } from "./pingSensorTypes";
import { ConnectionsConfigNode } from "../Connections/connectionsTypes";
import { getEntityId } from "../utility";
import * as ping from "ping";
import { probeArp } from "./arpProbe";

export = function PingSensorNode(RED: NodeRED.NodeAPI) {
    function register(this: PingSensorNode, config: PingSensorNodeConfig) {
        const self = this;

        //Validate the config
        let hasValidationError: boolean = false;
        if (!config.name) { self.error("Name is required"); hasValidationError = true; }
        if (!config.connectionsConfigNode) { self.error("Connections config node is required"); hasValidationError = true; }
        if (!config.ipAddress) { self.error("IP Address is required"); hasValidationError = true; }
        if (!config.interval || config.interval <= 0) { self.error("Interval must be a positive number"); hasValidationError = true; }
        if (!config.timeout || config.timeout <= 0) { self.error("Timeout must be a positive number"); hasValidationError = true; }
        if (hasValidationError) { return; }

        let offlineSince: Date | undefined | "onlineState" | "offlineState"; //When did we see the device go offline
        let interval: NodeJS.Timeout;
        let closed = false;
        const method = config.method || "both";
        const timeoutSec = Math.ceil(config.interval / 1000);

        //Try to ping the device to see if it is connected
        let attemptPing: () => Promise<void>;

        RED.nodes.createNode(this, config);
        assignBaseNode(this);

        const connectionsConfigNode = RED.nodes.getNode(config.connectionsConfigNode) as ConnectionsConfigNode;

        //When HASS is ready
        connectionsConfigNode.hassEventReadyCallbacks[this.id] = function (msg: NodeRED.NodeMessage) {
            //Add our sensor to track if the device is found
            const setState = connectionsConfigNode.addHASSSensor({
                friendlyName: `${self.name} - Connected`,
                type: "sensor",
                id: `${self.name}_connected`,
                defaultState: false
            });

            //Attempt to ping the device
            attemptPing = async () => {
                //Try each enabled method in order, stopping at the first that sees the device
                const probes: { name: "ping" | "arp", probe: () => Promise<boolean> }[] = [];
                if (method !== "arp") {
                    probes.push({
                        name: "ping",
                        probe: async () => (await ping.promise.probe(config.ipAddress, { timeout: timeoutSec, min_reply: 1 })).alive
                    });
                }
                if (method !== "ping") {
                    probes.push({
                        name: "arp",
                        probe: () => probeArp(config.ipAddress, timeoutSec, (msg) => self.warn(msg))
                    });
                }

                let seenBy: "ping" | "arp" | undefined;
                for (const p of probes) {
                    try {
                        if (await p.probe()) { seenBy = p.name; break; }
                    } catch (e) {
                        self.warn(`${p.name} check failed: ${e}`);
                    }
                }

                //If online then set it online and clear the offlineSince timestamp
                if (seenBy) {
                    if (offlineSince !== "onlineState") {
                        setState("Online", {
                            host: config.ipAddress,
                            method: seenBy
                        });
                        offlineSince = "onlineState";
                    }
                }
                //If it's offline
                else {
                    //Store the time it went offline for the first time
                    if (offlineSince === undefined || offlineSince === "onlineState") { offlineSince = new Date(); }

                    //If it's been offline for longer than the timeout change the state to offline
                    if (offlineSince !== "offlineState" && new Date().getTime() - offlineSince.getTime() >= config.timeout) {
                        setState("Offline", {
                            host: config.ipAddress
                        });
                        offlineSince = "offlineState";
                    }
                }

                //Reschedule the next ping attempt (unless the node was closed while we were probing)
                if (closed) { return; }
                clearTimeout(interval);
                interval = setTimeout(attemptPing, config.interval);
            }

            attemptPing();
        }

        //Cleanup on close
        this.on("close", function () {
            closed = true;
            if (interval) { clearTimeout(interval); }
        });
    }

    RED.nodes.registerType("ping-sensor-node", register);
}
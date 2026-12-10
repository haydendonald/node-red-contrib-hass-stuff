import * as NodeRED from "node-red";
import { assignBaseConfigNode } from "../baseConfigNode";
import { BinarySensorConfigNode, BinarySensorConfigNodeConfig, BinarySensorGroupMode, LuminanceGroupMode } from "./binarySensorTypes";
import { ConnectionsConfigNode } from "../Connections/connectionsTypes";
import { getEntityId } from "../utility";

type BinarySensorState = "on" | "off" | "unknown";

const INVALID_STATES = ["unknown", "unavailable"];

/** Split a comma separated list of entity ids */
function parseEntityIds(value?: string): string[] {
    if (!value) { return []; }
    return value.split(",").map(id => id.trim()).filter(id => id != "");
}

/**
 * Combine multiple binary sensor states the same way a Home Assistant binary_sensor group does
 * - any: on if at least one valid member is on, unknown if no member is valid
 * - all: on if every member is on, unknown if any member is unknown/unavailable
 */
function combineBinarySensorStates(states: string[], mode: BinarySensorGroupMode): string {
    if (states.length == 0) { return "unknown"; }
    if (states.every(state => state == "unavailable")) { return "unavailable"; }

    const valid = states.map(state => state !== undefined && !INVALID_STATES.includes(state));
    if (mode == "all") {
        if (!valid.every(v => v)) { return "unknown"; }
        return states.every(state => state == "on") ? "on" : "off";
    }

    if (!valid.some(v => v)) { return "unknown"; }
    return states.some(state => state == "on") ? "on" : "off";
}

/**
 * Combine multiple luminance states the same way a Home Assistant sensor group does (with ignore non numeric enabled)
 * Returns undefined if there are no numeric values
 */
function combineLuminanceStates(states: string[], mode: LuminanceGroupMode): number | undefined {
    const values = states.map(state => parseFloat(state)).filter(value => !isNaN(value));
    if (values.length == 0) { return undefined; }

    switch (mode) {
        case "min": return Math.min(...values);
        case "max": return Math.max(...values);
        case "median": {
            const sorted = [...values].sort((a, b) => a - b);
            const mid = Math.floor(sorted.length / 2);
            return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        }
        case "mean":
        default: return values.reduce((sum, value) => sum + value, 0) / values.length;
    }
}

/**
 * Build a state object representing the combined state of multiple entities.
 * If there is only one entity its state object is returned untouched so existing flows keep working
 */
function buildCombinedState(entityIds: string[], states: Record<string, any>, combinedState: any) {
    if (entityIds.length == 1) { return states[entityIds[0]]; }
    return {
        entity_id: entityIds.join(","),
        state: combinedState === undefined ? undefined : `${combinedState}`,
        attributes: {
            entity_id: entityIds
        },
        entities: states
    };
}

export = function BinarySensorConfigNode(RED: NodeRED.NodeAPI) {
    const register = function (this: BinarySensorConfigNode, config: BinarySensorConfigNodeConfig) {
        const self = this;

        const binarySensorEntities = parseEntityIds(config.binarySensorEntity);
        const luminanceEntities = parseEntityIds(config.luminanceEntity);
        const binarySensorMode: BinarySensorGroupMode = config.binarySensorMode || "any";
        const luminanceMode: LuminanceGroupMode = config.luminanceMode || "mean";

        //The state objects of each entity, keyed by entity id
        const binarySensorStates: Record<string, any> = {};
        const luminanceStates: Record<string, any> = {};

        //The combined state objects of all entities
        let binarySensorState: any;
        let luminanceState: any;
        let enabledState: string;

        let detectedTimeout: NodeJS.Timeout | undefined;
        let notDetectedTimeout: NodeJS.Timeout | undefined;

        const clearDetectedTimeout = () => { clearTimeout(detectedTimeout); detectedTimeout = undefined; };
        const clearNotDetectedTimeout = () => { clearTimeout(notDetectedTimeout); notDetectedTimeout = undefined; };

        let detectedState: BinarySensorState;

        let setDetectedState: (state: BinarySensorState) => void = (state: any) => {
            const handleOurState = (state: BinarySensorState) => {
                const msg = {
                    payload: {
                        binarySensorState,
                        enabledState,
                        luminanceState
                    }
                }

                if (state == "on") {
                    self.sendMsg([msg]);
                }
                else if (state == "off") {
                    self.sendMsg([undefined, msg]);
                };
            }

            detectedState = state;
            if (config.sendOnRedeploy) {
                handleOurState(detectedState);
            }

            //If it's the first time setting the detected state, add the sensor to Home Assistant
            const setHASS = connectionsConfigNode.addHASSSensor({
                friendlyName: `${self.name} - Detected`,
                type: "binary_sensor",
                id: `${self.name}_detected`,
                defaultState: state ?? "off",
                forceDefaultStateOnCreation: config.setDefaultOnRedeploy
            });

            //Update set detected state now that we added the sensor to Home Assistant
            setDetectedState = (state: BinarySensorState) => {
                if (detectedState == state) { return; }
                detectedState = state;
                setHASS(state);
                handleOurState(state);
            }
        }

        RED.nodes.createNode(self, config);
        assignBaseConfigNode(self);

        //When NodeRED redeploys
        self.on("close", function (done: any) {
            clearTimeout(detectedTimeout);
            clearTimeout(notDetectedTimeout);
            delete connectionsConfigNode.hassEventReadyCallbacks[self.id];
            delete connectionsConfigNode.hassEventStateChangeCallbacks[self.id];
            done();
        });

        const connectionsConfigNode = RED.nodes.getNode(config.connectionsConfigNode) as ConnectionsConfigNode;

        let errored = false;
        if (!config.connectionsConfigNode || !connectionsConfigNode) { self.error("Connections Config Node is required"); errored = true; }
        if (binarySensorEntities.length == 0) { self.error("Binary sensor entity is required"); errored = true; }
        if (config.enabledByDefault === undefined) { self.error("Enabled by default is required"); errored = true; }
        if (config.setDefaultOnRedeploy === undefined) { self.error("Set default on redeploy is required"); errored = true; }
        if (config.sendOnRedeploy === undefined) { self.error("Send on redeploy is required"); errored = true; }
        if (errored) { return; }

        //When HASS is ready
        connectionsConfigNode.hassEventReadyCallbacks[self.id] = function (msg: NodeRED.NodeMessage) {
            //Add the enabled input boolean
            connectionsConfigNode.addHASSInputBoolean({
                friendlyName: `${self.name} - Enabled`,
                id: getEntityId("input_boolean", `${self.name}_enabled`),
                defaultState: config.enabledByDefault ? "on" : "off",
                forceDefaultStateOnCreation: config.setDefaultOnRedeploy,
                creationCallback: (state: any, response: any) => {
                    enabledState = state;

                    //Get the current state of all the binary sensor and luminance entities, then handle once they have all returned
                    const pending = [
                        ...binarySensorEntities.map(id => ({ id, states: binarySensorStates })),
                        ...luminanceEntities.map(id => ({ id, states: luminanceStates }))
                    ];
                    let remaining = pending.length;
                    pending.forEach(({ id, states }) => {
                        connectionsConfigNode.getHASSEntityState(id, (payload, data) => {
                            states[id] = data?.data;
                            remaining--;
                            if (remaining == 0) {
                                updateCombinedStates();
                                handle();
                            }
                        });
                    });
                },
                changedCallback: (state: any, serviceData: any) => {
                    enabledState = state;
                    handle();
                }
            });
        }

        //When a state change happens in home assistant
        connectionsConfigNode.hassEventStateChangeCallbacks[self.id] = function (entityId: string, oldState: any, newState: any) {
            let changed = false;
            if (binarySensorEntities.includes(entityId)) {
                binarySensorStates[entityId] = newState;
                changed = true;
            }
            if (luminanceEntities.includes(entityId)) {
                luminanceStates[entityId] = newState;
                changed = true;
            }
            if (changed) {
                updateCombinedStates();
                handle();
            }
        }

        //Recalculate the combined binary sensor and luminance states from the individual entity states
        function updateCombinedStates() {
            binarySensorState = buildCombinedState(
                binarySensorEntities,
                binarySensorStates,
                combineBinarySensorStates(binarySensorEntities.map(id => binarySensorStates[id]?.state), binarySensorMode)
            );

            if (luminanceEntities.length > 0) {
                luminanceState = buildCombinedState(
                    luminanceEntities,
                    luminanceStates,
                    combineLuminanceStates(luminanceEntities.map(id => luminanceStates[id]?.state), luminanceMode)
                );
            }
        }

        function handle() {
            //Don't do anything if the sensor is disabled
            if (enabledState == "off") {
                return;
            }

            //Turn off if the luminance is not enough / too much
            const luminance = parseFloat(luminanceState?.state);
            const tooDark = !isNaN(luminance) && config.minBrightnessLevel && luminance < parseFloat(config.minBrightnessLevel);
            const tooBright = !isNaN(luminance) && config.maxBrightnessLevel && luminance > parseFloat(config.maxBrightnessLevel);
            if (tooDark || tooBright) {
                //Cancel any pending timers so a queued "on" doesn't fire after the luminance blocked it
                clearDetectedTimeout();
                clearNotDetectedTimeout();
                setDetectedState("off");
                return;
            }

            //Send the detected event
            //Only start the timer if we're not already on and one isn't already running,
            //so a change on another member / the luminance sensor doesn't restart the delay
            if (binarySensorState?.state == "on") {
                clearNotDetectedTimeout();
                if (detectedState == "on" || detectedTimeout) { return; }
                if (config.turnOnAfterMs) {
                    detectedTimeout = setTimeout(() => {
                        detectedTimeout = undefined;
                        setDetectedState("on");
                    }, parseInt(config.turnOnAfterMs));
                }
                else {
                    setDetectedState("on");
                }
            }

            //Send the not detected event
            if (binarySensorState?.state == "off") {
                clearDetectedTimeout();
                if (detectedState == "off" || notDetectedTimeout) { return; }
                if (config.turnOffAfterMs) {
                    notDetectedTimeout = setTimeout(() => {
                        notDetectedTimeout = undefined;
                        setDetectedState("off");
                    }, parseInt(config.turnOffAfterMs));
                }
                else {
                    setDetectedState("off");
                }
            }
        }
    }

    RED.nodes.registerType("binary-sensor-config-node", register);
}
import * as NodeRED from "node-red";
import { assignBaseConfigNode } from "../baseConfigNode";
import { BinarySensorConfigNode, BinarySensorConfigNodeConfig } from "./binarySensorTypes";
import { ConnectionsConfigNode } from "../Connections/connectionsTypes";
import { getEntityId } from "../utility";

type BinarySensorState = "on" | "off" | "unknown";

export = function BinarySensorConfigNode(RED: NodeRED.NodeAPI) {
    const register = function (this: BinarySensorConfigNode, config: BinarySensorConfigNodeConfig) {
        const self = this;

        let binarySensorState: any;
        let luminanceState: any;
        let enabledState: string;

        let detectedTimeout: NodeJS.Timeout;
        let notDetectedTimeout: NodeJS.Timeout;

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
                id: getEntityId("input_boolean", `${self.name}_detected`),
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
        if (!config.binarySensorEntity) { self.error("Binary sensor entity is required"); errored = true; }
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

                    //Get the current state of the binary sensor
                    connectionsConfigNode.getHASSEntityState(config.binarySensorEntity, (payload, data) => {
                        binarySensorState = data.data;

                        //If there is a luminance entity get it's state
                        if (config.luminanceEntity && config.luminanceEntity != "") {
                            connectionsConfigNode.getHASSEntityState(config.luminanceEntity, (payload, data) => {
                                luminanceState = data.data;
                                handle();
                            });
                        }
                        else {
                            handle();
                        }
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
            switch (entityId) {
                case config.binarySensorEntity: {
                    binarySensorState = newState;
                    handle();
                    break;
                }
                case config.luminanceEntity: {
                    luminanceState = newState;
                    handle();
                    break;
                }
            }
        }

        function handle() {
            //Don't do anything if the sensor is disabled
            if (enabledState == "off") {
                return;
            }

            //Turn off if the luminance is not enough
            if (luminanceState?.state !== undefined && config.minBrightnessLevel && parseInt(luminanceState.state) < parseInt(config.minBrightnessLevel)) { setDetectedState("off"); return; }

            //Turn off if the luminance is too much
            if (luminanceState?.state !== undefined && config.maxBrightnessLevel && parseInt(luminanceState.state) > parseInt(config.maxBrightnessLevel)) { setDetectedState("off"); return; }

            //Send the detected event
            if (binarySensorState.state == "on") {
                clearTimeout(notDetectedTimeout);
                if (config.turnOnAfterMs) {
                    clearTimeout(detectedTimeout);
                    detectedTimeout = setTimeout(() => {
                        setDetectedState("on");
                    }, parseInt(config.turnOnAfterMs));
                }
                else {
                    setDetectedState("on");
                }
            }

            //Send the not detected event
            if (binarySensorState.state == "off") {
                clearTimeout(detectedTimeout);
                if (config.turnOffAfterMs) {
                    clearTimeout(notDetectedTimeout);
                    notDetectedTimeout = setTimeout(() => {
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
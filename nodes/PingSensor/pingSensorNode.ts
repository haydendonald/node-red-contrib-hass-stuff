import * as NodeRED from "node-red";
import { assignBaseNode } from "../baseNode";
import { PingSensorNode, PingSensorNodeConfig } from "./pingSensorTypes";
import { ConnectionsConfigNode } from "../Connections/connectionsTypes";
import { getEntityId } from "../utility";
import * as ping from "ping";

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
                //Try to ping the device
                const res = await ping.promise.probe(config.ipAddress, {
                    timeout: Math.ceil(config.interval / 1000),
                    min_reply: 1,
                });

                //If online then set it online and clear the offlineSince timestamp
                if (res.alive) {
                    if (offlineSince !== "onlineState") {
                        console.log("ONLINE");
                        setState("Online", {
                            host: config.ipAddress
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
                        console.log("OFFLINE")
                        setState("Offline", {
                            host: config.ipAddress
                        });
                        offlineSince = "offlineState";
                    }
                }

                //Reschedule the next ping attempt
                clearInterval(interval);
                interval = setTimeout(attemptPing, config.interval);
            }

            attemptPing();
        }

        //Cleanup on close
        this.on("close", function () {
            if (interval) { clearTimeout(interval); }
        });
    }

    RED.nodes.registerType("ping-sensor-node", register);
}
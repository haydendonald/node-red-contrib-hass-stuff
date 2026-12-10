import * as NodeRED from "node-red";
import { BaseNode } from "../baseNode";
import { BaseConfigNode } from "../baseConfigNode";

//Node
export interface BinarySensorNodeConfig extends NodeRED.NodeDef {
    binarySensorConfigNode: string;
}
export interface BinarySensorNode extends BaseNode { }

//Config
/** How multiple binary sensors are combined. Matches Home Assistant's binary_sensor group "all" option */
export type BinarySensorGroupMode = "any" | "all";
/** How multiple luminance sensors are combined. Matches Home Assistant's sensor group types */
export type LuminanceGroupMode = "mean" | "median" | "min" | "max";

export interface BinarySensorConfigNodeConfig extends NodeRED.NodeDef {
    connectionsConfigNode: string;
    binarySensorEntity: string; //Comma separated list of entity ids
    binarySensorMode: BinarySensorGroupMode;
    luminanceEntity: string; //Comma separated list of entity ids
    luminanceMode: LuminanceGroupMode;
    minBrightnessLevel: string;
    maxBrightnessLevel: string;
    turnOffAfterMs: string;
    turnOnAfterMs: string;
    enabledByDefault: boolean;
    setDefaultOnRedeploy: boolean;
    sendOnRedeploy: boolean;
}
export interface BinarySensorConfigNode extends BaseConfigNode {}
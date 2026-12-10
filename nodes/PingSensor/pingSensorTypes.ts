import * as NodeRED from "node-red";
import { BaseNode } from "../baseNode";

export interface PingSensorNodeConfig extends NodeRED.NodeDef {
    connectionsConfigNode: string;
    ipAddress: string;
    interval: number;
    timeout: number;
    method?: PingSensorMethod; //Undefined on nodes deployed before this option existed, treated as "both"
}
export type PingSensorMethod = "ping" | "arp" | "both";
export interface PingSensorNode extends BaseNode { }
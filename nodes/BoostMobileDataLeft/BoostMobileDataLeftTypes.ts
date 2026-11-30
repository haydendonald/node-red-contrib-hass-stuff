import * as NodeRED from "node-red";
import { BaseNode } from "../baseNode";

export interface BoostMobileDataLeftNodeConfig extends NodeRED.NodeDef {
    connectionsConfigNode: string;
    startDay: number;
    notificationId: string;
    shortcutsEvent: string;
}
export interface BoostMobileDataLeftNode extends BaseNode { }
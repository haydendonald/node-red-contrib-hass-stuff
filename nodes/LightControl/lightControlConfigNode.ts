import * as NodeRED from "node-red";
import { LightControlConfigNode, LightControlConfigNodeConfig, ScenePresets } from "./lightControlTypes";
import { assignBaseConfigNode } from "../baseConfigNode";
import { ConnectionsConfigNode } from "../Connections/connectionsTypes";
import { getEntityId, parseEntityIds } from "../utility";

interface Scene {
    friendlyName: string;
    sceneName: string;
    brightnessPct: number;
    mode: "exact" | "palette"; //Only used when sceneName is a hass scene entity
}

/**
 * Combine the states of multiple lights the same way a Home Assistant light group does (all = false)
 * on if any light is on, unavailable if every light is unavailable, otherwise off
 * last_updated is the most recent update of any light
 */
function combineLightStates(entityIds: string[], states: Record<string, any>) {
    if (entityIds.length == 1) { return states[entityIds[0]]; }
    const members = entityIds.map(id => states[id]).filter(state => state !== undefined);
    if (members.length == 0) { return undefined; }

    let state = "off";
    if (members.some(member => member.state == "on")) { state = "on"; }
    else if (members.every(member => member.state == "unavailable")) { state = "unavailable"; }

    const lastUpdated = Math.max(...members.map(member => new Date(member.last_updated).getTime()).filter(time => !isNaN(time)));
    return {
        entity_id: entityIds.join(","),
        state,
        last_updated: isFinite(lastUpdated) ? new Date(lastUpdated).toISOString() : undefined,
        attributes: {
            entity_id: entityIds
        },
        entities: states
    };
}

export = function LightControlConfigNode(RED: NodeRED.NodeAPI) {
    const register = function (this: LightControlConfigNode, config: LightControlConfigNodeConfig) {
        const self = this;

        //The light entities to control, these can be lights or light groups
        const lightEntities = parseEntityIds(config.groupEntityId);
        const lightStates: Record<string, any> = {};

        let groupEntities: string[] = []; //The individual lights, with any light groups expanded to their members
        let currentState: any;
        let nightModeState: string;
        let currentSceneState: string;
        let sunState: string;
        let lastSentScene: string;

        let entitiesOnDuringNight: string[] = [];
        let entitiesOffDuringNight: string[] = [];

        let adaptiveInterval: NodeJS.Timeout;
        let adaptiveEnabledState: string;
        let adaptiveTransitionDoneAt: number;

        let setAdaptiveEnabledState: (state: "on" | "off" | "toggle") => void;

        let setLightHASS: ((state: string, extraAttributes?: any) => void) | undefined;
        let lightHASSState: string | undefined;

        let errored = false;
        if (lightEntities.length == 0) { this.error("Light Entity ID(s) is required"); errored = true; }
        if (!config.concentrateSettings) { this.error("Concentrate Settings is required"); errored = true; }
        if (!config.readSettings) { this.error("Read Settings is required"); errored = true; }
        if (!config.relaxSettings) { this.error("Relax Settings is required"); errored = true; }
        if (!config.restSettings) { this.error("Rest Settings is required"); errored = true; }
        if (!config.nightLightSettings) { this.error("Night Light Settings is required"); errored = true; }
        if (!config.nightSettings) { this.error("Night Settings is required"); errored = true; }

        //Check that all the scenes are following [scene] [brightnessPercent]
        const sceneRegex = /^[^\s]+ \d+( (exact|palette))?$/i;
        if (!sceneRegex.test(config.concentrateSettings)) { this.error("Concentrate Settings must be in the format [scene] [brightnessPercent] [exact|palette (optional)]"); errored = true; }
        if (!sceneRegex.test(config.readSettings)) { this.error("Read Settings must be in the format [scene] [brightnessPercent] [exact|palette (optional)]"); errored = true; }
        if (!sceneRegex.test(config.relaxSettings)) { this.error("Relax Settings must be in the format [scene] [brightnessPercent] [exact|palette (optional)]"); errored = true; }
        if (!sceneRegex.test(config.restSettings)) { this.error("Rest Settings must be in the format [scene] [brightnessPercent] [exact|palette (optional)]"); errored = true; }
        if (!sceneRegex.test(config.nightLightSettings)) { this.error("Night Light Settings must be in the format [scene] [brightnessPercent] [exact|palette (optional)]"); errored = true; }
        if (!sceneRegex.test(config.nightSettings)) { this.error("Night Settings must be in the format [scene] [brightnessPercent] [exact|palette (optional)]"); errored = true; }
        if (errored) { return; }

        //The apply mode is an optional third word, defaults to exact
        const parseMode = (settings: string): "exact" | "palette" => settings.split(" ")[2]?.toLowerCase() == "palette" ? "palette" : "exact";

        const scenes: Record<string, Scene> = {
            concentrate: {
                friendlyName: "Concentrate",
                sceneName: config.concentrateSettings.split(" ")[0],
                brightnessPct: parseInt(config.concentrateSettings.split(" ")[1]),
                mode: parseMode(config.concentrateSettings)
            },
            read: {
                friendlyName: "Read",
                sceneName: config.readSettings.split(" ")[0],
                brightnessPct: parseInt(config.readSettings.split(" ")[1]),
                mode: parseMode(config.readSettings)
            },
            relax: {
                friendlyName: "Relax",
                sceneName: config.relaxSettings.split(" ")[0],
                brightnessPct: parseInt(config.relaxSettings.split(" ")[1]),
                mode: parseMode(config.relaxSettings)
            },
            rest: {
                friendlyName: "Rest",
                sceneName: config.restSettings.split(" ")[0],
                brightnessPct: parseInt(config.restSettings.split(" ")[1]),
                mode: parseMode(config.restSettings)
            },
            nightLight: {
                friendlyName: "Night Light",
                sceneName: config.nightLightSettings.split(" ")[0],
                brightnessPct: parseInt(config.nightLightSettings.split(" ")[1]),
                mode: parseMode(config.nightLightSettings)
            },
            night: {
                friendlyName: "Night",
                sceneName: config.nightSettings.split(" ")[0],
                brightnessPct: parseInt(config.nightSettings.split(" ")[1]),
                mode: parseMode(config.nightSettings)
            }
        };

        /**
         * Parse a custom scene: [scene entity] [brightnessPercent (optional)] [exact|palette (optional)]
         * The friendly name is the full definition, so it can be read back from the current scene select after a restart
         */
        const parseCustomScene = (definition: string, brightnessPct?: number): Scene | undefined => {
            const match = /^(scene\.[a-z0-9_]+)( +\d+)?( +(exact|palette))?$/i.exec(definition.trim());
            if (!match) { return undefined; }
            const sceneName = match[1].toLowerCase();
            const pct = Math.max(1, Math.min(100, Math.round(brightnessPct ?? parseInt(match[2] || "100"))));
            const mode = match[4]?.toLowerCase() == "palette" ? "palette" : "exact";
            return { friendlyName: `${sceneName} ${pct} ${mode}`, sceneName, brightnessPct: pct, mode };
        };

        const getSceneFromFriendlyName = (friendlyName: string): Scene | undefined => {
            return Object.values(scenes).find(scene => scene.friendlyName === friendlyName) || parseCustomScene(friendlyName || "");
        };

        //The options of the current scene select, the last custom scene used is added on the end
        const baseSceneOptions = [...Object.values(scenes).map(scene => scene.friendlyName), "Adaptive"];
        const sceneOptions = [...baseSceneOptions];

        //Set the current scene select, adding it to the options if it is a custom scene
        const selectScene = (connections: ConnectionsConfigNode, name: string) => {
            currentSceneState = name;
            if (!baseSceneOptions.includes(name)) { sceneOptions.splice(baseSceneOptions.length, sceneOptions.length, name); }
            connections.sendHASSAction("select.select_option", { entity_id: [getEntityId("select", `${self.name}_current_scene`)] }, {
                option: name
            });
        };

        RED.nodes.createNode(this, config);
        assignBaseConfigNode(this);

        //When NodeRED redeploys
        self.on("close", function (done: any) {
            clearTimeout(adaptiveInterval);
            done();
        });

        const connectionsConfigNode = RED.nodes.getNode(config.connectionsConfigNode) as ConnectionsConfigNode;

        //When HASS is ready
        connectionsConfigNode.hassEventReadyCallbacks[this.id] = function (msg: NodeRED.NodeMessage) {
            //Add the adaptive mode enabled input boolean
            const setAdaptiveHASS = connectionsConfigNode.addHASSInputBoolean({
                friendlyName: `${self.name} - Adaptive Enabled`,
                id: getEntityId("input_boolean", `${self.name}_adaptiveEnabled`),
                defaultState: "on",
                forceDefaultStateOnCreation: true,
                creationCallback: (state: any, response: any) => {
                    adaptiveEnabledState = state;
                },
                changedCallback: (state: any, serviceData: any) => {
                    adaptiveEnabledState = state;
                    runAdaptive(300, false);
                }
            });

            setAdaptiveEnabledState = (state: "on" | "off" | "toggle") => {
                adaptiveEnabledState = state;
                setAdaptiveHASS(state);
            };

            //Add a light to control all of our lights together
            lightHASSState = undefined;
            setLightHASS = connectionsConfigNode.addHASSLight({
                friendlyName: `${self.name} - Lights`,
                id: getEntityId("light", `${self.name}_lights`),
                defaultState: currentState?.state,
                defaultAttributes: getLightHASSAttributes(currentState?.state),
                changedCallback: (service, serviceData) => {
                    const transitionSec = serviceData?.transition || 1;

                    //A custom scene can be called using the effect field
                    if (serviceData?.effect && (service == "turn_on" || (service == "toggle" && currentState?.state == "off"))) {
                        const brightnessPct = serviceData.brightness_pct ?? (serviceData.brightness != undefined ? serviceData.brightness / 2.55 : undefined);
                        const scene = parseCustomScene(String(serviceData.effect), brightnessPct != undefined ? Number(brightnessPct) : undefined);
                        if (!scene) { self.error(`Invalid custom scene "${serviceData.effect}", it must be in the format scene.[name] [brightnessPercent (optional)] [exact|palette (optional)]`); return; }
                        selectScene(connectionsConfigNode, scene.friendlyName);
                        activateScene(scene, transitionSec, true, undefined, undefined, true);
                    }
                    else if (service == "turn_on") { runLights(transitionSec, true); }
                    else if (service == "turn_off") { turnOffLights(transitionSec); }
                    else if (service == "toggle") { toggleLights(transitionSec); }
                }
            });

            //Get the state of each light / group, work out the individual lights and set our internal state
            lightEntities.forEach(entityId => {
                connectionsConfigNode.getHASSEntityState(entityId, (payload, data) => {
                    lightStates[entityId] = data?.data;
                    updateLightStates();
                });
            });

            //Get the state of the night mode switch and store it
            if (config.nightModeEntityId && config.nightModeEntityId != "") {
                connectionsConfigNode.getHASSEntityState(config.nightModeEntityId, (payload, data) => {
                    nightModeState = data.data.state;
                });
            }

            //Get the state of the sun
            connectionsConfigNode.getHASSEntityState("sun.sun", (payload, data) => {
                sunState = data.data.state;
            });

            //Add our scenes to home assistant
            for (const [sceneKey, sceneValue] of Object.entries(scenes)) {
                connectionsConfigNode.addHASSScene({
                    friendlyName: `${self.name} - ${sceneValue.friendlyName}`,
                    id: getEntityId("scene", `${self.name}_${sceneKey}`),
                    creationCallback: (response) => { },
                    activatedCallback: (state: any, serviceData: any, response: NodeRED.NodeMessage) => {
                        //Set our scene
                        connectionsConfigNode.sendHASSAction("select.select_option", { entity_id: [getEntityId("select", `${self.name}_current_scene`)] }, {
                            option: sceneValue.friendlyName
                        });

                        activateScene(sceneValue, serviceData.transition || 1, true);
                    }
                });
            }

            //Add our adaptive scene
            connectionsConfigNode.addHASSScene({
                friendlyName: `${self.name} - Adaptive`,
                id: getEntityId("scene", `${self.name}_adaptive`),
                creationCallback: (response) => { },
                activatedCallback: (state: any, serviceData: any, response: NodeRED.NodeMessage) => {
                    //If adaptive is already running on lights that are on, don't resend the scene.
                    //This stops the lights changing colour (shuffling) every time something like a presence sensor calls this scene.
                    //If the time slot has changed the adaptive interval will pick it up and fade to it slowly
                    const alreadyActive = currentSceneState == "Adaptive" && adaptiveEnabledState == "on" && currentState?.state == "on";

                    //Set our scene to adaptive
                    connectionsConfigNode.sendHASSAction("select.select_option", { entity_id: [getEntityId("select", `${self.name}_current_scene`)] }, {
                        option: "Adaptive"
                    });

                    setAdaptiveEnabledState("on");

                    if (alreadyActive) { return; }
                    runAdaptive(serviceData.transition || 1, true, true);
                }
            });

            //Add our turn on scene
            connectionsConfigNode.addHASSScene({
                friendlyName: `${self.name} - Turn On`,
                id: getEntityId("scene", `${self.name}_turn_on`),
                creationCallback: (response) => { },
                activatedCallback: (state: any, serviceData: any, response: NodeRED.NodeMessage) => {
                    runLights(serviceData.transition || 1, true);
                }
            });

            //Add our turn off scene
            connectionsConfigNode.addHASSScene({
                friendlyName: `${self.name} - Turn Off`,
                id: getEntityId("scene", `${self.name}_turn_off`),
                creationCallback: (response) => { },
                activatedCallback: (state: any, serviceData: any, response: NodeRED.NodeMessage) => {
                    turnOffLights(serviceData.transition || 1);
                }
            });

            //Add our toggle scene
            connectionsConfigNode.addHASSScene({
                friendlyName: `${self.name} - Toggle`,
                id: getEntityId("scene", `${self.name}_toggle`),
                creationCallback: (response) => { },
                activatedCallback: (state: any, serviceData: any, response: NodeRED.NodeMessage) => {
                    toggleLights(serviceData.transition || 1);
                }
            });

            //Add our select to keep track of what scene we are running
            connectionsConfigNode.addHASSSelect({
                friendlyName: `${self.name} - Current Scene`,
                id: getEntityId("select", `${self.name}_current_scene`),
                options: sceneOptions,
                defaultState: "Adaptive",
                creationCallback: (state: any, response: NodeRED.NodeMessage) => {
                    currentSceneState = state;
                    //A restored custom scene needs to be added back into the options
                    if (parseCustomScene(state || "")) { selectScene(connectionsConfigNode, state); }
                    runLights(300, false);
                },
                activatedCallback: (state: string, serviceData: any, response: NodeRED.NodeMessage) => {
                    currentSceneState = state;
                }
            });
        }

        //When a state change happens in home assistant
        connectionsConfigNode.hassEventStateChangeCallbacks[this.id] = function (entityId: string, oldState: any, newState: any) {
            if (lightEntities.includes(entityId)) {
                lightStates[entityId] = newState;
                currentState = combineLightStates(lightEntities, lightStates);
                updateLightHASS();
            }
            switch (entityId) {
                case config.nightModeEntityId: {
                    nightModeState = newState.state;
                    break;
                }
                case "sun.sun": {
                    sunState = newState.state;
                    break;
                }
            }
        }

        //Recalculate the combined light state and the lights to use during night mode
        function updateLightStates() {
            currentState = combineLightStates(lightEntities, lightStates);

            //Expand any light groups into their members so night mode can turn individual lights on / off
            groupEntities = [...new Set(lightEntities.flatMap(entityId => {
                const members = lightStates[entityId]?.attributes?.entity_id;
                return Array.isArray(members) ? members : [entityId];
            }))];

            entitiesOffDuringNight = parseEntityIds(config.entitiesOffAtNight);
            entitiesOnDuringNight = entitiesOffDuringNight.length > 0 ? groupEntities.filter((entity: string) => !entitiesOffDuringNight.includes(entity)) : lightEntities;

            updateLightHASS();
        }

        //Get the attributes for our light in HASS
        function getLightHASSAttributes(state?: string) {
            return {
                entity_id: lightEntities,
                supported_color_modes: ["onoff"],
                color_mode: state == "on" ? "onoff" : null
            };
        }

        //Update our light in HASS to match the state of the lights
        function updateLightHASS() {
            const state = currentState?.state;
            if (!setLightHASS || state === undefined || state == lightHASSState) { return; }
            lightHASSState = state;
            setLightHASS(state, getLightHASSAttributes(state));
        }

        //When we get a message from a node on the NodeRED flows
        this.msgReceived = function (msg: NodeRED.NodeMessage, senderIds?: string[]) { }

        /**
         * Expand any light groups into their individual lights
         */
        const expandLights = (entityIds: string[]): string[] => {
            return [...new Set(entityIds.flatMap(entityId => {
                const members = lightStates[entityId]?.attributes?.entity_id;
                return Array.isArray(members) ? members : [entityId];
            }))];
        }

        /**
         * Read a hass scene, scale its brightness and apply it to our lights
         * exact: each light is set as it is in the scene, our lights not in the scene are turned off
         * palette: the lights in the scene are only a palette of colours, each of our lights gets a random one from the
         * scene lights of the same model, else of the same manufacturer, else from any of them.
         * Our lights that are in the scene but off in it are turned off
         */
        const applyHASSScene = (scene: Scene, transitionSec: number, entitiesOn?: string[], entitiesOff?: string[]) => {
            connectionsConfigNode.getHASSSceneEntities(scene.sceneName, (sceneEntities) => {
                if (!sceneEntities) { lastSentScene = ""; return; } //Allow a retry

                const turnOff = new Set(expandLights(entitiesOff || []));
                const targets = expandLights((entitiesOn || []).length > 0 ? entitiesOn! : lightEntities).filter(entity => !turnOff.has(entity));
                const sceneLights = Object.entries(sceneEntities).filter(([entityId]) => entityId.startsWith("light."));

                //Send each light the scene light it was assigned, undefined if it should be off
                const send = (assignments: [string, any | undefined][]) => {
                    //Only copy the colour attribute for the colour mode the scene light was in
                    const colourModes: Record<string, string> = { color_temp: "color_temp_kelvin", hs: "hs_color", rgb: "rgb_color", xy: "xy_color", rgbw: "rgbw_color", rgbww: "rgbww_color" };
                    assignments.forEach(([entityId, light]) => {
                        if (!light) { turnOff.add(entityId); return; }

                        const colourAttribute = colourModes[light.color_mode] || Object.values(colourModes).find(attribute => light[attribute] != undefined);
                        connectionsConfigNode.sendHASSAction("light.turn_on", { entity_id: [entityId] }, {
                            //Scale the scene brightness by the overall brightness, lights without a brightness count as 100%
                            brightness: Math.max(1, Math.min(255, Math.round((typeof light.brightness == "number" ? light.brightness : 255) * (scene.brightnessPct / 100.0)))),
                            transition: transitionSec,
                            ...(colourAttribute && light[colourAttribute] != undefined ? { [colourAttribute]: light[colourAttribute] } : {})
                        });
                    });

                    //Turn off any lights that need to be off
                    if (turnOff.size > 0) {
                        connectionsConfigNode.sendHASSAction("light.turn_off", { entity_id: [...turnOff] }, {
                            transition: transitionSec
                        });
                    }
                };

                if (scene.mode != "palette") {
                    const sceneLightMap = Object.fromEntries(sceneLights);
                    send(targets.map(entityId => [entityId, sceneLightMap[entityId]?.state == "on" ? sceneLightMap[entityId] : undefined]));
                    return;
                }

                const sceneLightMap = Object.fromEntries(sceneLights);
                const palette = sceneLights.filter(([, light]) => light.state == "on");
                if (palette.length == 0) { self.error(`Scene ${scene.sceneName} has no lights that are on to use as a palette`); lastSentScene = ""; return; }

                connectionsConfigNode.getHASSEntityModels([...targets, ...palette.map(([entityId]) => entityId)], (models) => {
                    //The lights may have been turned off or another scene picked while we were waiting
                    if (lastSentScene != scene.friendlyName) { return; }

                    //Use every colour once before repeating any, so the lights aren't all the same by chance
                    //Each model and manufacturer has its own pool, lights with no match use the whole palette ("")
                    const pools: Record<string, any[]> = {};
                    send(targets.map(entityId => {
                        //Our light is in the scene but off in it, keep it off
                        if (sceneLightMap[entityId] && sceneLightMap[entityId].state != "on") { return [entityId, undefined]; }

                        const { model, manufacturer } = models[entityId] || {};
                        const sameModel = model ? palette.filter(([paletteId]) => models[paletteId]?.model == model) : [];
                        const sameManufacturer = manufacturer ? palette.filter(([paletteId]) => models[paletteId]?.manufacturer == manufacturer) : [];
                        let pool = "";
                        let colours = palette;
                        if (sameModel.length > 0) { pool = `model:${model}`; colours = sameModel; }
                        else if (sameManufacturer.length > 0) { pool = `manufacturer:${manufacturer}`; colours = sameManufacturer; }

                        if (!pools[pool]?.length) { pools[pool] = colours.map(([, light]) => light); }
                        return [entityId, pools[pool].splice(Math.floor(Math.random() * pools[pool].length), 1)[0]];
                    }));
                });
            });
        }

        /**
         * Send a scene to the lights
         * @returns true if the scene was sent, false if it was skipped
         */
        const activateScene = (scene: Scene, transitionSec: number, turnLightsOn: boolean, entitiesOn?: string[], entitiesOff?: string[], forceSend?: boolean): boolean => {
            //If the lights are off and we are not to turn the lights on don't do anything
            if (turnLightsOn == false && currentState.state == "off") {
                return false;
            }

            //Don't send the same scene again
            //Compared by friendly name as different scenes can use the same preset at different brightnesses (eg night light and night)
            if (forceSend != true && scene.friendlyName == lastSentScene) {
                return false;
            }
            lastSentScene = scene.friendlyName;

            //Is not a scene preset scene if we have a entity id
            if (scene.sceneName.includes(".")) {
                //Read the scene from hass, modify it and apply it
                applyHASSScene(scene, transitionSec, entitiesOn, entitiesOff);

                //Send to the node output
                self.sendMsg({
                    topic: "sceneSent",
                    payload: {
                        scene,
                        transitionSec
                    }
                });
                return true;
            }
            //Is a scene preset
            else {
                const sceneId = ScenePresets[scene.sceneName as keyof typeof ScenePresets] as string;
                if (!sceneId) { self.error(`Scene preset not found for ${scene.sceneName}. Please use scene.<presetname> if this is not a scene i know about`); return false; }

                const msg = {
                    brightness: (scene.brightnessPct / 100.0) * 255,
                    transition: transitionSec,
                    preset_id: sceneId,
                    shuffle: true,
                    smart_shuffle: true,
                    targets: {
                        entity_id: (entitiesOn || []).length > 0 ? entitiesOn : lightEntities
                    }
                };

                //Run via adaptive lights
                connectionsConfigNode.sendHASSAction("scene_presets.apply_preset", undefined, msg, undefined);

                //Run any lights off that need to be off
                if ((entitiesOff || []).length > 0) {
                    connectionsConfigNode.sendHASSAction("light.turn_off", {
                        entity_id: entitiesOff
                    }, {
                        transition: transitionSec
                    });
                }

                //Send to the node output
                self.sendMsg({
                    topic: "sceneSent",
                    payload: {
                        scene,
                        transitionSec
                    }
                });
                return true;
            }
        }

        const turnOffLights = (transitionSec: number) => {
            connectionsConfigNode.sendHASSAction("light.turn_off", { entity_id: lightEntities }, {
                transition: transitionSec
            });
            lastSentScene = "off";

            //Send to the node output
            self.sendMsg({
                topic: "lightsOff",
                payload: {
                    transitionSec
                }
            });
        }

        const toggleLights = (transitionSec: number) => {
            if (currentState?.state == "off") {
                runLights(transitionSec, true);
            }
            else {
                turnOffLights(transitionSec);
            }
        }

        const runLights = (transitionSec: number, turnLightsOn: boolean) => {
            if (currentSceneState == "Adaptive") {
                runAdaptive(transitionSec, turnLightsOn);
            }
            else {
                const scene = getSceneFromFriendlyName(currentSceneState);
                if (!scene) { self.error(`Scene not found: ${currentSceneState}`); return; }
                activateScene(scene, transitionSec, turnLightsOn);
            }
        }

        const runAdaptive = (transitionSec: number, turnLightsOn: boolean, forceSend?: boolean) => {
            function run(transitionSec: number, turnLightsOn: boolean, forceSend?: boolean) {

                //Don't do it if we are already running an adaptive transition
                if (forceSend == false && adaptiveTransitionDoneAt && (Date.now() < adaptiveTransitionDoneAt)) {
                    return;
                }

                let entitiesOn;
                let entitiesOff;

                //Decide what scene to send
                let scene: Scene = scenes["concentrate"];
                if (nightModeState === "on") {
                    scene = scenes["night"];
                    entitiesOn = entitiesOnDuringNight;
                    entitiesOff = entitiesOffDuringNight;
                }
                else {
                    if (sunState == "above_horizon") {
                        scene = scenes["concentrate"];
                    }
                    else {
                        const currentHour = new Date().getHours();
                        if (currentHour >= 23 || currentHour < 6) {
                            scene = scenes["nightLight"];
                        }
                        else if (currentHour >= 6 && currentHour < 7) {
                            scene = scenes["rest"];
                        }
                        else if (currentHour >= 7 && currentHour < 8) {
                            scene = scenes["relax"];
                        }
                        else if (currentHour >= 8 && currentHour < 10) {
                            scene = scenes["read"];
                        }
                        else if (currentHour >= 10 && currentHour < 15) {
                            scene = scenes["concentrate"];
                        }
                        else if (currentHour >= 15 && currentHour < 19) {
                            scene = scenes["read"];
                        }
                        else if (currentHour >= 19 && currentHour < 22) {
                            scene = scenes["relax"];
                        }
                        else if (currentHour >= 22 && currentHour < 23) {
                            scene = scenes["rest"];
                        }
                    }
                }

                //Send it
                //Only track the transition if we actually sent something, otherwise a skipped send would block updates
                if (activateScene(scene, transitionSec, turnLightsOn, entitiesOn, entitiesOff, forceSend)) {
                    adaptiveTransitionDoneAt = Date.now() + transitionSec * 1000;
                }
            }
            run(transitionSec, turnLightsOn, forceSend);

            //Start our interval to update the adaptive scene every minute
            const runAdaptiveInterval = () => {
                //Reschedule the next check every minute
                clearTimeout(adaptiveInterval);
                adaptiveInterval = setTimeout(runAdaptiveInterval, 60000);

                //Check if we should actually run it
                if (currentSceneState != "Adaptive" || adaptiveEnabledState != "on") { return; }

                //If the last time it was updated was less than 5 minutes ago don't run it
                if (new Date(currentState.last_updated).getTime() + 300000 > new Date().getTime()) { return; }

                //Run it
                run(300, false, config.continuousAdaptive);

            }
            runAdaptiveInterval();
        }
    }

    RED.nodes.registerType("light-control-config-node", register);
}
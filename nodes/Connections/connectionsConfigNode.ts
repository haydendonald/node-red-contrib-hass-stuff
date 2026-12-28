import * as NodeRED from "node-red";
import { assignBaseConfigNode } from "../baseConfigNode";
import { ConnectionsConfigNode, ConnectionsConfigNodeConfig, ConnectionsMsg, EntityModel, Topics } from "./connectionsTypes";
import { generateRandomId, getEntityId } from "../utility";

export = function ConnectionsConfigNode(RED: NodeRED.NodeAPI) {
    const register = function (this: ConnectionsConfigNode, config: ConnectionsConfigNodeConfig) {
        RED.nodes.createNode(this, config);
        assignBaseConfigNode(this);

        const self = this;

        self.hassAPICallbacks = {};
        self.hassActionCallbacks = {};
        self.hassCurrentStateCallbacks = {};
        self.hassGetEntitiesCallbacks = {};
        self.hassGetEntityHistoryCallbacks = {};

        self.hassEventReadyCallbacks = {};
        self.hassEventCallbacks = {};
        self.hassEventCallServiceCallbacks = {};
        self.hassEventStateChangeCallbacks = {};

        self.sendHASSAPI = function (protocol: "http" | "websocket", method: "get" | "post", path: string, callback?: (response: NodeRED.NodeMessage) => void, params?: any, data?: any, results?: string) {
            const callbackId = generateRandomId(Object.keys(self.hassAPICallbacks));

            const msg: ConnectionsMsg = {
                topic: Topics.API,
                callbackId,
                payload: {
                    protocol,
                    method,
                    path,
                    data,
                    params,
                    results
                }
            }
            self.sendMsg(msg);

            //Add our callback for when a response comes back in
            if (callback) {
                self.hassAPICallbacks[callbackId] = callback;
            }
        }

        self.sendHASSAction = function (action: string, target?: {
            floor_id?: string[],
            area_id?: string[],
            device_id?: string[],
            entity_id?: string[]
        }, data?: any, callback?: (action: string, target: {
            floor_id?: string[],
            area_id?: string[],
            device_id?: string[],
            entity_id?: string[]
        }, data: any) => void) {
            const callbackId = generateRandomId(Object.keys(self.hassActionCallbacks));

            const msg: ConnectionsMsg = {
                topic: Topics.ACTION,
                callbackId,
                payload: {
                    action,
                    target,
                    data
                }
            }
            self.sendMsg(msg);

            //Add our callback for when a response comes back in
            if (callback) {
                self.hassActionCallbacks[callbackId] = callback;
            }
        }

        self.getHASSEntityState = function (entityId: string, callback?: (payload: any, data: any) => void) {
            const callbackId = generateRandomId(Object.keys(self.hassCurrentStateCallbacks));

            const msg: ConnectionsMsg = {
                topic: Topics.STATE,
                callbackId,
                payload: {
                    entityId
                }
            }
            self.sendMsg(msg);

            //Add our callback for when a response comes back in
            if (callback) {
                self.hassCurrentStateCallbacks[callbackId] = callback;
            }
        }

        self.getHASSSceneEntities = function (sceneEntityId: string, callback: (entities?: Record<string, any>) => void) {
            self.getHASSEntityState(sceneEntityId, (payload, data) => {
                const id = data?.data?.attributes?.id;
                if (!id) { self.error(`Scene ${sceneEntityId} has no id, only scenes created in the Home Assistant UI are supported`); callback(undefined); return; }

                self.sendHASSAPI("http", "get", `/api/config/scene/config/${id}`, (response) => {
                    const entities = (response as any)?.payload?.entities;
                    if (!entities || typeof entities != "object") { self.error(`Could not read the definition of scene ${sceneEntityId}, only scenes created in the Home Assistant UI are supported`); callback(undefined); return; }
                    callback(entities);
                });
            });
        }

        self.getHASSEntityModels = function (entityIds: string[], callback: (models: Record<string, EntityModel>) => void) {
            let entities: any[] | undefined;
            let devices: any[] | undefined;
            let done = false;

            const finish = () => {
                if (done) { return; }
                done = true;
                clearTimeout(timeout);

                const models: Record<string, EntityModel> = {};
                entityIds.forEach(entityId => {
                    const deviceId = entities?.find(entity => entity.entity_id == entityId)?.device_id;
                    const device = devices?.find(device => device.id == deviceId);
                    //Prefer the model id, the model can be a general name shared by different versions
                    const model = (device?.model_id || device?.model)?.trim().toLowerCase() || undefined;
                    const manufacturer = device?.manufacturer?.trim().toLowerCase() || undefined;
                    if (model || manufacturer) { models[entityId] = { model, manufacturer }; }
                });
                callback(models);
            };

            //Don't hold up the lights if HASS never responds
            const timeout = setTimeout(() => {
                self.warn("Timed out reading the light models from Home Assistant");
                finish();
            }, 3000);

            const list = (type: string, store: (results: any[]) => void) => {
                self.sendHASSAPI("websocket", "get", "", (response) => {
                    const results = (response as any)?.payload;
                    if (!Array.isArray(results)) { self.warn(`Unexpected response from ${type}, lights will be given random colours`); }
                    store(Array.isArray(results) ? results : []);
                    if (entities && devices) { finish(); }
                }, undefined, { type });
            };
            list("config/entity_registry/list", results => entities = results);
            list("config/device_registry/list", results => devices = results);
        }

        self.getHASSEntities = function (rules: [
            {
                condition?: string,
                property?: string,
                logic?: string,
                value?: string,
                valueType?: string,
                outputType?: string,
                outputEmptyResults?: boolean,
                outputLocationType?: string,
                outputLocation?: string,
                outputResultsCount?: number
            }
        ], callback?: (entities: any[]) => void) {
            const callbackId = generateRandomId(Object.keys(self.hassGetEntitiesCallbacks));

            const msg: ConnectionsMsg = {
                topic: Topics.GET_ENTITIES,
                callbackId,
                payload: {
                    rules
                }
            }
            self.sendMsg(msg);

            //Add our callback for when a response comes back in
            if (callback) {
                self.hassGetEntitiesCallbacks[callbackId] = callback;
            }
        }

        self.getHASSEntityHistory = function (options: {
            entityId: string,
            relativeTime?: string,
            startDate?: string,
            endDate?: string
        }, callback?: (data: any) => void) {
            const callbackId = generateRandomId(Object.keys(self.hassGetEntityHistoryCallbacks));

            const msg: ConnectionsMsg = {
                topic: Topics.HISTORY,
                callbackId,
                payload: {
                    entityId: options.entityId,
                    relativeTime: options.relativeTime,
                    startDate: options.startDate,
                    endDate: options.endDate
                }
            }
            self.sendMsg(msg);

            //Add our callback for when a response comes back in
            if (callback) {
                self.hassGetEntityHistoryCallbacks[callbackId] = callback;
            }
        }

        self.findHASSLastState = function (options: {
            entityId: string,
            maxWeeksAgo?: number
        }, callback?: (state: any) => void) {
            new Promise<void>(async (resolve) => {
                for (let week = 1; week <= (options.maxWeeksAgo || 52); week++) {
                    //Set our date frame to look in, 1 week
                    const startDate = new Date();
                    startDate.setDate(startDate.getDate() - (7 * week));
                    const endDate = new Date();
                    endDate.setDate(endDate.getDate() - (7 * (week - 1)));

                    const result: any[] = await new Promise((resolve) => {
                        self.getHASSEntityHistory({
                            entityId: options.entityId,
                            startDate: startDate.toISOString(),
                            endDate: endDate.toISOString()
                        }, (data) => {
                            resolve(data.payload);
                        });
                    });

                    if (result && result.length > 0) {
                        callback?.(result[result.length - 1]);
                        resolve();
                        return;
                    }

                    callback?.([]);
                    resolve();
                }
            });
        }

        self.addHASSEntity = function (entityId: string, data: any, callback?: (response: NodeRED.NodeMessage) => void) {
            self.sendHASSAPI("http", "post", "/api/states/" + entityId, callback, undefined, data);
        }

        self.addHASSInputBoolean = function (options: {
            friendlyName: string,
            id?: string,
            defaultState?: string,
            forceDefaultStateOnCreation?: boolean,
            creationCallback?: (state: any, response: NodeRED.NodeMessage) => void,
            changedCallback?: (state: any, serviceData: any, response: NodeRED.NodeMessage) => void
        }): (state: "on" | "off" | "toggle") => void {
            let currentState: string = options.defaultState || "unknown";

            const entityId = options.id ? options.id : getEntityId("input_boolean", options.friendlyName);
            const data = (state: any) => {
                //If the state is not set, set it to the default state, otherwise "unknown"
                let setState = state;
                if (setState === undefined || setState == "unknown") { setState = options.defaultState; }
                if (setState === undefined) { setState = "unknown"; }

                return {
                    state: setState,
                    attributes: {
                        friendly_name: options.friendlyName
                    }
                }
            };

            //Add the input boolean to HASS
            const addEntity = (state: any) => {
                self.addHASSEntity(entityId, data(state), options.creationCallback ? (response: any) => {
                    options.creationCallback!(response.payload.state, response);
                } : undefined);
            }

            if (options.forceDefaultStateOnCreation == true) {
                addEntity(options.defaultState);
            }
            else {
                self.getHASSEntities([{ property: "entity_id", logic: "is", value: entityId }], (entities) => {
                    if (entities.length > 1) { self.error(`Found more than 1 entity for ${entityId}`); return; }
                    addEntity(entities.length == 1 ? entities[0].state : undefined);
                });
            }

            //Assign the changed callback if set
            if (options.changedCallback) {
                self.hassEventCallServiceCallbacks[entityId] = function (domain: string, service: string, serviceData: any) {
                    if (domain == "input_boolean" && serviceData?.entity_id == entityId) {

                        let state = currentState;
                        if (service == "turn_on") {
                            state = "on";
                        }
                        else if (service == "turn_off") {
                            state = "off";
                        }
                        else if (service == "toggle") {
                            state = state === "on" ? "off" : "on";
                        }
                        currentState = state;

                        //Tell HASS that the button was pressed
                        self.sendHASSAPI("http", "post", "/api/states/" + entityId, (response) => {
                            options.changedCallback?.(currentState, serviceData, response);
                        }, undefined, data(currentState));
                    }
                }
            }

            return (state: "on" | "off" | "toggle") => {
                let service;
                if (state === "on") { service = "turn_on"; }
                else if (state === "off") { service = "turn_off"; }
                else if (state === "toggle") { service = "toggle"; }

                self.sendHASSAPI("http", "post", `/api/services/input_boolean/${service}`, undefined, undefined, {
                    entity_id: entityId
                });
            }
        }

        self.addHASSButton = function (options: {
            friendlyName: string,
            id?: string,
            defaultState?: string,
            forceDefaultStateOnCreation?: boolean,
            creationCallback?: (state: any, response: NodeRED.NodeMessage) => void,
            pressedCallback?: (state: any, serviceData: any, response: NodeRED.NodeMessage) => void
        }): () => void {
            const entityId = options.id ?? getEntityId("button", options.friendlyName);
            const data = (state: any) => {
                //If the state is not set, set it to the default state, otherwise "unknown"
                let setState = state;
                if (setState === undefined || setState == "unknown") { setState = options.defaultState; }
                if (setState === undefined) { setState = "unknown"; }

                return {
                    state: setState,
                    attributes: {
                        friendly_name: options.friendlyName
                    }
                }
            };

            //Add the button to HASS
            const addEntity = (state: any) => {
                self.addHASSEntity(entityId, data(state), options.creationCallback ? (response: any) => {
                    options.creationCallback!(response.payload.state, response);
                } : undefined);
            }

            if (options.forceDefaultStateOnCreation == true) {
                addEntity(options.defaultState);
            }
            else {
                self.getHASSEntities([{ property: "entity_id", logic: "is", value: entityId }], (entities) => {
                    if (entities.length > 1) { self.error(`Found more than 1 entity for ${entityId}`); return; }
                    addEntity(entities.length == 1 ? entities[0].state : undefined);
                });
            }

            //Assign the pressed callback if set
            if (options.pressedCallback) {
                self.hassEventCallServiceCallbacks[entityId] = function (domain: string, service: string, serviceData: any) {
                    if (domain == "button" && service == "press" && serviceData?.entity_id == entityId) {

                        const state = new Date();

                        //Tell HASS that the button was pressed
                        self.sendHASSAPI("http", "post", "/api/states/" + entityId, (response) => {
                            options.pressedCallback?.(state, serviceData, response);
                        }, undefined, data(state));
                    }
                }
            }
            
            return () => {
                self.sendHASSAPI("http", "post", "/api/services/button/press", undefined, undefined, {
                    entity_id: entityId
                });
            }
        }

        self.addHASSScene = function (options: {
            friendlyName: string,
            id?: string,
            defaultState?: string,
            forceDefaultStateOnCreation?: boolean,
            creationCallback?: (state: any, response: NodeRED.NodeMessage) => void,
            activatedCallback?: (state: any, serviceData: any, response: NodeRED.NodeMessage) => void
        }) {
            const entityId = options.id || getEntityId("scene", options.friendlyName);
            const data = (state: any) => {
                //If the state is not set, set it to the default state, otherwise "unknown"
                let setState = state;
                if (setState === undefined || setState == "unknown") { setState = options.defaultState; }
                if (setState === undefined) { setState = "unknown"; }

                return {
                    state: setState,
                    attributes: {
                        friendly_name: options.friendlyName
                    }
                }
            };

            //Add the scene to HASS
            const addEntity = (state: any) => {
                self.addHASSEntity(entityId, data(state), options.creationCallback ? (response: any) => {
                    options.creationCallback!(response.payload.state, response);
                } : undefined);
            }

            if (options.forceDefaultStateOnCreation == true) {
                addEntity(options.defaultState);
            }
            else {
                self.getHASSEntities([{ property: "entity_id", logic: "is", value: entityId }], (entities) => {
                    if (entities.length > 1) { self.error(`Found more than 1 entity for ${entityId}`); return; }
                    addEntity(entities.length == 1 ? entities[0].state : undefined);
                });
            }

            //Assign the activated callback if set
            if (options.activatedCallback) {
                self.hassEventCallServiceCallbacks[entityId] = function (domain: string, service: string, serviceData: any) {
                    if (domain == "scene" && service == "turn_on") {
                        const entities = typeof serviceData.entity_id == "string" ? [serviceData.entity_id] : serviceData.entity_id;
                        if (!entities.includes(entityId)) { return; }

                        const state = new Date();

                        //Tell HASS that the scene was activated
                        self.sendHASSAPI("http", "post", "/api/states/" + entityId, (response) => {
                            options.activatedCallback?.(state, serviceData, response);
                        }, undefined, data(state));
                    }
                }
            }
        }

        self.addHASSSelect = function (options: {
            friendlyName: string,
            id?: string,
            defaultState?: string,
            forceDefaultStateOnCreation?: boolean,
            options: string[],
            creationCallback?: (state: any, response: NodeRED.NodeMessage) => void,
            activatedCallback?: (state: any, serviceData: any, response: NodeRED.NodeMessage) => void
        }) {
            const entityId = options.id || getEntityId("select", options.friendlyName);
            const data = (state: any) => {
                //If the state is not set, set it to the default state, otherwise "unknown"
                let setState = state;
                if (setState === undefined || setState == "unknown") { setState = options.defaultState; }
                if (setState === undefined) { setState = "unknown"; }

                return {
                    state: setState,
                    attributes: {
                        friendly_name: options.friendlyName,
                        options: options.options
                    }
                }
            };

            //Add the select to HASS
            const addEntity = (state: any) => {
                self.addHASSEntity(entityId, data(state), options.creationCallback ? (response: any) => {
                    options.creationCallback!(response.payload.state, response);
                } : undefined);
            }

            if (options.forceDefaultStateOnCreation == true) {
                addEntity(options.defaultState);
            }
            else {
                self.getHASSEntities([{ property: "entity_id", logic: "is", value: entityId }], (entities) => {
                    if (entities.length > 1) { self.error(`Found more than 1 entity for ${entityId}`); return; }
                    addEntity(entities.length == 1 ? entities[0].state : undefined);
                });
            }

            //Assign the activated callback if set
            if (options.activatedCallback) {
                self.hassEventCallServiceCallbacks[entityId] = function (domain: string, service: string, serviceData: any) {
                    if (domain == "select") {
                        const entities = typeof serviceData.entity_id == "string" ? [serviceData.entity_id] : serviceData.entity_id;
                        if (!entities.includes(entityId)) { return; }

                        if (service == "select_option") {
                            self.sendHASSAPI("http", "post", "/api/states/" + entityId, (response) => {
                                options.activatedCallback?.(serviceData.option, serviceData, response);
                            }, undefined, data(serviceData.option));
                        }
                        else if (service == "select_first") {
                            self.sendHASSAPI("http", "post", "/api/states/" + entityId, (response) => {
                                options.activatedCallback?.(options.options[0] || "unknown", serviceData, response);
                            }, undefined, data(options.options[0] || "unknown"));
                        }
                        else if (service == "select_last") {
                            self.sendHASSAPI("http", "post", "/api/states/" + entityId, (response) => {
                                options.activatedCallback?.(options.options[options.options.length - 1] || "unknown", serviceData, response);
                            }, undefined, data(options.options[options.options.length - 1] || "unknown"));
                        }
                        else if (service == "select_previous" || service == "select_next") {
                            self.getHASSEntityState(entityId, (currentState) => {
                                let index = options.options.indexOf(currentState);

                                if (service == "select_previous") {
                                    index = index - 1;
                                    if (index < 0 && serviceData.cycle) { index = options.options.length - 1; }
                                    if (index < 0 && !serviceData.cycle) { index = 0; }
                                }
                                else if (service == "select_next") {
                                    index = index + 1;
                                    if (index >= options.options.length && serviceData.cycle) { index = 0; }
                                    if (index >= options.options.length && !serviceData.cycle) { index = options.options.length - 1; }
                                }

                                self.sendHASSAPI("http", "post", "/api/states/" + entityId, (response) => {
                                    options.activatedCallback?.(options.options[index] || "unknown", serviceData, response);
                                }, undefined, data(options.options[index] || "unknown"));
                            });
                        }
                    }
                }
            }
        }

        self.addHASSLight = function (options: {
            friendlyName: string,
            id?: string,
            defaultState?: string,
            defaultAttributes?: any,
            creationCallback?: (state: any, response: NodeRED.NodeMessage) => void,
            changedCallback?: (service: "turn_on" | "turn_off" | "toggle", serviceData: any) => void
        }) {
            const entityId = options.id || getEntityId("light", options.friendlyName);
            const data = (state: any, extraAttributes?: any) => {
                //If the state is not set, set it to the default state, otherwise "unknown"
                let setState = state;
                if (setState === undefined || setState == "unknown") { setState = options.defaultState; }
                if (setState === undefined) { setState = "unknown"; }

                return {
                    state: setState,
                    attributes: {
                        ...(extraAttributes ?? options.defaultAttributes ?? {}),
                        friendly_name: options.friendlyName
                    }
                }
            };

            //Add the light to HASS
            self.addHASSEntity(entityId, data(options.defaultState), options.creationCallback ? (response: any) => {
                options.creationCallback!(response.payload.state, response);
            } : undefined);

            //Assign the changed callback if set
            if (options.changedCallback) {
                self.hassEventCallServiceCallbacks[entityId] = function (domain: string, service: string, serviceData: any) {
                    if (domain == "light" && (service == "turn_on" || service == "turn_off" || service == "toggle")) {
                        const entities = typeof serviceData?.entity_id == "string" ? [serviceData.entity_id] : serviceData?.entity_id;
                        if (!entities || !entities.includes(entityId)) { return; }
                        options.changedCallback?.(service, serviceData);
                    }
                }
            }

            //Return a function to set the state of the light
            return (state: string, extraAttributes?: any) => {
                self.sendHASSAPI("http", "post", "/api/states/" + entityId, undefined, undefined, data(state, extraAttributes));
            }
        }

        self.addHASSSensor = function (options: {
            friendlyName: string,
            type: string,
            id?: string,
            defaultState?: any,
            defaultAttributes?: any,
            forceDefaultStateOnCreation?: boolean,
            creationCallback?: (state: any, response: NodeRED.NodeMessage) => void,
            changedCallback?: (state: any, response: NodeRED.NodeMessage) => void
        }) {
            const entityId = options.id ? getEntityId(options.type, options.id) : getEntityId(options.type, options.friendlyName);
            const getState = (state: any) => {
                if (state === undefined || state == "unknown") { state = options.defaultState; }
                if (state === undefined) { state = "unknown"; }
                return state;
            };
            const getAttributes = (extraAttributes?: any) => {
                return {
                    ...(extraAttributes ?? {}),
                    friendly_name: options.friendlyName,
                }
            };
            const getData = (state: any, extraAttributes?: any) => {
                return {
                    state: getState(state),
                    attributes: getAttributes(extraAttributes)
                }
            };

            //Add the sensor to HASS
            const addEntity = (state: any, extraAttributes?: any) => {
                self.addHASSEntity(entityId, getData(state, extraAttributes), options.creationCallback ? (response: any) => {
                    options.creationCallback!(response.payload.state, response);
                } : undefined);
            }

            if (options.forceDefaultStateOnCreation == true) {
                addEntity(options.defaultState, options.defaultAttributes);
            }
            else {
                //Search for the last state and create us with that state if we find it, otherwise create it with the default state
                self.findHASSLastState({
                    entityId,
                }, (data) => {
                    addEntity(data && data.state ? data.state : data.defaultState, data?.attributes ? data.attributes : options.defaultAttributes);
                });
            }

            return (state: any, extraAttributes?: any) => {
                self.sendHASSAPI("http", "post", "/api/states/" + entityId, (response) => {
                    options.changedCallback?.(state, response);
                }, undefined, getData(state, extraAttributes));
            }
        }

        self.sendCompanionNotification = function (options: {
            entityIds: string[],
            message: string,
            title?: string,
            target?: any,
            data?: any
        }) {
            for (const entityId of options.entityIds) {
                self.sendHASSAction(entityId, undefined, {
                    message: options.message,
                    title: options.title,
                    target: options.target,
                    data: options.data
                });
            }
        }

        self.handleCallback = function <T extends any[]>(callbacks: Record<string, (...args: T) => void>, callbackId: string, ...args: T) {
            //This is a specific callback id
            if (callbacks[callbackId]) {
                callbacks[callbackId](...args);
                delete callbacks[callbackId];
                return;
            }

            //We failed to find the callback, so it must not exist
            if (callbackId !== undefined) { return; }

            //Send to everyone
            for (const id of Object.keys(callbacks)) {
                if (callbacks[id]) { callbacks[id](...args); }
            }
        }

        self.msgReceived = function (msg: ConnectionsMsg, senderIds?: string[]) {
            const payload: any = msg.payload;

            //Handle based on the topic
            switch (msg.topic) {
                case Topics.API: {
                    self.handleCallback(self.hassAPICallbacks, msg.callbackId, msg);
                    break;
                }
                case Topics.EVENT: {
                    if (msg.event_type == "home_assistant_client" && msg.payload == "ready") {
                        self.handleCallback(self.hassEventReadyCallbacks, msg.callbackId, msg);
                    }

                    if (payload) {
                        switch (payload.event_type) {
                            case "call_service":
                                self.handleCallback(self.hassEventCallServiceCallbacks, msg.callbackId, payload.event.domain, payload.event.service, payload.event.service_data);
                                break;
                            case "state_changed":
                                self.handleCallback(self.hassEventStateChangeCallbacks, msg.callbackId, payload.event.entity_id, payload.event.old_state, payload.event.new_state);
                                break;
                        }
                    }

                    self.handleCallback(self.hassEventCallbacks, msg.callbackId, msg);
                    break;
                }
                case Topics.ACTION: {
                    self.handleCallback(self.hassActionCallbacks, msg.callbackId, payload.action, payload.target, payload.data);
                    break;
                }
                case Topics.STATE: {
                    self.handleCallback(self.hassCurrentStateCallbacks, msg.callbackId, payload, msg);
                    break;
                }
                case Topics.GET_ENTITIES: {
                    self.handleCallback(self.hassGetEntitiesCallbacks, msg.callbackId, payload);
                    break;
                }
                case Topics.HISTORY: {
                    self.handleCallback(self.hassGetEntityHistoryCallbacks, msg.callbackId, msg);
                    break;
                }
            }
        }
    }

    RED.nodes.registerType("connections-config-node", register);
}
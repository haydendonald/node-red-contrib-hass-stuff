# node-red-contrib-hass-stuff
A collection of stuff I use on my Node Red + Home Assistant server. This could be of use for others, i don't know.. 

# Nodes
## Connections

This node is required by other nodes in this project. It provides the connections required to communicate to HomeAssistant and other stuff.

The following can be imported into NodeRED to provide these:
<details>
<summary>Add connections Node to NodeRED</summary>

```json
[
    {
        "id": "80cbc1c2e93f49fa",
        "type": "ha-api",
        "z": "f028d32cd5f8196d",
        "name": "",
        "server": "",
        "version": 1,
        "debugenabled": false,
        "protocol": "websocket",
        "method": "get",
        "path": "",
        "data": "",
        "dataType": "jsonata",
        "responseType": "json",
        "outputProperties": [
            {
                "property": "payload",
                "propertyType": "msg",
                "value": "",
                "valueType": "results"
            }
        ],
        "x": 530,
        "y": 700,
        "wires": [
            [
                "3b2abe9fd6ef7ffd"
            ]
        ]
    },
    {
        "id": "3b2abe9fd6ef7ffd",
        "type": "change",
        "z": "f028d32cd5f8196d",
        "name": "",
        "rules": [
            {
                "t": "set",
                "p": "topic",
                "pt": "msg",
                "to": "api",
                "tot": "str"
            }
        ],
        "action": "",
        "property": "",
        "from": "",
        "to": "",
        "reg": false,
        "x": 675,
        "y": 700,
        "wires": [
            [
                "78f07ee4763a6b14"
            ]
        ],
        "l": false
    },
    {
        "id": "934e731820c17347",
        "type": "api-call-service",
        "z": "f028d32cd5f8196d",
        "name": "",
        "server": "",
        "version": 7,
        "debugenabled": true,
        "action": "",
        "floorId": [],
        "areaId": [],
        "deviceId": [],
        "entityId": [],
        "labelId": [],
        "data": "",
        "dataType": "jsonata",
        "mergeContext": "",
        "mustacheAltTags": false,
        "outputProperties": [],
        "queue": "none",
        "blockInputOverrides": false,
        "domain": "",
        "service": "",
        "x": 530,
        "y": 820,
        "wires": [
            [
                "885080cdde7fec06"
            ]
        ]
    },
    {
        "id": "388d419ff40adeae",
        "type": "api-current-state",
        "z": "f028d32cd5f8196d",
        "name": "",
        "server": "",
        "version": 3,
        "outputs": 1,
        "halt_if": "",
        "halt_if_type": "str",
        "halt_if_compare": "is",
        "entity_id": "",
        "state_type": "str",
        "blockInputOverrides": false,
        "outputProperties": [
            {
                "property": "payload",
                "propertyType": "msg",
                "value": "string",
                "valueType": "entityState"
            },
            {
                "property": "data",
                "propertyType": "msg",
                "value": "",
                "valueType": "entity"
            }
        ],
        "for": "0",
        "forType": "num",
        "forUnits": "minutes",
        "override_topic": false,
        "state_location": "payload",
        "override_payload": "msg",
        "entity_location": "data",
        "override_data": "msg",
        "x": 560,
        "y": 740,
        "wires": [
            [
                "a60dbdb2a080de5e"
            ]
        ]
    },
    {
        "id": "1b2a505996e8dd0b",
        "type": "server-events",
        "z": "f028d32cd5f8196d",
        "name": "",
        "server": "",
        "version": 3,
        "exposeAsEntityConfig": "",
        "eventType": "",
        "eventData": "",
        "waitForRunning": true,
        "outputProperties": [
            {
                "property": "payload",
                "propertyType": "msg",
                "value": "",
                "valueType": "eventData"
            },
            {
                "property": "topic",
                "propertyType": "msg",
                "value": "$outputData(\"eventData\").event_type",
                "valueType": "jsonata"
            }
        ],
        "x": 540,
        "y": 660,
        "wires": [
            [
                "194985fca2779f3b"
            ]
        ]
    },
    {
        "id": "170d8627f4d745b0",
        "type": "ha-get-entities",
        "z": "f028d32cd5f8196d",
        "name": "",
        "server": "",
        "version": 1,
        "rules": [
            {
                "condition": "state_object",
                "property": "",
                "logic": "is",
                "value": "",
                "valueType": "str"
            }
        ],
        "outputType": "array",
        "outputEmptyResults": true,
        "outputLocationType": "msg",
        "outputLocation": "payload",
        "outputResultsCount": 1,
        "x": 550,
        "y": 780,
        "wires": [
            [
                "204f99728a048c5f"
            ]
        ]
    },
    {
        "id": "a60dbdb2a080de5e",
        "type": "change",
        "z": "f028d32cd5f8196d",
        "name": "",
        "rules": [
            {
                "t": "set",
                "p": "topic",
                "pt": "msg",
                "to": "state",
                "tot": "str"
            }
        ],
        "action": "",
        "property": "",
        "from": "",
        "to": "",
        "reg": false,
        "x": 675,
        "y": 740,
        "wires": [
            [
                "78f07ee4763a6b14"
            ]
        ],
        "l": false
    },
    {
        "id": "204f99728a048c5f",
        "type": "change",
        "z": "f028d32cd5f8196d",
        "name": "",
        "rules": [
            {
                "t": "set",
                "p": "topic",
                "pt": "msg",
                "to": "get_entities",
                "tot": "str"
            }
        ],
        "action": "",
        "property": "",
        "from": "",
        "to": "",
        "reg": false,
        "x": 675,
        "y": 780,
        "wires": [
            [
                "78f07ee4763a6b14"
            ]
        ],
        "l": false
    },
    {
        "id": "885080cdde7fec06",
        "type": "change",
        "z": "f028d32cd5f8196d",
        "name": "",
        "rules": [
            {
                "t": "set",
                "p": "topic",
                "pt": "msg",
                "to": "action",
                "tot": "str"
            }
        ],
        "action": "",
        "property": "",
        "from": "",
        "to": "",
        "reg": false,
        "x": 675,
        "y": 820,
        "wires": [
            [
                "78f07ee4763a6b14"
            ]
        ],
        "l": false
    },
    {
        "id": "194985fca2779f3b",
        "type": "change",
        "z": "f028d32cd5f8196d",
        "name": "",
        "rules": [
            {
                "t": "set",
                "p": "topic",
                "pt": "msg",
                "to": "event",
                "tot": "str"
            }
        ],
        "action": "",
        "property": "",
        "from": "",
        "to": "",
        "reg": false,
        "x": 675,
        "y": 660,
        "wires": [
            [
                "78f07ee4763a6b14"
            ]
        ],
        "l": false
    },
    {
        "id": "6b0c6c859f8180ff",
        "type": "switch",
        "z": "f028d32cd5f8196d",
        "name": "",
        "property": "topic",
        "propertyType": "msg",
        "rules": [
            {
                "t": "eq",
                "v": "api",
                "vt": "str"
            }
        ],
        "checkall": "true",
        "repair": false,
        "outputs": 1,
        "x": 445,
        "y": 700,
        "wires": [
            [
                "80cbc1c2e93f49fa"
            ]
        ],
        "l": false
    },
    {
        "id": "cb6a81f143b93c08",
        "type": "switch",
        "z": "f028d32cd5f8196d",
        "name": "",
        "property": "topic",
        "propertyType": "msg",
        "rules": [
            {
                "t": "eq",
                "v": "state",
                "vt": "str"
            }
        ],
        "checkall": "true",
        "repair": false,
        "outputs": 1,
        "x": 445,
        "y": 740,
        "wires": [
            [
                "388d419ff40adeae"
            ]
        ],
        "l": false
    },
    {
        "id": "a3de07378d809f30",
        "type": "switch",
        "z": "f028d32cd5f8196d",
        "name": "",
        "property": "topic",
        "propertyType": "msg",
        "rules": [
            {
                "t": "eq",
                "v": "get_entities",
                "vt": "str"
            }
        ],
        "checkall": "true",
        "repair": false,
        "outputs": 1,
        "x": 445,
        "y": 780,
        "wires": [
            [
                "170d8627f4d745b0"
            ]
        ],
        "l": false
    },
    {
        "id": "e335241f272835a4",
        "type": "switch",
        "z": "f028d32cd5f8196d",
        "name": "",
        "property": "topic",
        "propertyType": "msg",
        "rules": [
            {
                "t": "eq",
                "v": "action",
                "vt": "str"
            }
        ],
        "checkall": "true",
        "repair": false,
        "outputs": 1,
        "x": 445,
        "y": 820,
        "wires": [
            [
                "934e731820c17347"
            ]
        ],
        "l": false
    },
    {
        "id": "25925d7eacdca45f",
        "type": "connections-node",
        "z": "f028d32cd5f8196d",
        "name": "HASS Stuff Connections",
        "connectionsConfigNode": "ea84f05a857bde72",
        "x": 570,
        "y": 620,
        "wires": [
            [
                "f6240b1dab1143e3"
            ]
        ]
    },
    {
        "id": "5448ec0ff29169e2",
        "type": "comment",
        "z": "f028d32cd5f8196d",
        "name": "Provide connections to HASS stuff",
        "info": "",
        "x": 560,
        "y": 580,
        "wires": []
    },
    {
        "id": "6086e95b2ec5ab4a",
        "type": "api-get-history",
        "z": "f028d32cd5f8196d",
        "name": "",
        "server": "",
        "version": 1,
        "startDate": "",
        "endDate": "",
        "entityId": "",
        "entityIdType": "equals",
        "useRelativeTime": false,
        "relativeTime": "",
        "flatten": true,
        "outputType": "array",
        "outputLocationType": "msg",
        "outputLocation": "payload",
        "x": 550,
        "y": 860,
        "wires": [
            [
                "6f879565f9b0ef87"
            ]
        ]
    },
    {
        "id": "7b0e023ac9792650",
        "type": "switch",
        "z": "f028d32cd5f8196d",
        "name": "",
        "property": "topic",
        "propertyType": "msg",
        "rules": [
            {
                "t": "eq",
                "v": "history",
                "vt": "str"
            }
        ],
        "checkall": "true",
        "repair": false,
        "outputs": 1,
        "x": 445,
        "y": 860,
        "wires": [
            [
                "6086e95b2ec5ab4a"
            ]
        ],
        "l": false
    },
    {
        "id": "6f879565f9b0ef87",
        "type": "change",
        "z": "f028d32cd5f8196d",
        "name": "",
        "rules": [
            {
                "t": "set",
                "p": "topic",
                "pt": "msg",
                "to": "history",
                "tot": "str"
            }
        ],
        "action": "",
        "property": "",
        "from": "",
        "to": "",
        "reg": false,
        "x": 675,
        "y": 860,
        "wires": [
            [
                "78f07ee4763a6b14"
            ]
        ],
        "l": false
    },
    {
        "id": "f6240b1dab1143e3",
        "type": "junction",
        "z": "f028d32cd5f8196d",
        "x": 380,
        "y": 660,
        "wires": [
            [
                "6b0c6c859f8180ff",
                "e335241f272835a4",
                "cb6a81f143b93c08",
                "a3de07378d809f30",
                "7b0e023ac9792650"
            ]
        ]
    },
    {
        "id": "78f07ee4763a6b14",
        "type": "junction",
        "z": "f028d32cd5f8196d",
        "x": 750,
        "y": 640,
        "wires": [
            [
                "25925d7eacdca45f"
            ]
        ]
    },
    {
        "id": "ea84f05a857bde72",
        "type": "connections-config-node",
        "name": "HASS Stuff Connections Config"
    },
    {
        "id": "76a3b64da68e68c9",
        "type": "global-config",
        "env": [],
        "modules": {
            "node-red-contrib-home-assistant-websocket": "0.80.3",
            "@haydendonald/node-red-contrib-hass-stuff": "1.6.0"
        }
    }
]
```
</details>

### Dependencies
It has the following dependencies
1. [HomeAssistant](https://flows.nodered.org/node/node-red-contrib-home-assistant-websocket)

## Light Control

A node that controls lights with general scenes that adjust throughout the day with sleep mode and other features.

### Features
* Control multiple lights / light groups (comma separated) without needing a group helper
* Adds a light entity to turn all the lights on / off / toggle together
* Adaptive scenes depending on what time of the day it is
* Adaptive scenes depending on luminance sensor
* Night mode entity to force the adaptive scene to be in "night mode"
* Ability to turn off entities in night mode
* Call any Home Assistant scene on demand

### Dependencies
1. [Hue Scene Presets](https://github.com/Hypfer/hass-scene_presets)
2. [HASS Sun](https://www.home-assistant.io/integrations/sun/)

## Binary Sensor

A node that adds some useful functionality to a binary sensor like a PIR or door sensor

### Features
* Entity to enable/disable the sensor
* Multiple binary sensors (comma separated), combined with "any" or "all" logic like a Home Assistant binary sensor group
* Disable the sensor with luminance sensor value
* Multiple luminance sensors (comma separated), combined by mean, median, min or max like a Home Assistant sensor group
* Set timeout before the sensor is triggered to be on/off

## Curtain Control

A node that provides control of a cover

### Features
* Adds a select to select a "wanted" position for the cover
* Have the curtain close/half on luminance/time conditions

## EV Charging Price

A node that keeps track of how much i spend on charging my EV (polestar 2) while at home.

It works by checking if the car started charging while i'm at home. When the car stops charging it will add the price of the session to a sensor.
This just estimates the value, useful for if you don't have the ability to monitor the charge rate etc.

### Features
* Calculates how much money per month i spend on charging my EV
* Detects if the car was charged at home, ignoring fast charging sessions

## Ping Sensor

A basic node that pings an ip address, will add an entity for if that device is seen or not.
Can also use ARP (same subnet only), either on its own or as a fallback when ping fails. ARP is more reliable for devices that ignore ping, like phones.

## Boost Mobile Data Left

A node that tracks how much data is left on a Boost Mobile prepaid plan, and how much of this month's allowance you have used.
It works by using the shortcuts app on ios to send a text message to 125 100 to get the current usage.

Add the following to your iOS shortcuts

**Shortcut 1**

<img src="./img/boostMobileDataLeft/shortcut1.png" alt="iOS Shortcut that texts 125 100 to request the current data balance" width="300">

**Shortcut 2**

<img src="./img/boostMobileDataLeft/shortcut2.png" alt="iOS Shortcut that fires the reply into Home Assistant" width="300">

The title and event name must be `boost_mobile_data_usage_event`, also add 125 100 as a contact, I found this to be more reliable

// MIMO //
export function generateRandomId(checks?: string[]) {
    let id;
    while (id === undefined || (checks && checks.includes(id))) {
        id = Math.random().toString(36).substring(2, 15);
    }
    return id;
}

export function cleanEntityId(entityId: string) {
    return entityId.toLowerCase().replace(" - ", "_").replace(/\s/g, "_").replace(/[\W]+/g, "")
}

export function getEntityId(scope: string, friendlyName: string) {
    return `${scope}.${cleanEntityId(friendlyName)}`;
}

/** Split a comma separated list of entity ids, ignoring whitespace and empty entries */
export function parseEntityIds(value?: string): string[] {
    if (!value) { return []; }
    return value.split(",").map(id => id.trim()).filter(id => id != "");
}

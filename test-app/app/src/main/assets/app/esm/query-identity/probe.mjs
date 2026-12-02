import { createRequire } from "ns:module";
import { name as siblingName } from "./sibling.mjs";

export const url = import.meta.url;
export const search = new URL(import.meta.url).search;
export const dirname = import.meta.dirname;
export const staticSibling = siblingName;
export const required = createRequire(import.meta.url)("./sibling-cjs.js").name;

export function dynamicSibling() {
    return import("./sibling.mjs").then((m) => m.name);
}

export function scopedImport() {
    return import("ns-query-identity-scoped").then((m) => m.name);
}

export function startWorker() {
    return new Worker("./query-worker.js");
}

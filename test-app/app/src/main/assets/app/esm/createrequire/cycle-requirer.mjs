import { createRequire } from "node:module";

let attempt;
try {
    createRequire(import.meta.url)("./cycle-root.mjs");
    attempt = "<no error thrown>";
} catch (e) {
    attempt = String(e && e.code) + ": " + String((e && e.message) || e);
}

export { attempt };

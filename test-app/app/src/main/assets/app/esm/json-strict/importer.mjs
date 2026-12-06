export function load(spec) {
    return import(spec, { with: { type: "json" } });
}

export function load(spec, options) {
    return options === undefined ? import(spec) : import(spec, options);
}

export function evalLoad(spec) {
    return eval("import(spec)");
}

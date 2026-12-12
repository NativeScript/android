// The compat globals are assembled per isolate, so a worker's globals must be
// its own module instance's functions.
onmessage = function () {
    var android = require("ns:interop/android");
    var runtime = require("ns:runtime");
    postMessage({
        casts: ["long", "byte", "short", "char", "float", "double"].every(function (name) {
            return globalThis[name] === android[name];
        }),
        newJavaArray: Array.create === android.newJavaArray,
        escapeException: interop.escapeException === runtime.escapeException,
        nativeClass: NativeClass === require("ns:interop").NativeClass &&
            interop.initializer === require("ns:interop").initializer,
        arrayLength: android.newJavaArray("int", 4).length,
    });
};

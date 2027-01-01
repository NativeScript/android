var calls = require("ns:native/android/calls");
var interop = require("ns:interop");

var counted = 0;
calls.each(new Int32Array(3), 3, function () { counted++; }, null);
// Left registered when the worker ends.
var listener = new interop.FunctionReference(function () { counted++; });
calls.set_listener(listener);

self.postMessage({
    sum: calls.adder()(2, 3),
    counted: counted,
    version: calls.CALLS_VERSION,
    isGlobal: "echo_int32" in globalThis,
});

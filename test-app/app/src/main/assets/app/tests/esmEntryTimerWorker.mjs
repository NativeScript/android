// An ES module worker entry whose top-level await parks on a JS timer, which
// fires from the worker's own event loop after the entry came back pending.
// The runtime primitive is used directly: this fixture pins the runtime's own
// ordered-lane timers.
const settled = await new Promise(function (resolve) {
    __ns__setTimeout(function () { resolve("ok"); }, 10);
});

globalThis.onmessage = function (msg) {
    postMessage("timer-entry:" + settled + ":" + msg.data);
};

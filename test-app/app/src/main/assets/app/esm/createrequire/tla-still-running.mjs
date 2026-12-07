// Started by import() and still parked in its top-level await when a pumping
// require() asks for it. Its export is declared after the await, so a
// namespace read before the evaluation settled would throw.
globalThis.__nsTlaStillRunningStarted = true;

await new Promise(function (resolve) {
    __ns__setTimeout(resolve, 300);
});

export const value = "settled";

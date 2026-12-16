var nsInspector = require("ns:inspector");
var provided = nsInspector.provide("NsInspectorWorkerDomain");
var handled = nsInspector.handle("NsInspectorWorkerDomain.ping", function () { return {}; });
var marked = nsInspector.subtype(function WorkerNode() {}.prototype, "node", { describe: function () { return "WorkerNode"; } });
nsInspector.emit("NsInspectorWorkerDomain.event", {});
var result = {
    enabled: nsInspector.isEnabled("NsInspectorWorkerDomain"),
    sessions: nsInspector.sessions().length,
    stack: typeof nsInspector.captureStackTrace(),
    clock: typeof nsInspector.monotonicTime(),
};
marked.dispose();
handled.dispose();
provided.dispose();
postMessage(result);

describe("ns:inspector", function () {
    var nsInspector = require("ns:inspector");
    var disposables = [];

    function keep(disposable) {
        disposables.push(disposable);
        return disposable;
    }

    afterEach(function () {
        disposables.forEach(function (disposable) {
            disposable.dispose();
        });
        disposables = [];
    });

    it("exposes frozen exports", function () {
        expect(Object.isFrozen(nsInspector)).toBe(true);
    });

    // The export set is public API, declared in the iOS runtime's
    // types/ns-inspector.d.ts and in docs/ns-builtin-modules.md; all of them
    // must change together.
    it("exposes exactly the declared surface", function () {
        expect(Object.keys(nsInspector).sort()).toEqual([
            "ProtocolError", "captureStackTrace", "emit", "handle", "isEnabled",
            "monotonicTime", "on", "provide", "sessions", "subtype", "wallTime",
        ]);
    });

    it("is a singleton per realm", function () {
        expect(require("ns:inspector")).toBe(nsInspector);
    });

    it("validates names, functions and options", function () {
        expect(function () { nsInspector.provide("lowercase"); }).toThrowError(TypeError);
        expect(function () { nsInspector.provide("Two words"); }).toThrowError(TypeError);
        expect(function () { nsInspector.provide("Valid", 5); }).toThrowError(TypeError);
        expect(function () { nsInspector.provide("Valid", { alwaysEnabled: "yes" }); }).toThrowError(TypeError);
        expect(function () { nsInspector.handle("Valid", function () {}); }).toThrowError(TypeError);
        expect(function () { nsInspector.handle("valid.command", function () {}); }).toThrowError(TypeError);
        expect(function () { nsInspector.handle("Valid.command"); }).toThrowError(TypeError);
        expect(function () { nsInspector.handle("Valid.command", function () {}, { order: "first" }); }).toThrowError(TypeError);
        expect(function () { nsInspector.on("open", function () {}); }).toThrowError(TypeError);
        expect(function () { nsInspector.on("enable", function () {}); }).toThrowError(TypeError);
        expect(function () { nsInspector.on("close"); }).toThrowError(TypeError);
        expect(function () { nsInspector.isEnabled("Valid", {}); }).toThrowError(TypeError);
        expect(function () { nsInspector.sessions("lowercase"); }).toThrowError(TypeError);
    });

    it("validates subtype registrations", function () {
        [undefined, null, 1, "proto"].forEach(function (prototype) {
            expect(function () { nsInspector.subtype(prototype, "node"); }).toThrowError(TypeError);
        });
        ["array", "Node", undefined].forEach(function (name) {
            expect(function () { nsInspector.subtype({}, name); }).toThrowError(TypeError);
        });
        expect(function () { nsInspector.subtype({}, "node", 5); }).toThrowError(TypeError);
        expect(function () { nsInspector.subtype({}, "node", { describe: "Label" }); }).toThrowError(TypeError);
        var marked = nsInspector.subtype(function View() {}.prototype, "node", { describe: function () { return "View"; } });
        expect(Object.isFrozen(marked)).toBe(true);
        marked.dispose();
        marked.dispose();
        keep(nsInspector.subtype(function () {}, "node"));
    });

    it("refuses the domains the runtime implements", function () {
        ["Runtime", "Debugger", "Profiler", "HeapProfiler", "Console", "Schema", "Target", "IO", "Tracing"].forEach(function (name) {
            expect(function () { nsInspector.provide(name); }).toThrowError(/implemented by the runtime/);
            expect(function () { nsInspector.handle(name + ".anything", function () {}); }).toThrowError(/implemented by the runtime/);
            expect(function () { nsInspector.on("enable", name, function () {}); }).toThrowError(/implemented by the runtime/);
        });
    });

    it("refuses handlers for the commands the runtime answers", function () {
        expect(function () { nsInspector.handle("NsInspectorTests.enable", function () {}); }).toThrowError(/answered by the runtime/);
        expect(function () { nsInspector.handle("NsInspectorTests.disable", function () {}); }).toThrowError(/answered by the runtime/);
        expect(function () { nsInspector.handle("Network.loadNetworkResource", function () {}); }).toThrowError(/answered by the runtime/);
    });

    it("counts providers, and refuses a conflicting alwaysEnabled", function () {
        var first = keep(nsInspector.provide("NsInspectorTestsShared"));
        var second = keep(nsInspector.provide("NsInspectorTestsShared"));
        expect(function () { nsInspector.provide("NsInspectorTestsShared", { alwaysEnabled: true }); }).toThrowError(/already provided/);
        first.dispose();
        expect(function () { nsInspector.provide("NsInspectorTestsShared", { alwaysEnabled: true }); }).toThrowError(/already provided/);
        second.dispose();
        keep(nsInspector.provide("NsInspectorTestsShared", { alwaysEnabled: true }));
    });

    it("returns idempotent disposables", function () {
        var handled = nsInspector.handle("NsInspectorTests.command", function () {});
        expect(Object.isFrozen(handled)).toBe(true);
        expect(typeof handled.dispose).toBe("function");
        if (typeof Symbol.dispose === "symbol") {
            expect(handled[Symbol.dispose]).toBe(handled.dispose);
        }
        handled.dispose();
        handled.dispose();
    });

    it("is not enabled without a client, and emits nowhere", function () {
        keep(nsInspector.provide("NsInspectorTestsQuiet"));
        expect(nsInspector.isEnabled("NsInspectorTestsQuiet")).toBe(false);
        expect(nsInspector.sessions("NsInspectorTestsQuiet")).toEqual([]);
        nsInspector.emit("NsInspectorTestsQuiet.event", { a: 1 });
        nsInspector.emit("NsInspectorTestsQuiet.event");
        nsInspector.emit("NsInspectorTestsQuiet.event", function () { throw new Error("never called"); });
        expect(function () { nsInspector.emit(5); }).toThrowError(TypeError);
        expect(function () { nsInspector.emit("event", {}); }).toThrowError(TypeError);
        [null, 1, "x", []].forEach(function (params) {
            expect(function () { nsInspector.emit("NsInspectorTestsQuiet.event", params); }).toThrowError(TypeError);
        });
    });

    it("builds protocol errors with a code", function () {
        var error = new nsInspector.ProtocolError(-32602, "bad params");
        expect(error instanceof Error).toBe(true);
        expect(error.name).toBe("ProtocolError");
        expect(error.code).toBe(-32602);
        expect(error.message).toBe("bad params");
        expect(function () { return new nsInspector.ProtocolError("x", "y"); }).toThrowError(TypeError);
    });

    it("reads the clocks", function () {
        var first = nsInspector.monotonicTime();
        var second = nsInspector.monotonicTime();
        expect(typeof first).toBe("number");
        expect(second >= first).toBe(true);
        expect(Math.abs(nsInspector.wallTime() - Date.now() / 1000)).toBeLessThan(5);
    });

    it("captures the caller's stack when the inspector is available", function () {
        var trace = nsInspector.captureStackTrace();
        if (trace !== undefined) {
            expect(Array.isArray(trace.callFrames)).toBe(true);
            expect(trace.callFrames.length).toBeGreaterThan(0);
        }
    });

    it("is inert in a worker", function (done) {
        var worker = new Worker("./nsInspectorWorker.js");
        worker.onmessage = function (event) {
            expect(event.data).toEqual({ enabled: false, sessions: 0, stack: "undefined", clock: "number" });
            worker.terminate();
            done();
        };
        worker.onerror = function (event) {
            expect(String(event.message)).toBe("<no worker error>");
            worker.terminate();
            done();
        };
    });
});

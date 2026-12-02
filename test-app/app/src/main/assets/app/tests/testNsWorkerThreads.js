describe("ns:worker_threads", function () {
    var nsWorkerThreads = require("ns:worker_threads");

    it("exposes frozen exports", function () {
        expect(Object.isFrozen(nsWorkerThreads)).toBe(true);
        expect(typeof nsWorkerThreads.Worker).toBe("function");
    });

    // The export set is public API, declared in the iOS runtime's
    // types/ns-worker-threads.d.ts and in docs/ns-builtin-modules.md; all of
    // them must change together.
    it("exposes exactly the declared surface", function () {
        expect(Object.keys(nsWorkerThreads).sort()).toEqual(["Worker"]);
    });

    it("exports the Worker the global holds", function () {
        expect(nsWorkerThreads.Worker).toBe(globalThis.Worker);
    });

    it("is a singleton per realm", function () {
        expect(require("ns:worker_threads")).toBe(nsWorkerThreads);
    });

    it("resolves to the same module object through import", function (done) {
        import("ns:worker_threads").then(function (ns) {
            expect(ns.default).toBe(nsWorkerThreads);
            expect(ns.Worker).toBe(nsWorkerThreads.Worker);
            done();
        }).catch(function (error) {
            fail("import rejected: " + String((error && error.message) || error));
            done();
        });
    });

    it("is a distinct module object from the node:worker_threads shim", function () {
        var shim = require("node:worker_threads");
        expect(shim).not.toBe(nsWorkerThreads);
        expect(Object.isFrozen(shim)).toBe(true);
    });

    // Cross-platform code passes both platforms' option objects; each runtime
    // reads its own and ignores the other's.
    it("constructs a worker with the runtime's options, ignoring the iOS ones", function (done) {
        var worker = new nsWorkerThreads.Worker("./workerOptionsPriorityWorker.js", {
            android: { priority: "lessFavorable" },
            ios: { priority: "utility" },
            resourceLimits: { maxOldGenerationSizeMb: 64 },
        });
        var settled = false;
        var finish = function () {
            if (settled) {
                return;
            }
            settled = true;
            worker.terminate();
            done();
        };
        worker.onmessage = function (event) {
            try {
                expect(event.data.priority).toBe(1);
            } finally {
                finish();
            }
        };
        worker.onerror = function (event) {
            try {
                expect(String(event.message)).toBe("<no worker error>");
            } finally {
                finish();
            }
        };
    });

    it("hands a worker realm its own constructor, not whatever the global names", function (done) {
        var worker = new Worker("./nsWorkerThreadsIdentityWorker.js");
        worker.onmessage = function (event) {
            expect(event.data).toEqual({ isOriginal: true, isImpostor: false, frozen: true });
            worker.terminate();
            done();
        };
        worker.onerror = function (event) {
            worker.terminate();
            fail("worker error: " + event.message);
            done();
        };
    });
});

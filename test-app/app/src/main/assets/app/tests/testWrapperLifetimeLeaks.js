describe("Wrapper lifetime leak probe", function () {
    var runtime = require("ns:runtime");
    var mode = runtime.getConfig("wrapperLifetimeMode");
    var canary = mode === "canary";
    var Holder = com.tns.tests.WrapperHolder;
    // WeakRefs, so the spec itself keeps nothing it planted alive.
    var planted = [];
    // Alive for the whole suite: what leaks is the entry's value.
    var probeMap = new WeakMap();
    var report;
    var canaryRebuilds;

    function cyclesThrough(edge) {
        return report.cycles.filter(function (cycle) {
            return cycle.path.indexOf("--" + edge + "-->") !== -1;
        });
    }

    // Each probe dumps the Java heap, so every shape is planted once and probed once, on a
    // later task: a WeakRef keeps its target alive until the job that made it ends.
    beforeAll(function (done) {
        // A cycle through Java whose object's canary was rebuilt since: the record also
        // keeps a copy of the rebuilt canary, which must not read as a root.
        (function () {
            var rebuilt = new java.lang.Runnable({ run: function () {} });
            var list = new java.util.ArrayList();
            list.add(rebuilt);
            rebuilt.probeRebuiltList = list;
            planted.push(new WeakRef(rebuilt));
            Holder.held = list;
        })();
        // The canary dies on a later job: a WeakRef keeps its target until the job ends.
        setTimeout(function () {
            gc();
            java.lang.System.nanoTime();
            java.lang.Runtime.getRuntime().gc();
            gc();
            java.lang.System.nanoTime();
            var rebuildsBefore = runtime.getWrapperLifetimeStats().canaryRebuilds;
            (function () {
                // A read: the rebuilt canary's copy stays current.
                Holder.held.get(0).probeRebuiltList.size();
            })();
            canaryRebuilds = runtime.getWrapperLifetimeStats().canaryRebuilds - rebuildsBefore;
            Holder.held = null;
            (function () {
                // A JS property referencing its own object.
                var selfReferencing = new java.lang.Runnable({ run: function () {} });
                selfReferencing.probeSelf = selfReferencing;
                planted.push(new WeakRef(selfReferencing));

                var twin = new java.lang.Runnable({ run: function () {} });
                twin.probeSelf = twin;
                planted.push(new WeakRef(twin));

                // A cycle through Java: the object's state holds a list that holds the object.
                var listed = new java.lang.Runnable({ run: function () {} });
                var list = new java.util.ArrayList();
                list.add(listed);
                listed.probeList = list;
                planted.push(new WeakRef(listed));

                // Held by a Java static: alive for a reason of its own, not a leak.
                var held = new java.lang.Runnable({ run: function () {} });
                held.probeHeld = held;
                Holder.held = held;
                planted.push(new WeakRef(held));

                // A WeakMap value referencing its own key: in canary mode the key is the
                // object's lifetime key, which its record holds.
                var mapped = new java.lang.Runnable({ run: function () {} });
                probeMap.set(mapped, { probeMapped: mapped });
                planted.push(new WeakRef(mapped));

                // A back reference through a WeakRef keeps nothing.
                var weak = new java.lang.Runnable({ run: function () {} });
                weak.probeWeak = new WeakRef(weak);
            })();
            (function () {
                // A method closing over its own object: the cycle runs through the object's
                // prototype, its implementation object. In a function of its own, so no other
                // planted closure shares the context that holds it.
                var probeClosed = new java.lang.Runnable({
                    run: function () {
                        return probeClosed;
                    }
                });
                planted.push(new WeakRef(probeClosed));
            })();
            setTimeout(function () {
                report = runtime.findLeakCycles();
                console.log("leak probe: " + JSON.stringify({
                    leaked: report.leaked,
                    leakedOutsideCycles: report.leakedOutsideCycles,
                    probed: report.probed,
                    cycles: report.cycles.length,
                    durationMs: report.durationMs,
                    dumpBytes: report.dumpBytes
                }));
                report.cycles.forEach(function (cycle) {
                    console.log("leak probe cycle: " + cycle.signature);
                });
                done();
            }, 0);
        }, 0);
    }, 20000);

    afterAll(function () {
        Holder.held = null;
        planted.forEach(function (ref) {
            var object = ref.deref();
            if (object !== undefined) {
                __releaseNativeCounterpart(object);
            }
        });
        planted = [];
        report = null;
    });

    it("reports the heaps it joined (" + mode + ")", function () {
        expect(report.mode).toBe(mode);
        expect(Array.isArray(report.cycles)).toBe(true);
        if (!canary) {
            // Nothing to look for: no dump is taken.
            expect(report.leaked).toBe(0);
            expect(report.javaObjects).toBeUndefined();
            return;
        }
        expect(report.javaObjects).toBeGreaterThan(0);
        expect(report.jsNodes).toBeGreaterThan(0);
        expect(report.probed).toBeGreaterThan(0);
        expect(report.truncated).toBe(false);
        expect(report.durationMs).toBeGreaterThan(0);
    });

    it("finds an object whose JS state references it", function () {
        var cycles = cyclesThrough("probeSelf");
        if (!canary) {
            // Resurrection breaks it: nothing keeps the object once JS lets go.
            expect(cycles.length).toBe(0);
            return;
        }
        expect(cycles.length).toBe(2);
        expect(cycles[0].path).toContain("--ns:kept-->");
        expect(cycles[0].path).toContain("--ns:wrapper-->");
        expect(cycles[0].members.length).toBe(1);
    });

    it("gives the same shape the same signature, free of ids", function () {
        if (!canary) {
            return;
        }
        var cycles = cyclesThrough("probeSelf");
        expect(cycles[0].signature).toBe(cycles[1].signature);
    });

    it("finds a cycle through a Java collection", function () {
        var cycles = cyclesThrough("probeList");
        if (!canary) {
            expect(cycles.length).toBe(0);
            return;
        }
        expect(cycles.length).toBe(1);
        expect(cycles[0].path).toContain("--java.util.ArrayList.elementData-->");
    });

    it("finds a cycle through a WeakMap value that references its key", function () {
        var cycles = cyclesThrough("probeMapped");
        if (!canary) {
            expect(cycles.length).toBe(0);
            return;
        }
        expect(cycles.length).toBe(1);
        expect(cycles[0].path).toContain("--WeakMap value-->");
    });

    it("finds a cycle through a method that closes over its object", function () {
        var cycles = cyclesThrough("probeClosed");
        if (!canary) {
            expect(cycles.length).toBe(0);
            return;
        }
        expect(cycles.length).toBe(1);
        expect(cycles[0].path).toContain("--ns:kept-->");
        expect(cycles[0].path).toContain("--ns:wrapper-->");
    });

    it("finds a cycle through Java after the object's canary was rebuilt", function () {
        var cycles = cyclesThrough("probeRebuiltList");
        if (!canary) {
            expect(cycles.length).toBe(0);
            return;
        }
        expect(canaryRebuilds).toBeGreaterThan(0);
        expect(cycles.length).toBe(1);
    });

    it("does not report an object Java holds for a reason of its own", function () {
        expect(cyclesThrough("probeHeld").length).toBe(0);
    });

    it("does not report a back reference through a WeakRef", function () {
        expect(cyclesThrough("probeWeak").length).toBe(0);
    });

    it("settles the wrappers that died since the last collection first", function () {
        if (!canary) {
            return;
        }
        (function () {
            for (var i = 0; i < 50; i++) {
                new java.lang.StringBuilder("probeGarbage");
            }
        })();
        // Read as leaked if unsettled: their Java objects are still held for them.
        expect(runtime.findLeakCycles().leaked).toBeLessThanOrEqual(report.leaked);
    }, 20000);
});

// What the armed snapshot carries is only visible to a heap snapshot (the inspector's
// HeapProfiler.takeHeapSnapshot), which JS cannot take: these check the arming.
describe("Heap snapshot preparation", function () {
    var runtime = require("ns:runtime");
    var Holder = com.tns.tests.WrapperHolder;

    afterEach(function () {
        Holder.held = null;
    });

    it("arms the next snapshot with the Java heap the wrappers reach", function () {
        // A wrapper alive across the dump, holding a Java collection.
        var list = new java.util.ArrayList();
        list.add(new java.lang.StringBuilder("prepared"));
        Holder.held = list;
        var result = runtime.prepareHeapSnapshot();
        expect(result.armed).toBe(true);
        expect(result.wrapped).toBeGreaterThan(0);
        expect(result.javaNodes).toBeGreaterThan(result.wrapped);
        expect(result.rooted).toBeGreaterThan(0);
        expect(result.roots).toBeGreaterThan(0);
        expect(result.roots).toBeLessThanOrEqual(result.rooted);
        expect(result.javaObjects).toBeGreaterThan(result.javaNodes);
        expect(result.dumpBytes).toBeGreaterThan(0);
        expect(result.durationMs).toBeGreaterThan(0);
        expect(list.size()).toBe(1);
    }, 20000);

    it("re-arms cleanly when prepared again", function () {
        expect(runtime.prepareHeapSnapshot().armed).toBe(true);
        expect(runtime.prepareHeapSnapshot({ timeoutMs: 60000 }).armed).toBe(true);
    }, 30000);

    it("accepts strict and ignores it", function () {
        expect(runtime.prepareHeapSnapshot({ strict: true }).armed).toBe(true);
        expect(runtime.prepareHeapSnapshot({ strict: false }).armed).toBe(true);
    }, 30000);

    it("disarms at its timeout", function (done) {
        expect(runtime.prepareHeapSnapshot({ timeoutMs: 1 }).armed).toBe(true);
        setTimeout(function () {
            // The disarm ran: preparing again and the leak probe's own snapshot both work.
            expect(runtime.prepareHeapSnapshot({ timeoutMs: 1 }).armed).toBe(true);
            expect(Array.isArray(runtime.findLeakCycles().cycles)).toBe(true);
            done();
        }, 50);
    }, 30000);

    it("leaves findLeakCycles working while armed", function () {
        expect(runtime.prepareHeapSnapshot().armed).toBe(true);
        var report = runtime.findLeakCycles();
        expect(Array.isArray(report.cycles)).toBe(true);
        expect(report.mode).toBe(runtime.getConfig("wrapperLifetimeMode"));
    }, 30000);

    it("rejects malformed options", function () {
        expect(function () {
            runtime.prepareHeapSnapshot(5);
        }).toThrowError(TypeError, /options must be an object/);
        expect(function () {
            runtime.prepareHeapSnapshot({ timeoutMs: "1000" });
        }).toThrowError(TypeError, /timeoutMs must be a number/);
        [0, -1, Infinity, NaN].forEach(function (timeoutMs) {
            expect(function () {
                runtime.prepareHeapSnapshot({ timeoutMs: timeoutMs });
            }).toThrowError(RangeError, /timeoutMs must be positive and finite/);
        });
    });
});

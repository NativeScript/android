// Needs "codeCache": true in the app's package.json and a build that is not
// debuggable; otherwise no runtime reads or writes the caches these specs race
// on, and only the loaded values are checked.
describe("Script code caches with workers starting together", function () {
    var cachesEnabled = !!require("../package.json").android.codeCache &&
        typeof require("ns:module").canonicalizeHttpUrlKey !== "function";
    var moduleNames = ["modA", "modB", "modC", "modD", "modE", "modF"];
    var entryCount = 6;
    var batchSize = entryCount * 2;
    var fixtureDir = __dirname + "/concurrentStartup";

    var expected = {};
    moduleNames.forEach(function (name) {
        expected[name] = require("./concurrentStartup/" + name).value;
    });

    var codeCaches = require("./codeCacheFiles");
    var sourcePath = function (name) {
        return fixtureDir + "/" + name + ".js";
    };
    var cacheFile = function (name) {
        return new java.io.File(codeCaches.fileFor(sourcePath(name), "script"));
    };

    var dropCaches = function () {
        moduleNames.forEach(function (name) {
            cacheFile(name).delete();
        });
    };

    // Resolves with every worker's reported values once all of them have
    // reported. A worker error terminates the whole batch and rejects only
    // once every worker's thread has ended (`nsworkerended`), so no worker from
    // a failed batch is still writing caches when the next spec drops them.
    // A worker writes its caches only after a quiet period and drops the ones
    // still queued when it ends, so `lingerMs` keeps reported workers alive.
    var runBatch = function (lingerMs) {
        return new Promise(function (resolve, reject) {
            var reports = [];
            var workers = [];
            var ended = 0;
            var failure = null;
            var rejectOnceAllEnded = function () {
                if (failure !== null && ended === workers.length) {
                    reject(failure);
                }
            };
            for (var i = 0; i < batchSize; i++) {
                (function (entry) {
                    var worker = new Worker("./concurrentStartup/worker" + entry + ".js");
                    workers.push(worker);
                    worker.addEventListener("nsworkerended", function () {
                        ended++;
                        rejectOnceAllEnded();
                    });
                    worker.onmessage = function (msg) {
                        if (lingerMs) {
                            setTimeout(function () {
                                worker.terminate();
                            }, lingerMs);
                        } else {
                            worker.terminate();
                        }
                        if (failure !== null) {
                            return;
                        }
                        reports.push({ entry: entry, values: msg.data.values });
                        if (reports.length === batchSize) {
                            resolve(reports);
                        }
                    };
                    worker.onerror = function (e) {
                        if (failure !== null) {
                            return;
                        }
                        failure = new Error("worker" + entry + ": " + (e && e.message ? e.message : e));
                        workers.forEach(function (w) {
                            w.terminate();
                        });
                        rejectOnceAllEnded();
                    };
                })(i % entryCount);
            }
        });
    };

    var expectValues = function (reports) {
        expect(reports.length).toBe(batchSize);
        reports.forEach(function (report) {
            expect({ entry: report.entry, values: report.values })
                .toEqual({ entry: report.entry, values: expected });
        });
    };

    // A cold batch has some workers compiling and publishing a module's cache
    // while others, further along their rotated load order, already consume
    // it. Several rounds widen the chance of a reader overlapping a writer.
    it("loads correct modules while caches are written and read concurrently", async function () {
        for (var round = 0; round < 4; round++) {
            dropCaches();
            expectValues(await runBatch());
        }
        expectValues(await runBatch());
    }, 120000);

    it("publishes caches for their source's current mtime and leaves no temporaries", async function () {
        if (!cachesEnabled) {
            pending("code caches are off: debuggable build or no \"codeCache\": true");
        }
        dropCaches();
        expectValues(await runBatch(3000));
        // Every worker publishes the same caches through one serial writer, so
        // a file exists while later writes of it may still be in flight.
        var leftovers = function () {
            return moduleNames.reduce(function (found, name) {
                return found.concat(codeCaches.temporariesOf(String(cacheFile(name).getAbsolutePath())));
            }, []);
        };
        var deadline = Date.now() + 5000;
        while (Date.now() < deadline && (leftovers().length > 0 || !moduleNames.every(function (name) {
            return cacheFile(name).exists();
        }))) {
            await new Promise(function (resolve) {
                setTimeout(resolve, 100);
            });
        }

        moduleNames.forEach(function (name) {
            var cache = String(cacheFile(name).getAbsolutePath());
            expect(name + ": " + codeCaches.isFresh(cache, sourcePath(name))).toBe(name + ": true");
        });
        expect(leftovers()).toEqual([]);
    }, 60000);
});

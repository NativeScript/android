// Needs "codeCache": true in the app's package.json; without it no runtime
// reads or writes the caches these specs race on.
describe("Script code caches with workers starting together", function () {
    var moduleNames = ["modA", "modB", "modC", "modD", "modE", "modF"];
    var entryCount = 6;
    var batchSize = entryCount * 2;
    var fixtureDir = __dirname + "/concurrentStartup";

    var expected = {};
    moduleNames.forEach(function (name) {
        expected[name] = require("./concurrentStartup/" + name).value;
    });

    var cacheDir = new java.io.File(new java.io.File(__approot).getParentFile(), "code_cache/v8");

    // Mirrors the runtime's entry name: FNV-1a 64 of the logical path.
    var cacheFile = function (name) {
        var hash = 0xcbf29ce484222325n;
        var mask = (1n << 64n) - 1n;
        var bytes = new TextEncoder().encode(fixtureDir + "/" + name + ".js");
        for (var i = 0; i < bytes.length; i++) {
            hash ^= BigInt(bytes[i]);
            hash = (hash * 0x100000001b3n) & mask;
        }
        return new java.io.File(cacheDir, hash.toString(16).padStart(16, "0") + ".cache");
    };

    var readBytes = function (file) {
        var raf = new java.io.RandomAccessFile(file, "r");
        var bytes = Array.create("byte", raf.length());
        raf.readFully(bytes);
        raf.close();
        return bytes;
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
    var runBatch = function () {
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
                        worker.terminate();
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

    it("publishes complete caches and leaves no temporaries", async function () {
        dropCaches();
        expectValues(await runBatch());

        moduleNames.forEach(function (name) {
            var cache = cacheFile(name);
            expect(name + ": " + cache.exists()).toBe(name + ": true");
            // 24-byte header; bytes 16..19 are the payload length.
            var bytes = readBytes(cache);
            var magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
            var payloadLength = ((bytes[16] & 255) | ((bytes[17] & 255) << 8) |
                    ((bytes[18] & 255) << 16) | ((bytes[19] & 255) << 24)) >>> 0;
            expect(name + ": " + magic).toBe(name + ": NSCC");
            expect(name + ": " + payloadLength).toBe(name + ": " + (bytes.length - 24));
        });

        var names = cacheDir.list() || [];
        var leftovers = [];
        for (var i = 0; i < names.length; i++) {
            if (String(names[i]).indexOf(".cache.") !== -1) {
                leftovers.push(String(names[i]));
            }
        }
        expect(leftovers).toEqual([]);
    }, 60000);
});

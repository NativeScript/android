// Worker entry names resolve as Node's Worker resolves them, except that a
// "./" or "../" name not found next to the caller is tried from the app root.
describe("Worker entry names", function () {
    var originalTimeout;

    beforeEach(function () {
        originalTimeout = jasmine.DEFAULT_TIMEOUT_INTERVAL;
        jasmine.DEFAULT_TIMEOUT_INTERVAL = 15000;
    });

    afterEach(function () {
        jasmine.DEFAULT_TIMEOUT_INTERVAL = originalTimeout;
    });

    function constructionError(name) {
        try {
            new Worker(name).terminate();
        } catch (e) {
            return e;
        }
        return undefined;
    }

    it("throws ERR_WORKER_PATH from the constructor for a bare name", function () {
        var error = constructionError("eventLoopEchoWorker.js");

        expect(error instanceof TypeError).toBe(true);
        expect(error.code).toBe("ERR_WORKER_PATH");
        expect(error.message).toContain('Received "eventLoopEchoWorker.js"');
    });

    it("reports the caller's directory when neither it nor the app root has the entry", function () {
        var error = constructionError("./missingEntryWorker.js");

        expect(error instanceof Error).toBe(true);
        expect(error.code).toBe("MODULE_NOT_FOUND");
        var prefix = "Cannot find module './missingEntryWorker.js' (tried " + __dirname + "/missingEntryWorker.js";
        expect(error.message.substr(0, prefix.length)).toBe(prefix);
    });

    it("runs a ./ entry from the app root when the caller's directory lacks it", function (done) {
        var worker = new Worker("./tests/eventLoopEchoWorker.js");
        worker.onmessage = function (msg) {
            expect(msg.data).toBe("app-root");
            worker.terminate();
            done();
        };
        worker.onerror = function (e) {
            expect("worker error: " + e.message).toBe("no error");
            worker.terminate();
            done();
        };
        worker.postMessage("app-root");
    });

    it("runs a ~name entry from the app root", function (done) {
        var worker = new Worker("~tests/eventLoopEchoWorker.js");
        worker.onmessage = function (msg) {
            expect(msg.data).toBe("tilde");
            worker.terminate();
            done();
        };
        worker.onerror = function (e) {
            expect("worker error: " + e.message).toBe("no error");
            worker.terminate();
            done();
        };
        worker.postMessage("tilde");
    });

    it("reports a JSON entry as not a JavaScript module", function (done) {
        var worker = new Worker("~/tests/package.json");
        worker.onmessage = function (msg) {
            expect("worker message: " + msg.data).toBe("no message");
            worker.terminate();
            done();
        };
        // Returns true so the error is not re-reported on the main global scope.
        worker.onerror = function (e) {
            expect(e.message).toContain("Cannot run " + __dirname + "/package.json as an entry: it is not a JavaScript module");
            worker.terminate();
            done();
            return true;
        };
    });
});

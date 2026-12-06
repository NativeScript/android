// A JSON module is JSON.parse of its text: text that is not strict JSON is a
// SyntaxError naming the module, and nothing in it runs.
describe("JSON modules", function () {
    var appRoot = __dirname.slice(0, __dirname.length - "/tests".length);
    var dir = "~/esm/json-strict/";
    var fileUrl = "file://" + appRoot + "/esm/json-strict/";
    var origin = "http://127.0.0.1:" + com.tns.tests.ModuleTestServer.ensureStarted();
    var httpSeq = 0;
    var isDebugBuild = typeof require("ns:module").canonicalizeHttpUrlKey === "function";

    function skipHttpInRelease() {
        if (!isDebugBuild) {
            pending("the release allowlist does not admit the loopback module server");
            return true;
        }
        return false;
    }

    var originalTimeout;
    beforeEach(function () {
        originalTimeout = jasmine.DEFAULT_TIMEOUT_INTERVAL;
        jasmine.DEFAULT_TIMEOUT_INTERVAL = 15000;
    });
    afterEach(function () {
        jasmine.DEFAULT_TIMEOUT_INTERVAL = originalTimeout;
    });

    function load(spec) {
        return import(dir + "importer.mjs").then(function (m) { return m.load(spec); });
    }

    // A URL of its own for each call, so no row reuses another's module.
    function httpJson(text) {
        return origin + "/esm/json-text.json?n=" + (++httpSeq) + "&text=" + encodeURIComponent(text);
    }

    function expectResolved(done) {
        return function (e) {
            expect("rejected: " + (e && e.name) + ": " + (e && e.message)).toBe("resolved");
            done();
        };
    }

    // The message is "<module URL>: <JSON.parse's message>"; `urlPrefix` is
    // the URL, or its start when the server reports it.
    function expectSyntaxError(promise, urlPrefix, done) {
        promise.then(function () {
            expect("resolved").toBe("rejected with a SyntaxError");
            done();
        }, function (e) {
            expect(e instanceof SyntaxError).toBe(true);
            expect(String(e && e.message).indexOf(urlPrefix)).toBe(0);
            expect(String(e && e.message)).toContain("JSON");
            done();
        });
    }

    it("loads strict JSON as the default export", function (done) {
        load("./ok.json").then(function (ns) {
            expect(ns.default).toEqual({ name: "strict" });
            expect(Object.keys(ns)).toEqual(["default"]);
            done();
        }, expectResolved(done));
    });

    it("rejects a trailing comma with the SyntaxError itself", function (done) {
        expectSyntaxError(load("./trailing-comma.json"), fileUrl + "trailing-comma.json: ", done);
    });

    it("rejects a comment", function (done) {
        expectSyntaxError(load("./comment.json"), fileUrl + "comment.json: ", done);
    });

    it("rejects whitespace-only text", function (done) {
        expectSyntaxError(load("./empty.json"), fileUrl + "empty.json: ", done);
    });

    it("rejects code after the value without running it", function (done) {
        delete globalThis.__jsonStrictInjected;
        load("./injection.json").then(function () {
            expect("resolved").toBe("rejected with a SyntaxError");
            done();
        }, function (e) {
            expect(e instanceof SyntaxError).toBe(true);
            expect(String(e && e.message).indexOf(fileUrl + "injection.json: ")).toBe(0);
            expect(globalThis.__jsonStrictInjected).toBeUndefined();
            done();
        });
    });

    it("keeps __proto__ as an own property", function (done) {
        load("./proto.json").then(function (ns) {
            var value = ns.default;
            expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
            expect(Object.prototype.hasOwnProperty.call(value, "__proto__")).toBe(true);
            expect(value.polluted).toBeUndefined();
            expect(value.own).toBe(1);
            done();
        }, expectResolved(done));
    });

    it("fails the importer's link on a static import of invalid JSON", function (done) {
        import(dir + "static-trailing-comma.mjs").then(function () {
            expect("resolved").toBe("rejected");
            done();
        }, function (e) {
            var message = String(e && e.message);
            expect(message.indexOf("Failed to instantiate module: ")).toBe(0);
            expect(message).toContain("SyntaxError: " + fileUrl + "trailing-comma.json: ");
            done();
        });
    });

    it("loads strict JSON served over HTTP", function (done) {
        if (skipHttpInRelease()) { done(); return; }
        import(httpJson('{"served": [1, 2]}'), { with: { type: "json" } }).then(function (ns) {
            expect(ns.default).toEqual({ served: [1, 2] });
            done();
        }, expectResolved(done));
    });

    it("rejects an HTTP JSON root that does not parse with the SyntaxError itself", function (done) {
        if (skipHttpInRelease()) { done(); return; }
        var url = httpJson('{"a": 1,}');
        expectSyntaxError(import(url, { with: { type: "json" } }),
                          url.slice(0, url.indexOf("&text=")), done);
    });

    it("runs no code after the value of an HTTP JSON root", function (done) {
        if (skipHttpInRelease()) { done(); return; }
        delete globalThis.__jsonStrictInjected;
        var url = httpJson('{"a": 1};globalThis.__jsonStrictInjected = true');
        import(url, { with: { type: "json" } }).then(function () {
            expect("resolved").toBe("rejected with a SyntaxError");
            done();
        }, function (e) {
            expect(e instanceof SyntaxError).toBe(true);
            expect(globalThis.__jsonStrictInjected).toBeUndefined();
            done();
        });
    });
});

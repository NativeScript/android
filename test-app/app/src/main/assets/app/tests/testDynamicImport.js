// What import() settles with, per importer kind and specifier shape. Each row
// is "ok:<what the namespace exposes>" or "rejected:<error class>:<message>",
// with the app root, the test server origin and blob URLs written as <app>,
// <origin> and <blob>. Rows run in order and share one module registry, so a
// later row can see what an earlier one loaded. Code built by `new Function`
// or an indirect eval imports with the referrer of the script that built it,
// here this file in tests/.
describe("import() resolution table", function () {
    var nsModule = require("ns:module");
    var dir = "~/esm/import-pin/";
    var appRoot = __dirname.slice(0, __dirname.length - "/tests".length);
    var origin = "http://127.0.0.1:" + com.tns.tests.ModuleTestServer.ensureStarted();
    var blobUrl = null;

    // Loopback fetches can outrun the 5s default on a cold emulator.
    var originalTimeout;
    beforeEach(function () {
        originalTimeout = jasmine.DEFAULT_TIMEOUT_INTERVAL;
        jasmine.DEFAULT_TIMEOUT_INTERVAL = 15000;
    });
    afterEach(function () {
        jasmine.DEFAULT_TIMEOUT_INTERVAL = originalTimeout;
    });

    function normalize(text) {
        var out = String(text).split(appRoot).join("<app>");
        out = out.split(origin).join("<origin>");
        if (blobUrl) {
            out = out.split(blobUrl).join("<blob>");
        }
        return out;
    }

    function exposed(ns) {
        if (ns === null || typeof ns !== "object") {
            return "non-object:" + typeof ns;
        }
        if ("name" in ns) {
            return String(ns.name);
        }
        if ("query" in ns) {
            return "query=" + ns.query;
        }
        if ("default" in ns && ns.default && typeof ns.default === "object" && "name" in ns.default) {
            return "default.name=" + ns.default.name;
        }
        // ns:module's member list differs between Debug and Release.
        if ("createRequire" in ns) {
            return "createRequire=" + typeof ns.createRequire;
        }
        return "keys=" + Object.keys(ns).sort().slice(0, 3).join(",");
    }

    function describeError(e) {
        var cls = e && e.constructor && e.constructor.name ? e.constructor.name : typeof e;
        var message = e && typeof e.message === "string" ? e.message : String(e);
        return cls + ":" + normalize(message);
    }

    function outcome(promise) {
        return Promise.resolve(promise).then(function (ns) {
            return "ok:" + exposed(ns);
        }, function (e) {
            return "rejected:" + describeError(e);
        });
    }

    var importers = {
        esm: function (spec) {
            return import(dir + "importer.mjs").then(function (m) { return m.load(spec); });
        },
        esmEval: function (spec) {
            return import(dir + "importer.mjs").then(function (m) { return m.evalLoad(spec); });
        },
        cjs: function (spec) {
            return require("../esm/import-pin/importer-cjs.js").load(spec);
        },
        newFunction: new Function("spec", "return import(spec);"),
        indirectEval: function (spec) {
            globalThis.__importPinSpec = spec;
            return (0, eval)("import(globalThis.__importPinSpec)");
        },
        http: function (spec) {
            return import(origin + "/esm/resolve/import-pin/importer.mjs").then(function (m) {
                return m.load(spec);
            });
        },
    };

    beforeAll(function () {
        nsModule.configureLoader({
            importMap: {
                imports: {
                    "ns-pin-mapped": "~/esm/import-pin/leaf.mjs",
                    "ns-pin-relative-target": "./leaf.mjs",
                    "ns-pin-chain": "ns-pin-mapped",
                    "ns-pin-dir/": "~/esm/import-pin/dir/",
                },
            },
        });
        // The bare test realm has no Blob; createObjectURL needs an instance
        // carrying `type`, and the loader only calls `.text()`.
        var previousBlob = globalThis.Blob;
        globalThis.Blob = function Blob(parts, options) {
            this._text = (parts || []).join("");
            this.type = (options && options.type) || "";
        };
        globalThis.Blob.prototype.text = function () {
            return Promise.resolve(this._text);
        };
        blobUrl = URL.createObjectURL(new Blob(["export const name = 'blob';\n"],
                                               { type: "text/javascript" }), { ext: ".mjs" });
        if (typeof previousBlob === "undefined") {
            delete globalThis.Blob;
        } else {
            globalThis.Blob = previousBlob;
        }
    });

    afterAll(function () {
        URL.revokeObjectURL(blobUrl);
        nsModule.configureLoader({ importMap: { imports: {} } });
    });

    // [importer, specifier, expected]; a specifier function is called when the
    // row runs.
    var rows = [
        ["esm", "./leaf.mjs", "ok:leaf"],
        ["esm", "../import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "./leaf", "ok:leaf"],
        ["esm", "./dir", "ok:dir-index"],
        ["esm", "./dir/", "ok:dir-index"],
        ["esm", "./leaf.mjs?v=1", "ok:leaf"],
        ["esm", "./leaf.mjs#f", "ok:leaf"],
        ["esm", "ns-pin-mapped", "ok:leaf"],
        ["esm", "ns-pin-relative-target", "ok:leaf"],
        ["esm", "ns-pin-chain", "rejected:Error:Cannot find module 'ns-pin-mapped' (tried <app>/ns-pin-mapped)"],
        ["esm", "ns-pin-dir/index.mjs", "ok:dir-index"],
        ["esm", "ns-pin-unmapped", "rejected:Error:Cannot find module 'ns-pin-unmapped' (tried <app>/ns-pin-unmapped)"],
        ["esm", "~/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "/app/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", function () { return appRoot + "/esm/import-pin/leaf.mjs"; }, "ok:leaf"],
        ["esm", "file:///app/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", function () { return "file://" + appRoot + "/esm/import-pin/leaf.mjs"; }, "ok:leaf"],
        ["esm", "./data.json", "ok:default.name=json"],
        ["esm", "ns:module", "ok:createRequire=function"],
        ["esm", "node:url", "ok:keys=URL,URLSearchParams,default"],
        ["esm", "ns:import-pin-missing", "rejected:Error:No such built-in module: ns:import-pin-missing"],
        ["esm", function () { return blobUrl; }, "ok:blob"],
        ["esm", function () { return blobUrl + "?x"; }, "rejected:Error:Blob not found: <blob>?x"],
        ["esm", function () { return blobUrl + "#f"; }, "ok:blob"],
        ["esm", "./missing.mjs", "rejected:Error:Cannot find module './missing.mjs' (tried <app>/esm/import-pin/missing.mjs)"],
        ["esm", "~/esm/import-pin/missing.mjs", "rejected:Error:Cannot find module '~/esm/import-pin/missing.mjs' (tried <app>/app/esm/import-pin/missing.mjs)"],
        ["esm", "./syntax-error.mjs", "rejected:SyntaxError:Unexpected token ';'"],
        ["esm", "./link-export.mjs", "rejected:Error:Failed to instantiate module: ./link-export.mjs — SyntaxError: The requested module './leaf.mjs' does not provide an export named 'missingExport'"],
        ["esm", "./link-export.mjs", "rejected:Error:Failed to instantiate module: ./link-export.mjs — SyntaxError: The requested module './leaf.mjs' does not provide an export named 'missingExport'"],
        ["esm", "./link-missing.mjs", "rejected:Error:Failed to instantiate module: ./link-missing.mjs — Error: Cannot find module './missing-dependency.mjs' (tried <app>/esm/import-pin/missing-dependency.mjs)"],
        ["esm", "./throws.mjs", "rejected:TypeError:import-pin evaluation error"],
        ["esm", "./throws.mjs", "rejected:TypeError:import-pin evaluation error"],
        ["esm", "./tla.mjs", "ok:tla"],
        ["esm", "", "rejected:Error:Cannot find module '' (tried )"],

        ["esmEval", "./leaf.mjs", "ok:leaf"],

        ["cjs", "./leaf.mjs", "ok:leaf"],
        ["cjs", "../import-pin/leaf.mjs", "ok:leaf"],
        ["cjs", "./leaf", "ok:leaf"],
        ["cjs", "./dir", "ok:dir-index"],
        ["cjs", "ns-pin-mapped", "ok:leaf"],
        ["cjs", "ns-pin-relative-target", "ok:leaf"],
        ["cjs", "ns-pin-chain", "rejected:Error:Cannot find module 'ns-pin-mapped' (tried <app>/ns-pin-mapped)"],
        ["cjs", "ns-pin-unmapped", "rejected:Error:Cannot find module 'ns-pin-unmapped' (tried <app>/ns-pin-unmapped)"],
        ["cjs", "~/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["cjs", "/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["cjs", "file:///app/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["cjs", "./data.json", "ok:default.name=json"],
        ["cjs", "ns:module", "ok:createRequire=function"],
        ["cjs", function () { return blobUrl; }, "ok:blob"],
        ["cjs", function () { return blobUrl + "?x"; }, "rejected:Error:Blob not found: <blob>?x"],
        ["cjs", function () { return blobUrl + "#f"; }, "ok:blob"],
        ["cjs", "./missing.mjs", "rejected:Error:Cannot find module './missing.mjs' (tried <app>/esm/import-pin/missing.mjs)"],
        ["cjs", "./throws.mjs", "rejected:TypeError:import-pin evaluation error"],

        ["newFunction", "./leaf.mjs", "rejected:Error:Cannot find module './leaf.mjs' (tried <app>/tests/leaf.mjs)"],
        ["newFunction", "./esm/import-pin/leaf.mjs", "rejected:Error:Cannot find module './esm/import-pin/leaf.mjs' (tried <app>/tests/esm/import-pin/leaf.mjs)"],
        ["newFunction", "ns-pin-mapped", "ok:leaf"],
        ["newFunction", "ns-pin-relative-target", "rejected:Error:Cannot find module './leaf.mjs' (tried <app>/tests/leaf.mjs)"],
        ["newFunction", "ns-pin-unmapped", "rejected:Error:Cannot find module 'ns-pin-unmapped' (tried <app>/ns-pin-unmapped)"],
        ["newFunction", "~/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["newFunction", "/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["newFunction", "file:///app/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["newFunction", "ns:module", "ok:createRequire=function"],
        ["newFunction", function () { return blobUrl + "#f"; }, "ok:blob"],

        ["indirectEval", "./leaf.mjs", "rejected:Error:Cannot find module './leaf.mjs' (tried <app>/tests/leaf.mjs)"],
        ["indirectEval", "./esm/import-pin/leaf.mjs", "rejected:Error:Cannot find module './esm/import-pin/leaf.mjs' (tried <app>/tests/esm/import-pin/leaf.mjs)"],
        ["indirectEval", "~/esm/import-pin/leaf.mjs", "ok:leaf"],
    ];

    var httpRows = [
        ["esm", function () { return origin + "/esm/query.mjs?k=pin"; }, "ok:query=k=pin"],
        ["cjs", function () { return origin + "/esm/query.mjs?k=pin"; }, "ok:query=k=pin"],
        ["newFunction", function () { return origin + "/esm/query.mjs?k=pin"; }, "ok:query=k=pin"],
        ["http", "./relative.mjs?k=1", "ok:query=k=1"],
        ["http", "ns-pin-mapped", "ok:leaf"],
        ["http", "ns-pin-unmapped", "rejected:Error:Cannot resolve module specifier \"ns-pin-unmapped\" imported from <origin>/esm/resolve/import-pin/importer.mjs: it is not in the import map (bare specifiers from an HTTP module must be mapped)."],
        ["http", "~/esm/import-pin/leaf.mjs", "rejected:Error:Cannot resolve module specifier \"~/esm/import-pin/leaf.mjs\" imported from <origin>/esm/resolve/import-pin/importer.mjs: app-relative \"~/\" paths are not available to modules loaded over HTTP (use a file:// URL, an import-map entry, or createRequire)."],
        ["http", "file:///app/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["http", "file:///app/esm/import-pin/dir", "ok:dir-index"],
        ["http", "file:///app/esm/import-pin/data.json", "ok:default.name=json"],
        ["http", "file:///app/esm/import-pin/missing.mjs", "rejected:Error:Cannot find module 'file:///app/esm/import-pin/missing.mjs' (tried <app>/esm/import-pin/missing.mjs)"],
        ["http", "file:///app/esm/import-pin/throws.mjs", "rejected:TypeError:import-pin evaluation error"],
        ["http", "ns:module", "ok:createRequire=function"],
        ["http", function () { return blobUrl; }, "ok:blob"],
        ["http", function () { return blobUrl + "?x"; }, "rejected:Error:Blob not found: <blob>?x"],
        ["http", function () { return blobUrl + "#f"; }, "ok:blob"],
    ];

    var rowCount = 0;
    function addRow(row) {
        var label = typeof row[1] === "function"
                        ? String(row[1]).replace(/^function \(\) \{ return |; \}$/g, "")
                        : JSON.stringify(row[1]);
        rowCount++;
        it("#" + rowCount + " from " + row[0] + ": " + label, function (done) {
            var spec = typeof row[1] === "function" ? row[1]() : row[1];
            outcome(importers[row[0]](spec)).then(function (actual) {
                expect(actual).toBe(row[2]);
                done();
            });
        });
    }

    rows.forEach(addRow);
    httpRows.forEach(addRow);

    it("from esm: the same namespace for a repeated import", function (done) {
        Promise.all([importers.esm("./leaf.mjs"), importers.esm("./leaf.mjs")]).then(function (r) {
            expect(r[0] === r[1]).toBe(true);
            done();
        }, function (e) {
            expect("rejected:" + describeError(e)).toBe("resolved");
            done();
        });
    });

    it("from esm and cjs: the same namespace for one file", function (done) {
        Promise.all([importers.esm("./leaf.mjs"), importers.cjs("./leaf.mjs"),
                     importers.esm("~/esm/import-pin/leaf.mjs")]).then(function (r) {
            expect([r[0] === r[1], r[0] === r[2]]).toEqual([true, true]);
            done();
        }, function (e) {
            expect("rejected:" + describeError(e)).toBe("resolved");
            done();
        });
    });

    it("from esm: concurrent first imports share one evaluation and namespace", function (done) {
        Promise.all([importers.esm("./concurrent.mjs"), importers.esm("./concurrent.mjs"),
                     importers.cjs("./concurrent.mjs")]).then(function (r) {
            expect([r[0] === r[1], r[0] === r[2], globalThis.__importPinConcurrentEvaluations])
                .toEqual([true, true, 1]);
            done();
        }, function (e) {
            expect("rejected:" + describeError(e)).toBe("resolved");
            done();
        });
    });

    it("from esm: the same namespace for a blob URL with and without a fragment", function (done) {
        Promise.all([importers.esm(blobUrl), importers.esm(blobUrl + "#g"),
                     importers.cjs(blobUrl + "#h")]).then(function (r) {
            expect([r[0] === r[1], r[0] === r[2]]).toEqual([true, true]);
            done();
        }, function (e) {
            expect("rejected:" + describeError(e)).toBe("resolved");
            done();
        });
    });

    it("from esm: JSON with a type attribute", function (done) {
        import(dir + "importer.mjs").then(function (m) {
            return outcome(m.load("./data.json", { with: { type: "json" } }));
        }).then(function (actual) {
            expect(actual).toBe("ok:default.name=json");
            done();
        });
    });
});

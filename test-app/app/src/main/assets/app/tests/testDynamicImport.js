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
    var blobImporterUrl = null;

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
        blob: function (spec) {
            return import(blobImporterUrl).then(function (m) { return m.load(spec); });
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
                    "ns-pin-builtin": "node:url",
                    "404": "~/esm/import-pin/leaf.mjs",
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
        blobImporterUrl = URL.createObjectURL(
            new Blob(["export function load(spec) { return import(spec); }\n"],
                     { type: "text/javascript" }), { ext: ".mjs" });
        if (typeof previousBlob === "undefined") {
            delete globalThis.Blob;
        } else {
            globalThis.Blob = previousBlob;
        }
    });

    afterAll(function () {
        URL.revokeObjectURL(blobUrl);
        URL.revokeObjectURL(blobImporterUrl);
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
        ["esm", "ns-pin-builtin", "ok:keys=URL,URLSearchParams,default"],
        ["esm", "404", "ok:leaf"],
        ["esm", "./leaf.mjs\u0000x", "rejected:Error:Cannot resolve module specifier \"./leaf.mjs\\u0000x\": a module specifier must not contain U+0000"],
        ["esm", "~/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "/app/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", function () { return appRoot + "/esm/import-pin/leaf.mjs"; }, "ok:leaf"],
        ["esm", "file:///app/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", function () { return "file://" + appRoot + "/esm/import-pin/leaf.mjs"; }, "ok:leaf"],
        ["esm", "file://localhost/app/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "file:///app/esm/import-pin/le%61f.mjs", "ok:leaf"],
        ["esm", "app:///esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "app://localhost/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "app:esm/import-pin/leaf.mjs", "rejected:Error:Cannot find module 'app:esm/import-pin/leaf.mjs' (tried app:esm/import-pin/leaf.mjs)"],
        ["esm", "FILE:///app/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "file:/app/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "file:///app/esm/import-pin/leaf.mjs%00", "rejected:Error:Cannot find module 'file:///app/esm/import-pin/leaf.mjs%00' (tried file:///app/esm/import-pin/leaf.mjs%00)"],
        ["esm", "~/../../esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "/../../esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "esm/../../../esm/import-pin/leaf.mjs", "ok:leaf"],
        ["esm", "../../../../../../../../../../esm/import-pin/leaf.mjs", "rejected:Error:Cannot find module '../../../../../../../../../../esm/import-pin/leaf.mjs' (tried /esm/import-pin/leaf.mjs)"],
        ["esm", "file://host/app/esm/import-pin/leaf.mjs", "rejected:Error:Cannot find module 'file://host/app/esm/import-pin/leaf.mjs' (tried file://host/app/esm/import-pin/leaf.mjs)"],
        ["esm", "file:///app/esm/import-pin%2Fleaf.mjs", "rejected:Error:Cannot find module 'file:///app/esm/import-pin%2Fleaf.mjs' (tried file:///app/esm/import-pin%2Fleaf.mjs)"],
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
        ["esm", "?v=1", "rejected:Error:Cannot find module '?v=1' (tried )"],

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
        ["cjs", "./leaf.mjs\u0000x", "rejected:Error:Cannot resolve module specifier \"./leaf.mjs\\u0000x\": a module specifier must not contain U+0000"],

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

        ["blob", "./leaf.mjs", "rejected:Error:Cannot find module './leaf.mjs' (tried )"],
        ["blob", "~/esm/import-pin/leaf.mjs", "ok:leaf"],
        ["blob", "./leaf.mjs\u0000x", "rejected:Error:Cannot resolve module specifier \"./leaf.mjs\\u0000x\": a module specifier must not contain U+0000"],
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
        ["http", "app:///esm/import-pin/leaf.mjs", "ok:leaf"],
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

// A file module's query is part of its identity, as in browsers and Node; its
// fragment is not, as for an http(s) module here.
describe("file module instances per query", function () {
    var nsModule = require("ns:module");
    var dir = "~/esm/query-identity/";
    var appRoot = __dirname.slice(0, __dirname.length - "/tests".length);
    var urlBase = "file://" + appRoot + "/esm/query-identity/";

    function evaluations(url) {
        var counts = globalThis.__queryIdentityEvaluations || {};
        return counts[url] || 0;
    }

    function load(spec) {
        return import(dir + "importer.mjs").then(function (m) { return m.load(spec); });
    }

    function fail(done) {
        return function (e) {
            expect("rejected: " + String((e && e.message) || e)).toBe("resolved");
            done();
        };
    }

    afterEach(function () {
        nsModule.configureLoader({ importMap: { imports: {} } });
    });

    it("gives a static import and an import() with one query one instance", function (done) {
        Promise.all([import(dir + "static-v1.mjs"), load("./counted.mjs?v=1")]).then(function (r) {
            expect(r[0].dep).toBe(r[1]);
            expect(r[1].url).toBe(urlBase + "counted.mjs?v=1");
            expect(evaluations(urlBase + "counted.mjs?v=1")).toBe(1);
            done();
        }, fail(done));
    });

    it("gives two queries, an empty query and none four instances, each evaluated once",
       function (done) {
        Promise.all([load("./counted.mjs?v=1"), load("./counted.mjs?v=2"), load("./counted.mjs?"),
                     load("./counted.mjs")]).then(function (r) {
            expect(r.map(function (ns) { return ns.url; })).toEqual([
                urlBase + "counted.mjs?v=1",
                urlBase + "counted.mjs?v=2",
                urlBase + "counted.mjs?",
                urlBase + "counted.mjs",
            ]);
            expect([r[0] === r[1], r[0] === r[3], r[1] === r[3], r[2] === r[3]])
                .toEqual([false, false, false, false]);
            expect(r.map(function (ns) { return evaluations(ns.url); })).toEqual([1, 1, 1, 1]);
            done();
        }, fail(done));
    });

    it("keeps the query of an import-map target in the module's identity", function (done) {
        nsModule.configureLoader({
            importMap: { imports: { "ns-query-identity-mapped": dir + "counted.mjs?v=map" } },
        });
        Promise.all([import(dir + "static-mapped.mjs"), load("ns-query-identity-mapped"),
                     load("./counted.mjs?v=map")]).then(function (r) {
            expect([r[0].dep === r[1], r[1] === r[2]]).toEqual([true, true]);
            expect(r[1].url).toBe(urlBase + "counted.mjs?v=map");
            expect(evaluations(urlBase + "counted.mjs?v=map")).toBe(1);
            done();
        }, fail(done));
    });

    it("does not split instances by fragment", function (done) {
        Promise.all([load("./counted.mjs#a"), load("./counted.mjs#b"), load("./counted.mjs"),
                     load("./counted.mjs?v=1#c"), load("./counted.mjs?v=1")]).then(function (r) {
            expect([r[0] === r[2], r[1] === r[2], r[3] === r[4]]).toEqual([true, true, true]);
            expect([r[0].url, r[3].url]).toEqual([urlBase + "counted.mjs", urlBase + "counted.mjs?v=1"]);
            done();
        }, fail(done));
    });

    it("gives require() of the file the instance without a query", function (done) {
        Promise.all([load("./counted.mjs"), load("./counted.mjs?v=1")]).then(function (r) {
            var required = require("../esm/query-identity/counted.mjs");
            expect([required === r[0], required === r[1]]).toEqual([true, false]);
            done();
        }, fail(done));
    });

    it("invalidates the instance a file:// URL's query names and no other", function (done) {
        var invalidated = urlBase + "counted.mjs?v=inv";
        Promise.all([load("./counted.mjs?v=inv"), load("./counted.mjs")]).then(function (first) {
            nsModule.invalidateModules([invalidated]);
            return Promise.all([load("./counted.mjs?v=inv"), load("./counted.mjs")]).then(function (second) {
                expect([first[0] === second[0], first[1] === second[1]]).toEqual([false, true]);
                expect(evaluations(invalidated)).toBe(2);
                done();
            });
        }).catch(fail(done));
    });

    it("invalidates through the file:///app/ and file:///android_asset/app/ spellings", function (done) {
        var specs = ["./counted.mjs?v=virtual-app", "./counted.mjs?v=virtual-asset"];
        var virtualUrls = ["file:///app/esm/query-identity/counted.mjs?v=virtual-app",
                           "file:///android_asset/app/esm/query-identity/counted.mjs?v=virtual-asset"];
        Promise.all(specs.map(load)).then(function (first) {
            nsModule.invalidateModules(virtualUrls);
            return Promise.all(specs.map(load)).then(function (second) {
                expect([first[0] === second[0], first[1] === second[1]]).toEqual([false, false]);
                expect([evaluations(urlBase + "counted.mjs?v=virtual-app"),
                        evaluations(urlBase + "counted.mjs?v=virtual-asset")]).toEqual([2, 2]);
                done();
            });
        }).catch(fail(done));
    });

    describe("inside a module imported with a query containing '/', '..' and '://'", function () {
        var query = "?a=/../../y&u=http://h/z";
        var probe;

        function scopeOnFixtureDir() {
            var scopes = {};
            scopes[appRoot + "/esm/query-identity/"] = {
                "ns-query-identity-scoped": dir + "scoped-target.mjs",
            };
            nsModule.configureLoader({ importMap: { imports: {}, scopes: scopes } });
        }

        beforeAll(function (done) {
            scopeOnFixtureDir();
            load("./probe.mjs" + query).then(function (ns) {
                probe = ns;
                done();
            }, function (e) {
                probe = { error: String((e && e.message) || e) };
                done();
            });
        });

        it("loads", function () {
            expect(probe.error).toBeUndefined();
        });

        it("reports the query in import.meta.url and not in import.meta.dirname", function () {
            expect(probe.url).toBe(urlBase + "probe.mjs" + query);
            expect(probe.search).toBe(query);
            expect(probe.dirname).toBe(appRoot + "/esm/query-identity");
        });

        it("resolves relative imports against the module's directory", function (done) {
            expect(probe.staticSibling).toBe("sibling");
            expect(probe.required).toBe("sibling-cjs");
            probe.dynamicSibling().then(function (name) {
                expect(name).toBe("sibling");
                done();
            }, fail(done));
        });

        it("matches an import-map scope on the module's directory", function (done) {
            scopeOnFixtureDir();
            probe.scopedImport().then(function (name) {
                expect(name).toBe("scoped-target");
                done();
            }, fail(done));
        });

        it("starts a relative worker from the module's directory", function (done) {
            var worker = probe.startWorker();
            var timer = setTimeout(function () {
                worker.terminate();
                expect("no message").toBe("query-worker-ready");
                done();
            }, 10000);
            worker.onerror = function (e) {
                clearTimeout(timer);
                worker.terminate();
                expect("error: " + String((e && e.message) || e)).toBe("query-worker-ready");
                done();
            };
            worker.onmessage = function (msg) {
                clearTimeout(timer);
                worker.terminate();
                expect(msg.data).toBe("query-worker-ready");
                done();
            };
        }, 15000);

        it("is not listed by getLoadedModuleUrls, like any file module", function () {
            var listed = nsModule.getLoadedModuleUrls().filter(function (u) {
                return u.indexOf("query-identity") >= 0;
            });
            expect(listed).toEqual([]);
        });
    });
});


// A script's URL spells its path verbatim, so a '#' in a directory name is part
// of the path there, not a fragment. A specifier is a URL, so the fixtures are
// reached through require(), which takes a path. Written at run time: the
// fixture lives in the app's files directory only for the duration of the
// specs.
describe("a script in a directory whose name contains '#'", function () {
    var appRoot = __dirname.slice(0, __dirname.length - "/tests".length);
    var fixtureDir = appRoot + "/esm/hash#dir";

    function writeFile(path, body) {
        var writer = new java.io.OutputStreamWriter(new java.io.FileOutputStream(path), "UTF-8");
        try {
            writer.write(body);
        } finally {
            writer.close();
        }
    }

    beforeAll(function () {
        new java.io.File(fixtureDir).mkdirs();
        writeFile(fixtureDir + "/spawner.js",
                  "exports.start = function () { return new Worker(\"./w.js\"); };\n");
        writeFile(fixtureDir + "/w.js", "postMessage(\"hash-dir-worker\");\n");
        writeFile(fixtureDir + "/loader.js",
                  "exports.loadSibling = function () {\n" +
                  "    return import(\"./sibling.mjs\").then(function (m) { return m.name; });\n" +
                  "};\n" +
                  "exports.loadModule = function () { return import(\"./module.mjs\"); };\n");
        writeFile(fixtureDir + "/module.mjs",
                  "import { createRequire } from \"ns:module\";\n" +
                  "export function loadSibling() {\n" +
                  "    return import(\"./sibling.mjs\").then((m) => m.name);\n" +
                  "}\n" +
                  "export function requireSibling() {\n" +
                  "    return createRequire(import.meta.url)(\"./sibling-cjs.js\").name;\n" +
                  "}\n");
        writeFile(fixtureDir + "/sibling.mjs", "export const name = \"hash-dir-sibling\";\n");
        writeFile(fixtureDir + "/sibling-cjs.js", "exports.name = \"hash-dir-sibling-cjs\";\n");
    });

    function loader() {
        return require(fixtureDir + "/loader.js");
    }

    function fail(done) {
        return function (e) {
            expect("rejected: " + String((e && e.message) || e)).toBe("resolved");
            done();
        };
    }

    it("resolves a relative import() from a script there", function (done) {
        loader().loadSibling().then(function (name) {
            expect(name).toBe("hash-dir-sibling");
            done();
        }, fail(done));
    });

    it("resolves a relative import() from a module there", function (done) {
        loader().loadModule().then(function (m) {
            return m.loadSibling();
        }).then(function (name) {
            expect(name).toBe("hash-dir-sibling");
            done();
        }, fail(done));
    });

    it("creates a require from a module's import.meta.url there", function (done) {
        loader().loadModule().then(function (m) {
            expect(m.requireSibling()).toBe("hash-dir-sibling-cjs");
            done();
        }, fail(done));
    });

    afterAll(function () {
        var dirFile = new java.io.File(fixtureDir);
        var names = dirFile.list();
        if (names !== null) {
            for (var i = 0; i < names.length; i++) {
                new java.io.File(dirFile, names[i]).delete();
            }
        }
        dirFile.delete();
    });

    it("starts a relative worker from that directory", function (done) {
        var worker;
        var timer = setTimeout(function () {
            if (worker) {
                worker.terminate();
            }
            expect("no message").toBe("hash-dir-worker");
            done();
        }, 10000);
        function finish(actual) {
            clearTimeout(timer);
            if (worker) {
                worker.terminate();
            }
            expect(actual).toBe("hash-dir-worker");
            done();
        }
        try {
            worker = require(fixtureDir + "/spawner.js").start();
        } catch (e) {
            finish("threw: " + String((e && e.message) || e));
            return;
        }
        worker.onerror = function (e) {
            finish("error: " + String((e && e.message) || e));
        };
        worker.onmessage = function (msg) {
            finish(msg.data);
        };
    }, 15000);
});

// import() of files that are not .mjs. A .js file is an ES module when it has
// module syntax and CommonJS otherwise; any other extension is CommonJS. A
// CommonJS file imports as a module exporting `default` and 'module.exports',
// both its module.exports from the cache require() uses. The fixtures are
// written at run time under a name unique to this run: modules evaluate once
// per process, and code caches outlive it.
describe("import() of CommonJS and .js files", function () {
    var runId = String(Date.now());
    var fixtureDir = __dirname + "/esm/cjs-import-" + runId;
    var fixtureSpec = "./esm/cjs-import-" + runId;
    var isDebugBuild = typeof require("ns:module").canonicalizeHttpUrlKey === "function";
    var codeCaches = require("./codeCacheFiles");
    var metaBody = "export const keys = Object.keys(import.meta);\nexport const meta = import.meta;\n";
    var fixtures = {
        "esm-syntax.js": "export const kind = \"esm\";\nexport default 7;\n",
        "esm-tla.js": "globalThis.__nsImportCjsTla = await Promise.resolve(\"tla\");\n",
        "broken.js": "const = ;\n",
        "plain.js": "module.exports = { kind: \"cjs\" };\n",
        "imported-first.js": "module.exports = { kind: \"imported-first\" };\n",
        "required-first.js": "module.exports = { kind: \"required-first\" };\n",
        "exports-only.js": "exports.a = 1;\n",
        "lib.cjs": "exports.kind = \"cjs-ext\";\n" +
                   "exports.types = [typeof require, typeof module, typeof exports];\n",
        "esm-syntax.cjs": "export const kind = \"esm\";\n",
        "throws.js": "var error = new TypeError(\"cjs-throws\");\n" +
                     "globalThis.__nsImportCjsThrown = error;\nthrow error;\n",
        "throws-primitive.js": "throw 42;\n",
        // `late` is in its temporal dead zone until the body finishes, so a
        // namespace handed out before then throws on reading it.
        "self.mjs": "const order = globalThis.__nsSelfImportOrder = [];\n" +
                    "export const self = import(\"./self.mjs\").then(function (ns) {\n" +
                    "    order.push(\"settled:\" + ns.late);\n    return ns;\n});\n" +
                    "await new Promise(function (resolve) { setTimeout(resolve, 20); });\n" +
                    "order.push(\"evaluated\");\nexport const late = \"late\";\n",
        "cycle-a.mjs": "import { fromB } from \"./cycle-b.mjs\";\n" +
                       "export const sawB = fromB;\nglobalThis.__nsCycleOrder.push(\"a-evaluated\");\n" +
                       "export const late = \"late\";\n",
        "cycle-b.mjs": "const order = globalThis.__nsCycleOrder = [];\nexport const fromB = \"b\";\n" +
                       "export const aPromise = import(\"./cycle-a.mjs\").then(function (ns) {\n" +
                       "    order.push(\"settled:\" + ns.late);\n    return ns;\n});\n" +
                       "order.push(\"b-evaluated\");\n",
        "meta.mjs": metaBody,
        "meta-js.js": metaBody
    };

    function writeFile(path, body) {
        var writer = new java.io.OutputStreamWriter(new java.io.FileOutputStream(path), "UTF-8");
        try {
            writer.write(body);
        } finally {
            writer.close();
        }
    }

    function deleteTree(file) {
        var children = file.listFiles();
        for (var i = 0; children && i < children.length; i++) {
            deleteTree(children[i]);
        }
        file.delete();
    }

    function load(name) {
        return import(fixtureSpec + "/" + name);
    }

    function failWith(done) {
        return function (error) {
            fail("unexpected rejection: " + String((error && error.stack) || error));
            done();
        };
    }

    function expectRejection(promise, done, check) {
        promise.then(function () {
            fail("resolved");
            done();
        }, function (error) {
            check(error);
            done();
        });
    }

    beforeAll(function () {
        new java.io.File(fixtureDir).mkdirs();
        Object.keys(fixtures).forEach(function (name) {
            writeFile(fixtureDir + "/" + name, fixtures[name]);
        });
    });

    afterAll(function () {
        deleteTree(new java.io.File(fixtureDir));
    });

    it("loads a .js file with ES module syntax as an ES module", function (done) {
        load("esm-syntax.js").then(function (ns) {
            expect(ns.kind).toBe("esm");
            expect(ns.default).toBe(7);
            expect("module.exports" in ns).toBe(false);
            done();
        }).catch(failWith(done));
    });

    it("loads a .js file with only top-level await as an ES module", function (done) {
        load("esm-tla.js").then(function (ns) {
            expect(Object.keys(ns)).toEqual([]);
            expect(globalThis.__nsImportCjsTla).toBe("tla");
            done();
        }).catch(failWith(done));
    });

    it("rejects a .js file that parses neither way with a SyntaxError", function (done) {
        expectRejection(load("broken.js"), done, function (error) {
            expect(error instanceof SyntaxError).toBe(true);
        });
    });

    it("loads a CommonJS .js file as default and 'module.exports'", function (done) {
        load("plain.js").then(function (ns) {
            expect(Object.keys(ns)).toEqual(["default", "module.exports"]);
            expect(ns.default.kind).toBe("cjs");
            expect(ns["module.exports"]).toBe(ns.default);
            done();
        }).catch(failWith(done));
    });

    it("shares require()'s cache when import() comes first", function (done) {
        load("imported-first.js").then(function (ns) {
            expect(require(fixtureDir + "/imported-first.js")).toBe(ns.default);
            done();
        }).catch(failWith(done));
    });

    it("shares require()'s cache when require() comes first", function (done) {
        var exports = require(fixtureDir + "/required-first.js");
        load("required-first.js").then(function (ns) {
            expect(ns.default).toBe(exports);
            expect(ns["module.exports"]).toBe(exports);
            done();
        }).catch(failWith(done));
    });

    it("exports a CommonJS module's exports object", function (done) {
        load("exports-only.js").then(function (ns) {
            expect(ns.default.a).toBe(1);
            done();
        }).catch(failWith(done));
    });

    it("loads a .cjs file as CommonJS", function (done) {
        load("lib.cjs").then(function (ns) {
            expect(ns.default.kind).toBe("cjs-ext");
            expect(ns.default.types).toEqual(["function", "object", "object"]);
            expect(ns["module.exports"]).toBe(ns.default);
            done();
        }).catch(failWith(done));
    });

    it("rejects ES module syntax in a .cjs file with a SyntaxError", function (done) {
        expectRejection(load("esm-syntax.cjs"), done, function (error) {
            expect(error instanceof SyntaxError).toBe(true);
        });
    });

    it("rejects with the value a CommonJS module throws", function (done) {
        expectRejection(load("throws.js"), done, function (error) {
            expect(error).toBe(globalThis.__nsImportCjsThrown);
            expect(error instanceof TypeError).toBe(true);
            expect(error.message).toBe("cjs-throws");
        });
    });

    it("rejects with the primitive a CommonJS module throws", function (done) {
        expectRejection(load("throws-primitive.js"), done, function (error) {
            expect(error).toBe(42);
        });
    });

    it("settles a module's import() of itself after it evaluates", function (done) {
        load("self.mjs").then(function (ns) {
            return ns.self.then(function (self) {
                expect(self).toBe(ns);
                expect(globalThis.__nsSelfImportOrder).toEqual(["evaluated", "settled:late"]);
                done();
            });
        }).catch(failWith(done));
    });

    it("settles import() of a module still evaluating its dependencies after it evaluates", function (done) {
        load("cycle-a.mjs").then(function (a) {
            return load("cycle-b.mjs").then(function (b) {
                return b.aPromise;
            }).then(function (fromB) {
                expect(fromB).toBe(a);
                expect(a.sawB).toBe("b");
                expect(globalThis.__nsCycleOrder).toEqual(["b-evaluated", "a-evaluated", "settled:late"]);
                done();
            });
        }).catch(failWith(done));
    });

    it("gives an ES module import.meta url and dirname, and no filename", function (done) {
        Promise.all([load("meta.mjs"), load("meta-js.js")]).then(function (results) {
            [["meta.mjs", results[0]], ["meta-js.js", results[1]]].forEach(function (entry) {
                var ns = entry[1];
                expect(ns.keys).toEqual(["url", "dirname"]);
                expect(ns.meta.dirname).toBe(fixtureDir);
                expect(ns.meta.url).toBe("file://" + fixtureDir + "/" + entry[0]);
                expect("filename" in ns.meta).toBe(false);
            });
            done();
        }).catch(failWith(done));
    });

    function moduleCache(path) {
        var file = codeCaches.fileFor(path, "module");
        var deadline = Date.now() + 5000;
        return new Promise(function (resolve, reject) {
            (function poll() {
                var header = codeCaches.readHeader(file);
                if (header !== null) {
                    resolve(header);
                } else if (Date.now() > deadline) {
                    reject(new Error("no module code cache for " + path));
                } else {
                    setTimeout(poll, 100);
                }
            })();
        });
    }

    it("records each .js file's detected format in its code cache", function (done) {
        if (isDebugBuild) {
            pending("debuggable builds write no code caches");
            done();
            return;
        }
        Promise.all([load("plain.js"), load("esm-syntax.js")]).then(function () {
            return Promise.all([moduleCache(fixtureDir + "/plain.js"),
                                moduleCache(fixtureDir + "/esm-syntax.js")]);
        }).then(function (headers) {
            expect(headers[0].version).toBe(3);
            expect(headers[0].format).toBe(1);
            expect(headers[0].payloadLength).toBe(0);
            expect(headers[1].version).toBe(3);
            expect(headers[1].format).toBe(2);
            expect(headers[1].payloadLength).toBeGreaterThan(0);
            done();
        }).catch(failWith(done));
    });
});

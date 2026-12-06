// The loopback fixture server byte-mirrors the routes of the iOS TestRunner's
// ModuleTestServer, so these specs pin the same loader contract on both
// platforms.
var appRoot = __dirname.replace(/\/tests$/, "");
var origin = "http://127.0.0.1:" + com.tns.tests.ModuleTestServer.ensureStarted();
// The stats route is imported as a JSON module, so each query needs its own
// URL or the registry answers with the first count.
var requestStatsQueries = 0;

describe("HTTP ESM Loader", function () {

    function formatError(e) {
        try {
            if (!e) return "(no error)";
            if (e instanceof Error) return e.message;
            if (typeof e === "string") return e;
            if (e && typeof e.message === "string") return e.message;
            return JSON.stringify(e);
        } catch (_) {
            return String(e);
        }
    }

    function reportRejection(error, done) {
        done.fail("rejected: " + formatError(error));
    }

    function withTimeout(promise, ms, label) {
        return new Promise(function (resolve, reject) {
            var timer = setTimeout(function () {
                reject(new Error("Timeout after " + ms + "ms" + (label ? ": " + label : "")));
            }, ms);

            promise.then(function (value) {
                clearTimeout(timer);
                resolve(value);
            }).catch(function (err) {
                clearTimeout(timer);
                reject(err);
            });
        });
    }

    // Loopback fetches can outrun jasmine 2.0.1's 5s default on a cold
    // emulator. 2.0.1 has no beforeAll, so the pair is installed per describe.
    function useHttpTimeout() {
        var originalTimeout;
        beforeEach(function () {
            originalTimeout = jasmine.DEFAULT_TIMEOUT_INTERVAL;
            jasmine.DEFAULT_TIMEOUT_INTERVAL = 15000;
        });
        afterEach(function () {
            jasmine.DEFAULT_TIMEOUT_INTERVAL = originalTimeout;
        });
    }

    function onBackgroundThread(body) {
        new java.lang.Thread(new java.lang.Runnable({
            run: body
        })).start();
    }

    describe("URL Resolution", function () {
        it("should handle relative imports", function (done) {
            import("~/esm/relative/entry.mjs").then(function (module) {
                expect(module.viaDefault).toBe("relative-import-success");
                expect(module.viaNamed).toBe("relative-import-success");
                expect(module.readDependencyPayload()).toBe(true);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        // A query or fragment on a specifier that names a file is URL syntax
        // the filesystem never sees. The same statement in a served module
        // keeps it — see "query-bearing specifiers from a served referrer".
        it("drops the query when a local import names a file", function (done) {
            import("~/esm/relative/query-entry.mjs?v=entry").then(function (module) {
                expect(module.viaDefault).toBe("relative-import-success");
                expect(module.viaNamed).toBe("relative-import-success");
                return module.loadWithQuery();
            }).then(function (dependency) {
                expect(dependency.relativeValue).toBe("relative-import-success");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("should surface helpful errors for unresolved bare specifiers", function (done) {
            import("bare-spec-example").then(function (mod) {
                // A placeholder module default-exports a Proxy whose get trap
                // throws; touching a property is what surfaces the diagnostic.
                var threw = false;
                try {
                    void (mod && mod.default && mod.default.__touch__);
                } catch (useErr) {
                    threw = true;
                    expect(formatError(useErr)).toContain("bare-spec-example");
                }
                expect(threw).toBe(true);
                done();
            }).catch(function (error) {
                expect(formatError(error)).toContain("bare-spec-example");
                done();
            });
        });
    });

    // A served module's relative and root-absolute imports resolve against its
    // URL, and a query on them is part of the resulting module's identity:
    // `/esm/query.mjs?v=a` and `/esm/query.mjs` are two modules to the server,
    // exactly as `/ns/asm?path=...` and `/ns/asm` are to a dev server. Every
    // specifier shape must reach the server with its query intact.
    describe("query-bearing specifiers from a served referrer", function () {
        useHttpTimeout();

        var nsModule = require("ns:module");
        var formsUrl = origin + "/esm/query-forms.mjs";

        afterEach(function () {
            nsModule.configureLoader({ importMap: { imports: {} } });
        });

        it("keeps the query on static root-absolute and relative imports", function (done) {
            withTimeout(import(formsUrl), 10000, "import " + formsUrl)
                .then(function (mod) {
                    expect(mod.path).toBe("/esm/query.mjs");
                    expect(mod.query).toContain("v=root-abs");
                    expect(mod.relativeQuery).toContain("v=relative");
                    // `export *` and `export { default }` name one URL, so
                    // they share one evaluated instance.
                    expect(mod.default.query).toContain("v=root-abs");
                    expect(mod.default.evaluatedAt).toBe(mod.evaluatedAt);
                    done();
                })
                .catch(function (error) {
                    reportRejection(error, done);
                });
        });

        it("keeps the query on dynamic root-absolute and relative imports", function (done) {
            var forms;
            withTimeout(import(formsUrl), 10000, "import " + formsUrl)
                .then(function (mod) {
                    forms = mod;
                    return withTimeout(forms.loadRootAbs(), 10000, "dynamic root-absolute import");
                })
                .then(function (rootAbs) {
                    expect(rootAbs.path).toBe("/esm/query.mjs");
                    expect(rootAbs.query).toContain("v=dyn-root");
                    return withTimeout(forms.loadRelative(), 10000, "dynamic relative import");
                })
                .then(function (relative) {
                    expect(relative.path).toBe("/esm/query.mjs");
                    expect(relative.query).toContain("v=dyn-rel");
                    done();
                })
                .catch(function (error) {
                    reportRejection(error, done);
                });
        });

        it("keeps the query through an import-map prefix entry", function (done) {
            nsModule.configureLoader({
                importMap: { imports: { "ns-test-esm/": origin + "/esm/" } },
            });
            withTimeout(import("ns-test-esm/query.mjs?v=prefix"), 10000, "prefix-mapped import")
                .then(function (mod) {
                    expect(mod.path).toBe("/esm/query.mjs");
                    expect(mod.query).toContain("v=prefix");
                    done();
                })
                .catch(function (error) {
                    reportRejection(error, done);
                });
        });
    });

    // A module served over HTTP resolves specifiers the way a browser does,
    // against its own URL, and reaches the filesystem only explicitly. The
    // bundled fixtures named by refused specifiers exist, so an implicit
    // filesystem fallback would have loaded them.
    describe("specifier resolution from an HTTP importer", function () {
        useHttpTimeout();

        var nsModule = require("ns:module");

        afterEach(function () {
            nsModule.configureLoader({ importMap: { imports: {} } });
        });

        function importer(base, dir) {
            return import(base + "/esm/resolve/" + dir + "/importer.mjs");
        }

        function expectRefused(promise, done, check) {
            promise.then(function () {
                expect("resolved").toBe("rejected");
                done();
            }, function (error) {
                check(String((error && error.message) || error));
                done();
            });
        }

        function rejectionMessage(promise) {
            return promise.then(function () {
                return "resolved";
            }, function (error) {
                return String((error && error.message) || error);
            });
        }

        it("resolves ./, ../, root- and scheme-relative import() against the importer's URL",
           function (done) {
            var schemeRelative = origin.replace(/^https?:/, "") + "/esm/resolve/rel/scheme.mjs";
            importer(origin, "rel/dir").then(function (mod) {
                return Promise.all([
                    mod.load("./sibling.mjs"),
                    mod.load("../parent.mjs"),
                    mod.load("/esm/resolve/rel/rooted.mjs"),
                    mod.load(schemeRelative),
                ]);
            }).then(function (mods) {
                expect(mods.map(function (m) { return m.path; })).toEqual([
                    "/esm/resolve/rel/dir/sibling.mjs",
                    "/esm/resolve/rel/parent.mjs",
                    "/esm/resolve/rel/rooted.mjs",
                    "/esm/resolve/rel/scheme.mjs",
                ]);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("keeps an import()'s query as part of the module's identity", function (done) {
            importer(origin, "query").then(function (mod) {
                return Promise.all([mod.load("./target.mjs?k=1"), mod.load("./target.mjs?k=2")]);
            }).then(function (mods) {
                expect([mods[0].query, mods[1].query]).toEqual(["k=1", "k=2"]);
                expect(mods[0]).not.toBe(mods[1]);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("refuses a static bare import the import map does not cover", function (done) {
            var spec = "esm/http-importer/bare-static.mjs";
            expectRefused(
                import(origin + "/esm/resolve/static.mjs?spec=" + encodeURIComponent(spec)),
                done,
                function (message) {
                    expect(message).toContain("\"" + spec + "\"");
                    expect(message).toContain("not in the import map");
                    expect(globalThis.__nsHttpImporterDiskRead_bareStatic).toBeUndefined();
                });
        });

        it("refuses a dynamic bare import the import map does not cover", function (done) {
            var spec = "esm/http-importer/bare-dynamic.mjs";
            expectRefused(importer(origin, "bare").then(function (mod) {
                return mod.load(spec);
            }), done, function (message) {
                expect(message).toContain("\"" + spec + "\"");
                expect(message).toContain(origin + "/esm/resolve/bare/importer.mjs");
                expect(message).toContain("not in the import map");
                expect(globalThis.__nsHttpImporterDiskRead_bareDynamic).toBeUndefined();
            });
        });

        it("refuses an app-relative ~/ import", function (done) {
            var spec = "~/esm/http-importer/tilde.mjs";
            expectRefused(importer(origin, "tilde").then(function (mod) {
                return mod.load(spec);
            }), done, function (message) {
                expect(message).toContain("\"" + spec + "\"");
                expect(message).toContain("\"~/\" paths are not available");
                expect(globalThis.__nsHttpImporterDiskRead_tilde).toBeUndefined();
            });
        });

        // The fixture is written at run time: a colon in a checked-in file
        // name cannot be checked out on Windows.
        describe("with a module at the app root named like an other-scheme URL", function () {
            var spec = "x-ns-test:other-scheme.mjs";
            var fixture = new java.io.File(appRoot + "/" + spec);

            afterEach(function () {
                if (fixture.exists()) {
                    fixture["delete"]();
                }
            });

            it("refuses the import() instead of reading the app root", function (done) {
                var body = "globalThis.__nsHttpImporterDiskRead_otherScheme = true;\n" +
                           "export const name = \"other-scheme\";\n";
                var out = new java.io.FileOutputStream(fixture);
                out.write(new java.lang.String(body).getBytes("UTF-8"));
                out.close();
                expect(fixture.exists()).toBe(true);
                expectRefused(importer(origin, "other-scheme").then(function (mod) {
                    return mod.load(spec);
                }), done, function (message) {
                    expect(message).toContain(spec);
                    expect(globalThis.__nsHttpImporterDiskRead_otherScheme).toBeUndefined();
                });
            });
        });

        it("imports a builtin", function (done) {
            importer(origin, "builtin").then(function (mod) {
                return mod.load("ns:module");
            }).then(function (ns) {
                expect(ns.createRequire).toBe(nsModule.createRequire);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("imports a bundled module named by an explicit file:// URL", function (done) {
            importer(origin, "file-url").then(function (mod) {
                return mod.load("file:///app/esm/http-importer/file-url.mjs");
            }).then(function (ns) {
                expect(ns.name).toBe("file-url");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("imports a bare specifier through its import-map entry, whatever the target",
           function (done) {
            nsModule.configureLoader({
                importMap: {
                    imports: { "ns-http-importer-mapped": "~/esm/http-importer/mapped.mjs" },
                },
            });
            importer(origin, "mapped").then(function (mod) {
                return mod.load("ns-http-importer-mapped");
            }).then(function (ns) {
                expect(ns.name).toBe("mapped");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("resolves a relative import-map target against the importer's URL", function (done) {
            nsModule.configureLoader({
                importMap: { imports: { "ns-http-importer-relative": "./mapped-target.mjs?k=map" } },
            });
            Promise.all([
                importer(origin, "map-relative").then(function (mod) {
                    return mod.load("ns-http-importer-relative");
                }),
                import(origin + "/esm/resolve/static.mjs?spec=ns-http-importer-relative"),
            ]).then(function (namespaces) {
                expect([namespaces[0].path, namespaces[0].query])
                    .toEqual(["/esm/resolve/map-relative/mapped-target.mjs", "k=map"]);
                expect([namespaces[1].dep.path, namespaces[1].dep.query])
                    .toEqual(["/esm/resolve/mapped-target.mjs", "k=map"]);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("imports a blob:nativescript URL", function (done) {
            // The bare test realm has no Blob; createObjectURL needs an
            // instance carrying `type`, and the loader only calls `.text()`.
            var previousBlob = globalThis.Blob;
            globalThis.Blob = function Blob(parts, options) {
                this._text = (parts || []).join("");
                this.type = (options && options.type) || "";
            };
            globalThis.Blob.prototype.text = function () {
                return Promise.resolve(this._text);
            };
            var url = URL.createObjectURL(
                new Blob(["export const name = 'http-importer-blob';\n"],
                         { type: "text/javascript" }),
                { ext: ".mjs" });
            function cleanUp() {
                URL.revokeObjectURL(url);
                if (typeof previousBlob === "undefined") {
                    delete globalThis.Blob;
                } else {
                    globalThis.Blob = previousBlob;
                }
            }
            importer(origin, "blob").then(function (mod) {
                return mod.load(url);
            }).then(function (ns) {
                cleanUp();
                expect(ns.name).toBe("http-importer-blob");
                done();
            }).catch(function (error) {
                cleanUp();
                reportRejection(error, done);
            });
        });

        it("stays an HTTP importer when the import map maps its own URL to a file",
           function (done) {
            var importerUrl = origin + "/esm/resolve/self-mapped/importer.mjs";
            var mod;
            import(importerUrl).then(function (loaded) {
                mod = loaded;
                var imports = {};
                imports[importerUrl] = "~/esm/http-importer/self-mapped.mjs";
                nsModule.configureLoader({ importMap: { imports: imports } });
                return mod.load("./target.mjs?k=self");
            }).then(function (target) {
                expect([target.path, target.query])
                    .toEqual(["/esm/resolve/self-mapped/target.mjs", "k=self"]);
                return rejectionMessage(mod.load("esm/http-importer/self-mapped-bare.mjs"));
            }).then(function (bareMessage) {
                expect(bareMessage).toContain("not in the import map");
                return rejectionMessage(mod.load("~/esm/http-importer/self-mapped-tilde.mjs"));
            }).then(function (tildeMessage) {
                expect(tildeMessage).toContain("\"~/\" paths are not available");
                expect(globalThis.__nsHttpImporterDiskRead_selfMappedBare).toBeUndefined();
                expect(globalThis.__nsHttpImporterDiskRead_selfMappedTilde).toBeUndefined();
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("refuses a static import of a dot-prefixed bare specifier", function (done) {
            var spec = ".hidden/dep.mjs";
            expectRefused(
                import(origin + "/esm/resolve/static.mjs?spec=" + encodeURIComponent(spec)),
                done,
                function (message) {
                    expect(message).toContain("\"" + spec + "\"");
                    expect(message).toContain("not in the import map");
                });
        });

        it("refuses a dynamic import of '.x', '.' and '..' as bare specifiers", function (done) {
            importer(origin, "dot-bare/dir").then(function (mod) {
                return Promise.all([".hidden/dynamic.mjs", ".", ".."].map(function (spec) {
                    return rejectionMessage(mod.load(spec));
                }));
            }).then(function (messages) {
                messages.forEach(function (message) {
                    expect(message).toContain("not in the import map");
                });
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        // `new URL()` and the loader share the WHATWG URL parser, so every
        // spelling of one URL names one module.
        it("imports one module for every spelling of its URL from import()", function (done) {
            var importerUrl = origin + "/esm/resolve/identity/importer.mjs";
            import(importerUrl).then(function (mod) {
                return Promise.all([
                    mod.load("./x.mjs?v=1"),
                    mod.load("./sub/../x.mjs?v=1"),
                    mod.load("/esm/resolve/identity/./x.mjs?v=1"),
                    import(origin + "/esm/resolve/identity/x.mjs?v=1"),
                    import(new URL("./x.mjs?v=1", importerUrl).href),
                ]);
            }).then(function (namespaces) {
                expect(namespaces[0].query).toBe("v=1");
                namespaces.forEach(function (ns) {
                    expect(ns).toBe(namespaces[0]);
                });
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        // A served module has no directory on the device.
        it("gives a served module no import.meta.dirname", function (done) {
            var url = origin + "/esm/resolve/meta/x.mjs";
            import(url).then(function (ns) {
                expect(ns.url).toBe(url);
                expect(ns.hasDirname).toBe(false);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("imports one module for every spelling of its URL from a static import", function (done) {
            function staticImporter(spec) {
                return import(origin + "/esm/resolve/static.mjs?spec=" + encodeURIComponent(spec));
            }
            Promise.all([
                staticImporter("./identity-static/x.mjs?v=1"),
                staticImporter("/esm/resolve/identity-static/./x.mjs?v=1"),
                import(origin + "/esm/resolve/identity-static/x.mjs?v=1"),
            ]).then(function (namespaces) {
                expect(namespaces[2].query).toBe("v=1");
                expect(namespaces[0].dep).toBe(namespaces[2]);
                expect(namespaces[1].dep).toBe(namespaces[2]);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        // `LOCALHOST` reaches the same server as the canonical origin but is
        // spelled the way the parser would not spell it.
        it("keeps the importer's origin as written in the URLs it resolves", function (done) {
            var written = origin.replace("127.0.0.1", "LOCALHOST");
            var childUrl = written + "/esm/resolve/authority/x.mjs";
            var direct;
            import(childUrl).then(function (ns) {
                direct = ns;
                return Promise.all([
                    importer(written, "authority").then(function (mod) {
                        return Promise.all([
                            mod.load("./x.mjs"),
                            mod.load("/esm/resolve/authority/x.mjs"),
                        ]);
                    }),
                    import(written + "/esm/resolve/authority/static.mjs?spec=" +
                           encodeURIComponent("./x.mjs")),
                    importer(origin, "authority-own").then(function (mod) {
                        return Promise.all([
                            mod.load(childUrl.replace(/^http:/, "")),
                            mod.load(childUrl.replace(/^http:/, "HTTP:")),
                        ]);
                    }),
                ]);
            }).then(function (results) {
                expect(results[0][0]).toBe(direct);
                expect(results[0][1]).toBe(direct);
                expect(results[1].dep).toBe(direct);
                expect(results[2][0]).toBe(direct);
                expect(results[2][1]).toBe(direct);
                expect(direct.url).toBe(childUrl);
                expect(nsModule.getLoadedModuleUrls()).toContain(childUrl);
                nsModule.invalidateModules([childUrl]);
                expect(nsModule.getLoadedModuleUrls()).not.toContain(childUrl);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("matches an http(s) scope the way the URL parser spells it", function (done) {
            var base = origin + "/esm/resolve/scope-norm";
            var scopes = {};
            scopes[base + "/x/../dots/"] = { "ns-scope-norm": base + "/target.mjs?k=dots" };
            scopes[base + "/m\u00f6dir/"] = { "ns-scope-norm": base + "/target.mjs?k=nonascii" };
            scopes[base + "/plain/importer.mjs"] = { "ns-scope-norm": base + "/target.mjs?k=plain" };
            scopes[origin] = { "ns-scope-norm-origin": base + "/target.mjs?k=origin" };
            nsModule.configureLoader({ importMap: { imports: {}, scopes: scopes } });
            function load(dir, spec) {
                return importer(origin, "scope-norm/" + dir).then(function (mod) {
                    return mod.load(spec);
                });
            }
            Promise.all([
                load("dots", "ns-scope-norm"),
                load("m\u00f6dir", "ns-scope-norm"),
                load("plain", "ns-scope-norm"),
                load("dots", "ns-scope-norm-origin"),
            ]).then(function (mods) {
                expect(mods.map(function (m) { return m.query; }))
                    .toEqual(["k=dots", "k=nonascii", "k=plain", "k=origin"]);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("matches a scope key without a trailing '/' to that exact URL only", function (done) {
            var base = origin + "/esm/resolve/scope-exact";
            var scopes = {};
            scopes[base + "/pla"] = { "ns-scope-exact": base + "/target.mjs?k=partial" };
            scopes[base + "/plain"] = { "ns-scope-exact": base + "/target.mjs?k=dir" };
            scopes[base + "/exact/importer.mjs"] = { "ns-scope-exact": base + "/target.mjs?k=exact" };
            nsModule.configureLoader({ importMap: { imports: {}, scopes: scopes } });
            function load(dir) {
                return importer(origin, "scope-exact/" + dir).then(function (mod) {
                    return mod.load("ns-scope-exact").then(function (m) {
                        return m.query;
                    }, function (error) {
                        return String((error && error.message) || error);
                    });
                });
            }
            Promise.all([load("plain"), load("exact"), load("exact/nested")]).then(function (r) {
                expect(r[0]).toContain("it is not in the import map");
                expect(r[1]).toBe("k=exact");
                expect(r[2]).toContain("it is not in the import map");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("does not widen an http(s) scope whose key ends in a dot segment", function (done) {
            var base = origin + "/esm/resolve/scope-dot-end";
            var scopes = {};
            scopes[base + "/sub/."] = { "ns-scope-dot-end": base + "/target.mjs?k=sub" };
            scopes[base + "/up/a/.."] = { "ns-scope-dot-end": base + "/target.mjs?k=up" };
            nsModule.configureLoader({ importMap: { imports: {}, scopes: scopes } });
            function load(dir) {
                return importer(origin, "scope-dot-end/" + dir).then(function (mod) {
                    return mod.load("ns-scope-dot-end").then(function (m) {
                        return m.query;
                    }, function (error) {
                        return String((error && error.message) || error);
                    });
                });
            }
            Promise.all([load("sub"), load("subx"), load("up"), load("upx")]).then(function (r) {
                expect(r[0]).toBe("k=sub");
                expect(r[1]).toContain("it is not in the import map");
                expect(r[2]).toBe("k=up");
                expect(r[3]).toContain("it is not in the import map");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("keeps an http(s) scope key containing U+0000 whole", function (done) {
            var base = origin + "/esm/resolve/nul-scope";
            var scopes = {};
            scopes[base + "/a\u0000/b/"] = { "ns-nul-scope": base + "/target.mjs?k=nul" };
            nsModule.configureLoader({ importMap: { imports: {}, scopes: scopes } });
            importer(origin, "nul-scope/a").then(function (mod) {
                return rejectionMessage(mod.load("ns-nul-scope"));
            }).then(function (message) {
                expect(message).toContain("not in the import map");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("rejects an import() whose import-map target resolves to nothing", function (done) {
            nsModule.configureLoader({
                importMap: {
                    imports: {
                        "ns-tail-a": "ns-tail-b",
                        "ns-tail-b": "~/esm/query-map/literal.mjs",
                    },
                },
            });
            importer(origin, "tail").then(function (mod) {
                return rejectionMessage(mod.load("ns-tail-a"));
            }).then(function (message) {
                expect(message).toContain("Cannot find module 'ns-tail-b'");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("keeps the importer's origin as written when the query or fragment is empty",
           function (done) {
            var written = origin.replace("127.0.0.1", "LOCALHOST");
            importer(written, "authority-empty").then(function (mod) {
                return Promise.all([mod.load("./query.mjs?"), mod.load("./hash.mjs#")]);
            }).then(function (mods) {
                expect(mods[0].url).toBe(written + "/esm/resolve/authority-empty/query.mjs?");
                expect(mods[1].url).toBe(written + "/esm/resolve/authority-empty/hash.mjs");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("normalizes a specifier the way the WHATWG URL parser does", function (done) {
            importer(origin, "norm").then(function (mod) {
                return Promise.all([
                    mod.load("/esm/resolve/norm/./a/../dots.mjs"),
                    mod.load("../../../../../esm/resolve/norm/climb.mjs"),
                    mod.load("./sub\\back.mjs"),
                    mod.load(origin.replace(/^http:/, "HTTP:") + "/esm/resolve/norm/upper.mjs"),
                ]);
            }).then(function (mods) {
                expect(mods.map(function (m) { return m.path; })).toEqual([
                    "/esm/resolve/norm/dots.mjs",
                    "/esm/resolve/norm/climb.mjs",
                    "/esm/resolve/norm/sub/back.mjs",
                    "/esm/resolve/norm/upper.mjs",
                ]);
                expect(mods[3].url).toBe(origin + "/esm/resolve/norm/upper.mjs");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });
    });

    describe("an import-map entry keyed by a file module's own URL", function () {
        useHttpTimeout();

        var nsModule = require("ns:module");

        afterEach(function () {
            nsModule.configureLoader({ importMap: { imports: {} } });
        });

        // `mapKey` derives the entry key from the loaded module's own URL; the
        // entry points at the test server.
        function expectStaysFileImporter(dir, mapKey, done) {
            import("~/esm/" + dir + "/local.mjs").then(function (mod) {
                var imports = {};
                var key = mapKey(mod.url);
                imports[key] = origin + "/esm/resolve/" + dir + "/" +
                               (key.charAt(key.length - 1) === "/" ? "" : "local.mjs");
                nsModule.configureLoader({ importMap: { imports: imports } });
                return Promise.all([
                    mod.load("~/esm/" + dir + "/tilde-dep.mjs"),
                    mod.load("esm/" + dir + "/bare-dep.mjs"),
                    mod.load("./sibling.mjs"),
                ]);
            }).then(function (namespaces) {
                expect(namespaces.map(function (ns) { return ns.name; })).toEqual([
                    dir + "-tilde",
                    dir + "-bare",
                    dir + "-sibling",
                ]);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        }

        it("leaves an exact entry out of the module's import() resolution", function (done) {
            expectStaysFileImporter("self-mapped-file", function (url) {
                return url;
            }, done);
        });

        it("leaves a prefix entry out of the module's import() resolution", function (done) {
            expectStaysFileImporter("self-mapped-prefix", function (url) {
                return url.substring(0, url.lastIndexOf("/") + 1);
            }, done);
        });
    });

    // Each row compares a static import with an import() issued from a module
    // in the same directory. A static importer links once per process, so each
    // one serves a single map.
    describe("import-map lookup of a query from a file module", function () {
        useHttpTimeout();

        var nsModule = require("ns:module");
        var dir = "~/esm/query-map/";

        afterEach(function () {
            nsModule.configureLoader({ importMap: { imports: {} } });
        });

        function settle(promise, pick) {
            return promise.then(pick, function (error) {
                return "rejected: " + formatError(error);
            });
        }

        function name(ns) {
            return ns.name;
        }

        function dynamicImport(spec) {
            return import(dir + "importer.mjs").then(function (mod) {
                return mod.load(spec);
            });
        }

        // Resolves to [static import's result, import()'s result].
        function bothForms(staticImporter, spec, pick) {
            return Promise.all([
                settle(import(dir + staticImporter), function (ns) {
                    return pick(ns.dep);
                }),
                settle(dynamicImport(spec), pick),
            ]);
        }

        it("looks the query up in the map for import() as for a static import", function (done) {
            nsModule.configureLoader({
                importMap: {
                    imports: {
                        "ns-query-map-pkg": dir + "stripped.mjs",
                        "ns-query-map-pkg?x": dir + "literal.mjs",
                    },
                },
            });
            bothForms("static-importer.mjs", "ns-query-map-pkg?x", name).then(function (results) {
                expect(results).toEqual(["literal", "literal"]);
                done();
            });
        });

        it("applies no entry of the query-less specifier to either form", function (done) {
            nsModule.configureLoader({
                importMap: { imports: { "ns-query-map-unmapped": dir + "stripped.mjs" } },
            });
            bothForms("static-unmapped.mjs", "ns-query-map-unmapped?x", name).then(function (results) {
                expect(results[0]).toContain("Cannot find module 'ns-query-map-unmapped?x'");
                expect(results[1]).toContain("Cannot find module 'ns-query-map-unmapped?x'");
                done();
            });
        });

        it("matches a prefix entry rather than the query-less specifier's exact entry",
           function (done) {
            nsModule.configureLoader({
                importMap: {
                    imports: {
                        "ns-query-map-dir/": dir + "dir/",
                        "ns-query-map-dir/sub.mjs": dir + "stripped.mjs",
                    },
                },
            });
            bothForms("static-prefix.mjs", "ns-query-map-dir/sub.mjs?x", name).then(function (results) {
                expect(results).toEqual(["sub", "sub"]);
                done();
            });
        });

        it("keeps the query on a prefix entry's http(s) target", function (done) {
            nsModule.configureLoader({
                importMap: { imports: { "ns-query-map-http/": origin + "/esm/" } },
            });
            bothForms("static-http-prefix.mjs", "ns-query-map-http/query.mjs?k=pfx", function (ns) {
                return ns.query;
            }).then(function (results) {
                expect(results).toEqual(["k=pfx", "k=pfx"]);
                done();
            });
        });

        it("applies a scope to import() as to a static import", function (done) {
            var scopes = {};
            scopes[appRoot + "/esm/query-map/"] = { "ns-query-map-scoped?x": dir + "literal.mjs" };
            nsModule.configureLoader({
                importMap: {
                    imports: { "ns-query-map-scoped": dir + "stripped.mjs" },
                    scopes: scopes,
                },
            });
            bothForms("static-scoped.mjs", "ns-query-map-scoped?x", name).then(function (results) {
                expect(results).toEqual(["literal", "literal"]);
                done();
            });
        });

        it("loads the file a relative or ~/ specifier names, whatever its query or fragment",
           function (done) {
            var specs = [
                "./file.mjs?v=1",
                "./file.mjs#frag",
                dir + "file.mjs?v=1",
                "./file.mjs?from=/../../nope",
            ];
            Promise.all([
                settle(import(dir + "static-files.mjs"), function (ns) {
                    return [ns.query.name, ns.fragment.name, ns.tilde.name, ns.dotsInQuery.name];
                }),
                Promise.all(specs.map(function (spec) {
                    return settle(dynamicImport(spec), name);
                })),
            ]).then(function (results) {
                expect(results[0]).toEqual(["file", "file", "file", "file"]);
                expect(results[1]).toEqual(["file", "file", "file", "file"]);
                done();
            });
        });
    });

    describe("HTTP Fetch Integration", function () {

        it("settles a local dynamic import issued from a background thread", function (done) {
            onBackgroundThread(function () {
                import("~/esm/graph/bg-solo.mjs").then(function (module) {
                    expect(module.name).toBe("bg-solo");
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });
        });

        describe("from a background thread over HTTP", function () {
            useHttpTimeout();

            it("settles an HTTP dynamic import issued from a background thread", function (done) {
                // Completion delivery must not depend on the calling thread
                // owning a looper, so nothing here schedules a timer.
                onBackgroundThread(function () {
                    import(origin + "/esm/query.mjs?v=bg").then(function (module) {
                        expect(module).toBeDefined();
                        expect(module.query).toContain("v=bg");
                        done();
                    }).catch(function (error) {
                        reportRejection(error, done);
                    });
                });
            });
        });

        it("evaluates a disk diamond graph in spec order, each module once", function (done) {
            import("~/esm/graph/diamond-entry.mjs").then(function (module) {
                expect(module.order).toEqual(["shared", "left", "right", "entry"]);
                expect(module.names).toEqual(["left", "right"]);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        // A local root whose graph reaches an HTTP leaf. Discovery is
        // scheme-agnostic, so the walk compiles the whole closure up front and
        // the resolver never takes a blocking synchronous fetch.
        describe("mixed local/http graphs", function () {
            useHttpTimeout();

            function configureLeaves() {
                require("ns:module").configureLoader({
                    importMap: {
                        imports: {
                            "ns-test-leaf-a": origin + "/esm/graph-leaf.mjs?k=a",
                            "ns-test-leaf-b": origin + "/esm/graph-leaf.mjs?k=b",
                        },
                    },
                });
            }

            afterEach(function () {
                require("ns:module").configureLoader({ importMap: { imports: {} } });
            });

            it("resolves a local->local->http graph through require()", function () {
                configureLeaves();

                var req = require("ns:module").createRequire(appRoot + "/anything.js");
                var mod = req("./esm/mixed/a-entry.mjs");
                expect(mod.leaf).toBe("a");
                // Spec evaluation order, deepest first — the walk changes only
                // when modules are compiled, never when they run.
                expect(mod.order).toEqual(["leaf", "mid", "entry"]);
            });

            it("resolves a local->local->http graph through import()", function (done) {
                configureLeaves();

                import("~/esm/mixed/b-entry.mjs").then(function (mod) {
                    expect(mod.leaf).toBe("b");
                    expect(mod.order).toEqual(["leaf", "mid", "entry"]);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });
        });

        // Dev servers transform cold modules on demand, and responses have
        // been measured at 5-9 s. A 7 s module must land inside the transport
        // timeout (30 s per attempt in debug builds) on its first request: a
        // timeout would show as a second request, from the retry or from the
        // synchronous fallback.
        describe("fetch budget", function () {
            var originalTimeout;
            beforeEach(function () {
                originalTimeout = jasmine.DEFAULT_TIMEOUT_INTERVAL;
                jasmine.DEFAULT_TIMEOUT_INTERVAL = 30000;
            });
            afterEach(function () {
                jasmine.DEFAULT_TIMEOUT_INTERVAL = originalTimeout;
                require("ns:module").configureLoader({ importMap: { imports: {} } });
            });

            function statsCount(target) {
                return import(origin + "/esm/request-stats.json?target=" +
                              encodeURIComponent(target) + "&n=" + (++requestStatsQueries))
                    .then(function (stats) {
                        return stats.default.count;
                    });
            }

            it("resolves a slow HTTP module on its first request", function (done) {
                var target = "/esm/slow/leaf.mjs?k=direct&delayMs=7000";
                import(origin + target).then(function (mod) {
                    expect(mod.value).toBe(42);
                    return statsCount(target);
                }).then(function (count) {
                    expect(count).toBe(1);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("resolves a slow HTTP re-export chain on one request per module", function (done) {
                // The walk discovers the child only once the parent's 7 s
                // response lands.
                var parentTarget = "/esm/slow/parent.mjs?k=chain&delayMs=7000";
                var childTarget = "/esm/slow/child.mjs?from=chain";
                import(origin + parentTarget).then(function (mod) {
                    expect(mod.value).toBe(42);
                    expect(mod.parent).toBe("chain");
                    return Promise.all([statsCount(parentTarget), statsCount(childTarget)]);
                }).then(function (counts) {
                    expect(counts).toEqual([1, 1]);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("waits for a slow HTTP leaf during a pumped require()", function (done) {
                var leafTarget = "/esm/slow/req-leaf.mjs?k=req&delayMs=7000";
                var nsModule = require("ns:module");
                nsModule.configureLoader({
                    importMap: {
                        imports: { "ns-slow-leaf": origin + leafTarget },
                    },
                });
                // Blocks the JS thread for the walk's 7 s fetch; the re-export
                // at slow-mid.mjs keeps the leaf inside the pumped graph.
                var req = nsModule.createRequire(appRoot + "/anything.js");
                var mod = req("./esm/mixed/slow-entry.mjs");
                expect(mod.leaf).toBe(42);
                statsCount(leafTarget).then(function (count) {
                    expect(count).toBe(1);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });
        });

        describe("worker teardown", function () {
            var originalTimeout;
            beforeEach(function () {
                originalTimeout = jasmine.DEFAULT_TIMEOUT_INTERVAL;
                jasmine.DEFAULT_TIMEOUT_INTERVAL = 30000;
            });
            afterEach(function () {
                jasmine.DEFAULT_TIMEOUT_INTERVAL = originalTimeout;
            });

            it("survives HTTP module fetches that land after their worker terminated",
               function (done) {
                var workerDelayMs = 2000;
                var workerCount = 5;
                var remaining = workerCount;

                // Delayed past every worker response, so by the time it
                // settles all of them have arrived at their torn-down loaders.
                function importOnMain() {
                    import(origin + "/esm/slow/leaf.mjs?k=wt-main&delayMs=" + (workerDelayMs + 1000))
                        .then(function (mod) {
                            expect(mod.value).toBe(42);
                            done();
                        }).catch(function (error) {
                            reportRejection(error, done);
                        });
                }

                function settle(worker) {
                    worker.terminate();
                    if (--remaining === 0) {
                        importOnMain();
                    }
                }

                for (var i = 0; i < workerCount; i++) {
                    (function (worker, k) {
                        worker.onmessage = function () {
                            settle(worker);
                        };
                        worker.onerror = function (error) {
                            fail("worker " + k + " errored: " + formatError(error));
                            settle(worker);
                        };
                        worker.postMessage(origin + "/esm/slow/leaf.mjs?k=" + k +
                                           "&delayMs=" + workerDelayMs);
                    })(new Worker("./httpImportTerminateWorker.js"), "wt" + i);
                }
            });
        });

        // Bodies of 32 KiB or more compile off the JS thread. Every module
        // here comes from ModuleTestServer's /esm/big.mjs generator, has its
        // own `k` (modules evaluate once per process) and asserts `bytes` so
        // it is above that threshold by construction.
        describe("large modules", function () {
            var STREAMING_THRESHOLD = 32 * 1024;
            var LINES = 1500;
            var originalTimeout;
            beforeEach(function () {
                originalTimeout = jasmine.DEFAULT_TIMEOUT_INTERVAL;
                jasmine.DEFAULT_TIMEOUT_INTERVAL = 30000;
            });
            afterEach(function () {
                jasmine.DEFAULT_TIMEOUT_INTERVAL = originalTimeout;
            });

            function bigQuery(k, lines, extra) {
                return "k=" + k + "&lines=" + lines + (extra || "");
            }

            // Process-wide counts of the paths large bodies took (debug builds).
            function streamStats() {
                return require("ns:module").streamedCompileStats();
            }

            function streamedSince(before) {
                var now = streamStats();
                return {
                    finalized: now.finalized - before.finalized,
                    discarded: now.discarded - before.discarded,
                    fellBack: now.fellBack - before.fellBack,
                    teardownWaits: now.teardownWaits - before.teardownWaits,
                };
            }

            // `finalized` large bodies since `before`, all compiled off the JS
            // thread.
            function expectStreamed(before, finalized) {
                var delta = streamedSince(before);
                expect(delta.finalized).toBe(finalized);
                expect(delta.discarded).toBe(0);
                expect(delta.fellBack).toBe(0);
            }

            function requestCount(target) {
                return import(origin + "/esm/request-stats.json?target=" +
                              encodeURIComponent(target) + "&n=" + (++requestStatsQueries))
                    .then(function (m) {
                        return m.default.count;
                    });
            }

            function bigUrl(k, lines, extra) {
                return origin + "/esm/big.mjs?" + bigQuery(k, lines, extra);
            }

            function expectWholeBody(mod, k, lines) {
                var total = 0;
                for (var i = 0; i < lines; i++) {
                    total += (i * 3 + i) % 1000;
                }
                expect(mod.id).toBe(k);
                expect(mod.count).toBe(lines);
                expect(mod.total).toBe(total);
                expect(mod.bytes).toBeGreaterThan(STREAMING_THRESHOLD);
                expect(globalThis.__nsBigModuleEvaluations[k]).toBe(1);
            }

            function rejectionOf(url) {
                return import(url).then(function () {
                    return "resolved";
                }, function (error) {
                    return formatError(error);
                });
            }

            // The rejection names the module and the error position; strip the
            // URL so a small and a large module's texts compare equal.
            function withoutUrl(message, url) {
                return message.split(url).join("<url>");
            }

            it("evaluates one loaded with import()", function (done) {
                var before = streamStats();
                import(bigUrl("big-dynamic", LINES)).then(function (mod) {
                    expectWholeBody(mod, "big-dynamic", LINES);
                    expectStreamed(before, 1);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("evaluates one reached through a static import", function (done) {
                var before = streamStats();
                var child = encodeURIComponent(bigQuery("big-static", LINES));
                import(origin + "/esm/big-parent.mjs?k=big-static-parent&child=" + child)
                    .then(function (mod) {
                        expect(mod.parent).toBe("big-static-parent");
                        expectWholeBody(mod.child, "big-static", LINES);
                        expectStreamed(before, 1);
                        done();
                    }).catch(function (error) {
                        reportRejection(error, done);
                    });
            });

            it("evaluates one reached during a pumped require()", function () {
                var nsModule = require("ns:module");
                nsModule.configureLoader({
                    importMap: {
                        imports: { "ns-big-leaf": bigUrl("big-require", LINES) },
                    },
                });
                try {
                    var before = streamStats();
                    var req = nsModule.createRequire(appRoot + "/anything.js");
                    var mod = req("./esm/mixed/big-entry.mjs");
                    expectWholeBody(mod.leaf, "big-require", LINES);
                    expectStreamed(before, 1);
                } finally {
                    nsModule.configureLoader({ importMap: { imports: {} } });
                }
            });

            it("evaluates non-ASCII string literals to the right values", function (done) {
                var before = streamStats();
                import(bigUrl("big-unicode", LINES, "&unicode=1")).then(function (mod) {
                    expectWholeBody(mod, "big-unicode", LINES);
                    expectStreamed(before, 1);
                    var joinedLength = 0;
                    for (var i = 0; i < LINES; i++) {
                        joinedLength += ("café 日本語 😀 " + i).length;
                    }
                    expect(mod.first).toBe("café 日本語 😀 0");
                    expect(mod.last).toBe("café 日本語 😀 " + (LINES - 1));
                    expect(mod.joinedLength).toBe(joinedLength);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("rejects a syntax error with the text a small module produces", function (done) {
                var smallUrl = bigUrl("small-syntax", 0, "&error=1");
                var largeUrl = bigUrl("big-syntax", LINES, "&error=1");
                var before = streamStats();
                Promise.all([rejectionOf(smallUrl), rejectionOf(largeUrl)]).then(function (texts) {
                    expectStreamed(before, 1);
                    var position = /\(line (\d+):(\d+)\)/;
                    var small = withoutUrl(texts[0], smallUrl);
                    var large = withoutUrl(texts[1], largeUrl);
                    expect(small).toContain("SyntaxError");
                    // The error sits on the line after the filler declarations.
                    expect(small.match(position)[1]).toBe("3");
                    expect(large.match(position)[1]).toBe(String(LINES + 3));
                    expect(large.replace(position, "")).toBe(small.replace(position, ""));
                    expect(large.match(position)[2]).toBe(small.match(position)[2]);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("rejects pathologically deep nesting like a small module does", function (done) {
                // 20 KB of brackets: below the threshold on its own, above it
                // with the filler declarations.
                var smallUrl = bigUrl("small-deep", 0, "&nest=10000");
                var largeUrl = bigUrl("big-deep", 600, "&nest=10000");
                var before = streamStats();
                Promise.all([rejectionOf(smallUrl), rejectionOf(largeUrl)]).then(function (texts) {
                    expectStreamed(before, 1);
                    var position = /\s*\(line \d+:\d+\)/;
                    var small = withoutUrl(texts[0], smallUrl).replace(position, "");
                    var large = withoutUrl(texts[1], largeUrl).replace(position, "");
                    expect(small).toContain("Maximum call stack size exceeded");
                    expect(large).toBe(small);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("resolves one module for concurrent imports from several call sites",
               function (done) {
                var query = bigQuery("big-shared", LINES);
                var url = origin + "/esm/big.mjs?" + query;
                var parent = origin + "/esm/big-parent.mjs?child=" + encodeURIComponent(query) +
                             "&k=";
                var before = streamStats();
                Promise.all([
                    import(url),
                    import(parent + "big-shared-a"),
                    import(url),
                    import(parent + "big-shared-b"),
                ]).then(function (mods) {
                    expectWholeBody(mods[0], "big-shared", LINES);
                    expect(mods[2]).toBe(mods[0]);
                    expect(mods[1].child).toBe(mods[0]);
                    expect(mods[3].child).toBe(mods[0]);
                    // Each walk that found the module unregistered fetched and
                    // compiled it; the first to finish registered its result.
                    var delta = streamedSince(before);
                    expect(delta.finalized).toBe(1);
                    expect(delta.discarded).toBeLessThan(3);
                    expect(delta.fellBack).toBe(0);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("survives workers terminated while their large modules compile",
               function (done) {
                var MODULE_LINES = 40000;
                // The sweep terminates its workers at evenly spaced points from
                // 0 to LAST_POINT of a calibrated import's duration. The
                // background compile occupies only part of that duration, and
                // where it starts depends on the machine, so the points cover
                // all of it. As many points as fit in SWEEP_BUDGET_MS, which
                // leaves the calibration and the final import room under the
                // spec's timeout.
                var LAST_POINT = 1.1;
                var MAX_STEPS = 23;
                var SWEEP_BUDGET_MS = 25000;

                function importOnMain() {
                    var before = streamStats();
                    import(bigUrl("big-after-workers", LINES)).then(function (mod) {
                        expectWholeBody(mod, "big-after-workers", LINES);
                        expectStreamed(before, 1);
                        done();
                    }).catch(function (error) {
                        reportRejection(error, done);
                    });
                }

                // Calls onFetching when the worker's import is issued and
                // onSettled when it settles, each at most once (a worker that
                // errors counts as settled), and onEnded once its thread has
                // torn its runtime down.
                function startWorker(k, onFetching, onSettled, onEnded) {
                    var worker = new Worker("./httpImportSettleWorker.js");
                    var fetching = false;
                    var settled = false;
                    function settle() {
                        if (!settled) {
                            settled = true;
                            onSettled(worker);
                        }
                    }
                    worker.addEventListener("nsworkerended", onEnded);
                    worker.onmessage = function (msg) {
                        if (msg.data === "fetching" && !fetching) {
                            fetching = true;
                            onFetching(worker);
                        } else if (msg.data === "settled") {
                            settle();
                        }
                    };
                    worker.onerror = function (error) {
                        fail("worker " + k + " errored: " + formatError(error));
                        settle();
                    };
                    worker.postMessage(bigUrl(k, MODULE_LINES));
                }

                // One worker at a time, so each compile has the pool to itself
                // as the calibration import did. A worker is terminated at its
                // point or when it settles, whichever comes first, and the next
                // one starts only once its thread has ended: a teardown that
                // never finishes fails the spec by its timeout. Steps slower
                // than calibrated end the sweep early.
                function sweep(plan, step) {
                    if (step === plan.steps || Date.now() - plan.startedAt > SWEEP_BUDGET_MS) {
                        importOnMain();
                        return;
                    }
                    var stopped = false;
                    function stop(worker) {
                        if (!stopped) {
                            stopped = true;
                            worker.terminate();
                        }
                    }
                    startWorker("big-worker-" + step, function (worker) {
                        setTimeout(function () {
                            stop(worker);
                        }, plan.durationMs * plan.spacing * step);
                    }, stop, function () {
                        sweep(plan, step + 1);
                    });
                }

                var before = streamStats();
                var createdAt = Date.now();
                var fetchingAt = 0;
                var settledAt = 0;
                startWorker("big-worker-calibration", function () {
                    fetchingAt = Date.now();
                }, function (worker) {
                    settledAt = Date.now();
                    worker.terminate();
                }, function () {
                    if (fetchingAt === 0) {
                        importOnMain();
                        return;
                    }
                    expectStreamed(before, 1);
                    var durationMs = settledAt - fetchingAt;
                    // A terminated worker's teardown can wait out up to the
                    // rest of its compile, so a step costs up to a whole
                    // import on top of starting and ending a worker.
                    var stepMs = (fetchingAt - createdAt) + (Date.now() - settledAt) + durationMs;
                    var steps = Math.max(2, Math.min(MAX_STEPS,
                                                     Math.floor(SWEEP_BUDGET_MS / stepMs)));
                    sweep({
                        durationMs: durationMs,
                        steps: steps,
                        spacing: LAST_POINT / (steps - 1),
                        startedAt: Date.now(),
                    }, 0);
                });
            }, 60000);

            it("runs no JavaScript in a terminated worker's teardown while its compile finishes",
               function (done) {
                // Terminated mid-spin, the worker leaves a microtask pending
                // and a small module's fetch completion queued; its teardown
                // then waits for the large module's background compile and
                // runs queued V8 tasks meanwhile. The microtask would import
                // `probe`.
                var stamp = Date.now();
                var probeTarget = "/esm/query.mjs?drain-probe=" + stamp;
                var before = streamStats();
                var deadline = Date.now() + 20000;
                var worker = new Worker("./httpImportDrainProbeWorker.js");
                worker.addEventListener("nsworkerended", function () {
                    expect(streamedSince(before).teardownWaits).toBe(1);
                    // Time for a request the teardown issued to reach the server.
                    setTimeout(function () {
                        requestCount(probeTarget).then(function (count) {
                            expect(count).toBe(0);
                            done();
                        }).catch(function (error) {
                            reportRejection(error, done);
                        });
                    }, 1000);
                });
                worker.onerror = function (error) {
                    fail("worker errored: " + formatError(error));
                };
                worker.onmessage = function (msg) {
                    if (msg.data !== "spinning") {
                        return;
                    }
                    (function terminateOnceCompiling() {
                        if (streamStats().running > 0) {
                            worker.terminate();
                        } else if (Date.now() > deadline) {
                            fail("the worker's large module never started compiling");
                            worker.terminate();
                        } else {
                            setTimeout(terminateOnceCompiling, 1);
                        }
                    })();
                };
                worker.postMessage({
                    small: origin + "/esm/query.mjs?drain-small=" + stamp,
                    big: bigUrl("big-drain-probe", 100000),
                    probe: origin + probeTarget,
                });
            }, 60000);
        });

        describe("connections and revalidation", function () {
            useHttpTimeout();

            var nsModule = require("ns:module");

            // The revision route answers `Cache-Control: no-cache`, as a dev
            // server does for source modules, and numbers each response, so a
            // re-import answered without reaching the server would repeat
            // revision 1.
            it("re-imports the server's current body after invalidateModules", function (done) {
                var url = origin + "/esm/revision.mjs?k=invalidate";
                import(url).then(function (first) {
                    nsModule.invalidateModules([url]);
                    return import(url).then(function (second) {
                        expect([first.revision, second.revision]).toEqual([1, 2]);
                        done();
                    });
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });
        });

        // package.json sets android.moduleFetchConcurrency to { "remote": 24 },
        // so the loopback cap is the built-in default and the remote one is
        // the app's override.
        describe("fetch concurrency", function () {
            useHttpTimeout();

            var nsModule = require("ns:module");

            it("classifies loopback hosts apart from every other host", function () {
                [origin + "/esm/a.mjs", "http://localhost:5173/a.mjs",
                 "http://[::1]:5173/a.mjs", "HTTP://LocalHost/a.mjs",
                 "http://user@127.0.0.1:5173/a.mjs", "http://10.0.2.2:5173/a.mjs",
                 "http://10.0.3.2:5173/a.mjs"].forEach(function (url) {
                    expect(nsModule.httpFetchDiagnostics(url).hostClass).toBe("loopback");
                });
                ["http://10.0.2.3:5173/a.mjs", "http://192.168.1.20:5173/a.mjs",
                 "https://esm.sh/a.mjs", "http://localhost.example.com/a.mjs",
                 "http://127.0.0.1.example.com/a.mjs"].forEach(function (url) {
                    expect(nsModule.httpFetchDiagnostics(url).hostClass).toBe("remote");
                });
            });

            it("caps each host class at its default unless the app config overrides it", function () {
                expect(nsModule.httpFetchDiagnostics(origin + "/esm/a.mjs").concurrency).toBe(6);
                expect(nsModule.httpFetchDiagnostics("https://esm.sh/a.mjs").concurrency).toBe(24);
            });

            it("rejects a non-string URL", function () {
                expect(function () {
                    nsModule.httpFetchDiagnostics(42);
                }).toThrowError(TypeError, "httpFetchDiagnostics expects a URL string");
            });
        });

        // The test app ships OkHttp, so the loader fetches through it unless a
        // spec forces the platform transport. Only OkHttp caches responses.
        describe("transports", function () {
            useHttpTimeout();

            var nsModule = require("ns:module");
            var server = com.tns.tests.ModuleTestServer;
            var probeUrl = origin + "/esm/a.mjs";
            // The OkHttp cache is on disk and outlives the run; the server's
            // port usually changes per run, and this makes sure.
            var runTag = Date.now().toString(36);
            // Read from the APK rather than the loader, so a loader that stops
            // detecting OkHttp fails these specs instead of skipping them.
            var appShipsOkHttp = (function () {
                try {
                    java.lang.Class.forName("okhttp3.OkHttpClient");
                    return true;
                } catch (e) {
                    return false;
                }
            })();
            var defaultTransport = appShipsOkHttp ? "okhttp" : "platform";

            function requireOkHttp() {
                if (!appShipsOkHttp) {
                    pending("the app does not ship OkHttp");
                }
            }

            afterEach(function () {
                nsModule.forcePlatformHttpTransport(false);
            });

            function requestCount(target) {
                return import(origin + "/esm/request-stats.json?target=" +
                              encodeURIComponent(target) + "&n=" + (++requestStatsQueries))
                    .then(function (m) {
                        return m.default.count;
                    });
            }

            // Imports `target`, evicts it from the registry and imports it
            // again; resolves to both revisions and the server's request count.
            function importTwice(target) {
                var url = origin + target;
                return import(url).then(function (first) {
                    nsModule.invalidateModules([url]);
                    return import(url).then(function (second) {
                        return requestCount(target).then(function (count) {
                            return { revisions: [first.revision, second.revision], requests: count };
                        });
                    });
                });
            }

            it("fetches through OkHttp exactly when the app ships it", function () {
                expect(nsModule.httpFetchDiagnostics(probeUrl).transport).toBe(defaultTransport);
            });

            it("switches to the platform transport while forced", function () {
                nsModule.forcePlatformHttpTransport(true);
                expect(nsModule.httpFetchDiagnostics(probeUrl).transport).toBe("platform");
                nsModule.forcePlatformHttpTransport(false);
                expect(nsModule.httpFetchDiagnostics(probeUrl).transport).toBe(defaultTransport);
            });

            it("rejects a non-boolean force flag", function () {
                expect(function () {
                    nsModule.forcePlatformHttpTransport("yes");
                }).toThrowError(TypeError, "forcePlatformHttpTransport expects a boolean");
            });

            ["okhttp", "platform"].forEach(function (transport) {
                describe("over " + transport, function () {
                    beforeEach(function () {
                        nsModule.forcePlatformHttpTransport(transport === "platform");
                    });

                    it("fetches consecutive modules over persistent connections", function (done) {
                        if (transport === "okhttp") {
                            requireOkHttp();
                        }
                        expect(nsModule.httpFetchDiagnostics(probeUrl).transport).toBe(transport);
                        var count = 6;
                        var before = server.connectionCount();
                        var chain = Promise.resolve();
                        for (var i = 0; i < count; i++) {
                            (function (url) {
                                chain = chain.then(function () {
                                    return import(url);
                                });
                            })(origin + "/esm/revision.mjs?k=reuse-" + transport + "-" + i);
                        }
                        chain.then(function () {
                            expect(server.connectionCount() - before).not.toBeGreaterThan(1);
                            done();
                        }).catch(function (error) {
                            reportRejection(error, done);
                        });
                    });

                    it("never has more loopback fetches in flight than the loopback cap", function (done) {
                        if (transport === "okhttp") {
                            requireOkHttp();
                        }
                        expect(nsModule.httpFetchDiagnostics(probeUrl).transport).toBe(transport);
                        var cap = nsModule.httpFetchDiagnostics(probeUrl).concurrency;
                        var imports = [];
                        server.resetPeakConcurrentRequests();
                        for (var i = 0; i < cap * 2 + 2; i++) {
                            imports.push(import(origin + "/esm/concurrency.mjs?k=cap-" + transport +
                                                "-" + i + "&delayMs=300"));
                        }
                        Promise.all(imports).then(function () {
                            var peak = server.peakConcurrentRequests();
                            expect(peak).toBeGreaterThan(1);
                            expect(peak).not.toBeGreaterThan(cap);
                            done();
                        }).catch(function (error) {
                            reportRejection(error, done);
                        });
                    });
                });
            });

            it("answers a fresh module from OkHttp's cache without a request", function (done) {
                requireOkHttp();
                importTwice("/esm/cached.mjs?k=okhttp-" + runTag).then(function (r) {
                    expect(r.revisions).toEqual([1, 1]);
                    expect(r.requests).toBe(1);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("revalidates a no-cache module with its ETag over OkHttp", function (done) {
                requireOkHttp();
                importTwice("/esm/etag.mjs?k=okhttp-" + runTag).then(function (r) {
                    // The second request reached the server and got a 304, so
                    // the stored first body was evaluated again.
                    expect(r.revisions).toEqual([1, 1]);
                    expect(r.requests).toBe(2);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("sends every platform-transport request to the origin, past an app's ResponseCache", function (done) {
                nsModule.forcePlatformHttpTransport(true);
                var appCache = android.net.http.HttpResponseCache.install(
                    new java.io.File(java.lang.System.getProperty("java.io.tmpdir"),
                                     "ns-spec-app-response-cache-" + runTag),
                    1024 * 1024);
                function uninstall() {
                    try {
                        appCache.delete();
                    } catch (e) {
                        // The spec's verdict stands either way.
                    }
                }
                importTwice("/esm/cached.mjs?k=platform-" + runTag).then(function (fresh) {
                    expect(fresh.revisions).toEqual([1, 2]);
                    expect(fresh.requests).toBe(2);
                    return importTwice("/esm/etag.mjs?k=platform-" + runTag);
                }).then(function (validated) {
                    expect(validated.revisions).toEqual([1, 2]);
                    expect(validated.requests).toBe(2);
                    expect(appCache.getRequestCount()).toBe(0);
                    expect(appCache.getNetworkCount()).toBe(0);
                    uninstall();
                    done();
                }).catch(function (error) {
                    uninstall();
                    reportRejection(error, done);
                });
            });
        });

        // Specs that flip the switch restore it: it is process-wide.
        describe("HTTP cache controls", function () {
            useHttpTimeout();

            var nsModule = require("ns:module");
            var runTag = Date.now().toString(36);
            var appShipsOkHttp = (function () {
                try {
                    java.lang.Class.forName("okhttp3.OkHttpClient");
                    return true;
                } catch (e) {
                    return false;
                }
            })();

            function requireOkHttp() {
                if (!appShipsOkHttp) {
                    pending("the app does not ship OkHttp");
                }
            }

            afterEach(function () {
                nsModule.setHttpCacheEnabled(true);
                nsModule.forcePlatformHttpTransport(false);
            });

            // The server's view of `target`: { count, cacheControl, pragma },
            // the last two from the latest request (null when absent).
            function requestStats(target) {
                return import(origin + "/esm/request-stats.json?target=" +
                              encodeURIComponent(target) + "&n=" + (++requestStatsQueries))
                    .then(function (m) {
                        return m.default;
                    });
            }

            // Evicts `target` from the registry and imports it again; resolves
            // to its revision.
            function reimport(target) {
                var url = origin + target;
                nsModule.invalidateModules([url]);
                return import(url).then(function (m) {
                    return m.revision;
                });
            }

            it("rejects a non-boolean switch", function () {
                expect(function () {
                    nsModule.setHttpCacheEnabled("no");
                }).toThrowError(TypeError, "setHttpCacheEnabled expects a boolean");
                expect(function () {
                    nsModule.setHttpCacheEnabled();
                }).toThrowError(TypeError, "setHttpCacheEnabled expects a boolean");
            });

            it("sends no cache directives while the cache is on", function (done) {
                var target = "/esm/revision.mjs?k=directives-on-" + runTag;
                import(origin + target).then(function () {
                    return requestStats(target);
                }).then(function (stats) {
                    expect(stats.count).toBe(1);
                    expect(stats.cacheControl).toBeNull();
                    expect(stats.pragma).toBeNull();
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("makes the next import reach the origin after clearHttpCache()", function (done) {
                requireOkHttp();
                var target = "/esm/cached.mjs?k=clear-" + runTag;
                var revisions = [];
                import(origin + target).then(function (m) {
                    revisions.push(m.revision);
                    return reimport(target);
                }).then(function (revision) {
                    revisions.push(revision);
                    nsModule.clearHttpCache();
                    return reimport(target);
                }).then(function (revision) {
                    revisions.push(revision);
                    // The cache still stores after a wipe.
                    return reimport(target);
                }).then(function (revision) {
                    revisions.push(revision);
                    return requestStats(target);
                }).then(function (stats) {
                    expect(revisions).toEqual([1, 1, 2, 2]);
                    expect(stats.count).toBe(2);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("reaches the origin every time and stores nothing while off", function (done) {
                requireOkHttp();
                var target = "/esm/cached.mjs?k=off-" + runTag;
                var revisions = [];
                nsModule.setHttpCacheEnabled(false);
                import(origin + target).then(function (m) {
                    revisions.push(m.revision);
                    return reimport(target);
                }).then(function (revision) {
                    revisions.push(revision);
                    return requestStats(target);
                }).then(function (stats) {
                    expect(stats.count).toBe(2);
                    expect(stats.cacheControl).toBe("no-cache");
                    expect(stats.pragma).toBe("no-cache");
                    // Nothing was stored while off, so the next fetch with
                    // the cache back on reaches the origin too.
                    nsModule.setHttpCacheEnabled(true);
                    return reimport(target);
                }).then(function (revision) {
                    revisions.push(revision);
                    return requestStats(target);
                }).then(function (stats) {
                    expect(revisions).toEqual([1, 2, 3]);
                    expect(stats.count).toBe(3);
                    expect(stats.cacheControl).toBeNull();
                    expect(stats.pragma).toBeNull();
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            // The platform transport has no cache; a cache on the way may.
            it("sends no-cache directives while off, over the platform transport", function (done) {
                nsModule.forcePlatformHttpTransport(true);
                nsModule.setHttpCacheEnabled(false);
                var target = "/esm/cached.mjs?k=off-platform-" + runTag;
                import(origin + target).then(function () {
                    return requestStats(target);
                }).then(function (stats) {
                    expect(stats.count).toBe(1);
                    expect(stats.cacheControl).toBe("no-cache");
                    expect(stats.pragma).toBe("no-cache");
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            describe("Clear-Site-Data", function () {
                var localhostOrigin = origin.replace("127.0.0.1", "localhost");

                function reimportFrom(base, target) {
                    var url = base + target;
                    nsModule.invalidateModules([url]);
                    return import(url);
                }

                // Caches `kept` from another origin and `cleared` from the
                // carrier's, imports the carrier, then re-imports all three:
                // only `cleared` and the carrier reach the server again.
                function expectCarrierClearsItsOrigin(kept, cleared, carrier, done) {
                    Promise.all([import(localhostOrigin + kept), import(origin + cleared)]).then(function () {
                        return import(origin + carrier);
                    }).then(function () {
                        return reimportFrom(origin, cleared);
                    }).then(function () {
                        return reimportFrom(localhostOrigin, kept);
                    }).then(function () {
                        return reimportFrom(origin, carrier);
                    }).then(function () {
                        return Promise.all([requestStats(cleared), requestStats(kept),
                                            requestStats(carrier)]);
                    }).then(function (stats) {
                        expect(stats[0].count).toBe(2);
                        expect(stats[1].count).toBe(1);
                        expect(stats[2].count).toBe(2);
                        done();
                    }).catch(function (error) {
                        reportRejection(error, done);
                    });
                }

                ['"cache"', '"*"'].forEach(function (types) {
                    it("with " + types + " clears its origin's entries and its own", function (done) {
                        requireOkHttp();
                        var tag = runTag + "-" + (types === '"*"' ? "star" : "cache");
                        expectCarrierClearsItsOrigin("/esm/cached.mjs?k=csd-other-origin-" + tag,
                                                     "/esm/cached.mjs?k=csd-same-origin-" + tag,
                                                     "/esm/clear-site-data.mjs?k=csd-" + tag +
                                                     "&types=" + encodeURIComponent(types),
                                                     done);
                    });
                });

                // OkHttp keeps a raw | in a query, which java.net.URI rejects.
                it("matches origins of URLs with a raw | in the query", function (done) {
                    requireOkHttp();
                    var tag = runTag + "-pipe";
                    expectCarrierClearsItsOrigin("/esm/cached.mjs?k=csd-pipe-other-origin|" + tag,
                                                 "/esm/cached.mjs?k=csd-pipe-same-origin|" + tag,
                                                 "/esm/clear-site-data.mjs?k=csd-pipe|" + tag,
                                                 done);
                });

                it("ignores an unquoted type", function (done) {
                    requireOkHttp();
                    var target = "/esm/cached.mjs?k=csd-unquoted-" + runTag;
                    import(origin + target).then(function () {
                        return import(origin + "/esm/clear-site-data.mjs?k=csd-unquoted-" + runTag +
                                      "&types=cache");
                    }).then(function () {
                        return reimport(target);
                    }).then(function () {
                        return requestStats(target);
                    }).then(function (stats) {
                        expect(stats.count).toBe(1);
                        done();
                    }).catch(function (error) {
                        reportRejection(error, done);
                    });
                });

                it("is honoured on a platform-transport response", function (done) {
                    requireOkHttp();
                    var target = "/esm/cached.mjs?k=csd-platform-" + runTag;
                    import(origin + target).then(function () {
                        nsModule.forcePlatformHttpTransport(true);
                        return import(origin + "/esm/clear-site-data.mjs?k=csd-platform-" + runTag);
                    }).then(function () {
                        nsModule.forcePlatformHttpTransport(false);
                        return reimport(target);
                    }).then(function () {
                        return requestStats(target);
                    }).then(function (stats) {
                        expect(stats.count).toBe(2);
                        done();
                    }).catch(function (error) {
                        reportRejection(error, done);
                    });
                });
            });

            describe("in workers", function () {
                // Sends `request` (see httpCacheWorker.js) to a new worker and
                // settles with its answer, terminating the worker.
                function askWorker(request) {
                    return new Promise(function (resolve, reject) {
                        var worker = new Worker("./httpCacheWorker.js");
                        worker.onmessage = function (msg) {
                            worker.terminate();
                            if (msg.data.ok) {
                                resolve();
                            } else {
                                reject(new Error("in the worker: " + msg.data.error));
                            }
                        };
                        worker.onerror = function (error) {
                            worker.terminate();
                            reject(error);
                        };
                        worker.postMessage(request);
                    });
                }

                function importInWorker(url) {
                    return askWorker({ import: url });
                }

                it("share the main isolate's cache", function (done) {
                    requireOkHttp();
                    var target = "/esm/cached.mjs?k=worker-shared-" + runTag;
                    import(origin + target).then(function () {
                        return importInWorker(origin + target);
                    }).then(function () {
                        return requestStats(target);
                    }).then(function (stats) {
                        expect(stats.count).toBe(1);
                        done();
                    }).catch(function (error) {
                        reportRejection(error, done);
                    });
                });

                it("turn the switch off for the main isolate too", function (done) {
                    var target = "/esm/cached.mjs?k=worker-switch-" + runTag;
                    import(origin + target).then(function () {
                        return askWorker({ setHttpCacheEnabled: false });
                    }).then(function () {
                        return reimport(target);
                    }).then(function () {
                        return requestStats(target);
                    }).then(function (stats) {
                        expect(stats.count).toBe(2);
                        expect(stats.cacheControl).toBe("no-cache");
                        expect(stats.pragma).toBe("no-cache");
                        done();
                    }).catch(function (error) {
                        reportRejection(error, done);
                    });
                });

                it("see the switch the main isolate turned off", function (done) {
                    var target = "/esm/cached.mjs?k=worker-off-" + runTag;
                    import(origin + target).then(function () {
                        nsModule.setHttpCacheEnabled(false);
                        return importInWorker(origin + target);
                    }).then(function () {
                        return requestStats(target);
                    }).then(function (stats) {
                        expect(stats.count).toBe(2);
                        expect(stats.cacheControl).toBe("no-cache");
                        expect(stats.pragma).toBe("no-cache");
                        done();
                    }).catch(function (error) {
                        reportRejection(error, done);
                    });
                });
            });
        });

        // Each present configureLoader section replaces its state wholesale, so
        // an empty array is explicit policy — "nothing is volatile any more" —
        // not a no-op.
        describe("volatile patterns", function () {
            useHttpTimeout();

            var nsModule = require("ns:module");

            afterEach(function () {
                nsModule.configureLoader({ volatilePatterns: [] });
            });

            it("stops treating a URL as volatile once the list is emptied", function (done) {
                // The fixture pushes one entry per evaluation, so the bucket
                // length counts how many times the module actually ran.
                var url = origin + "/esm/graph-leaf.mjs?k=vol";
                function evaluations() {
                    return (globalThis.__nsMixedOrdervol || []).length;
                }

                nsModule.configureLoader({ volatilePatterns: ["k=vol"] });

                import(url).then(function () {
                    return import(url);
                }).then(function () {
                    // Volatile: the cached module is dropped, so it re-evaluates.
                    expect(evaluations()).toBe(2);

                    nsModule.configureLoader({ volatilePatterns: [] });
                    return import(url);
                }).then(function () {
                    // Cleared: the registry entry is reused, nothing re-runs.
                    expect(evaluations()).toBe(2);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });
        });

        // The import map is process-wide, so every spec here installs its own
        // and restores the empty map afterwards.
        describe("import map", function () {
            useHttpTimeout();

            var nsModule = require("ns:module");

            function setMap(map) {
                nsModule.configureLoader({ importMap: map });
            }

            afterEach(function () {
                setMap({ imports: {} });
            });

            it("rejects an unknown top-level section by name", function () {
                expect(function () {
                    setMap({ imports: {}, integrity: {} });
                }).toThrowError(TypeError, /unsupported import-map section 'integrity'/);
            });

            it("rejects a trailing-slash key whose target does not end in '/'", function () {
                expect(function () {
                    setMap({ imports: { "pkg/": "http://example.com/pkg" } });
                }).toThrowError(TypeError, /must end with '\/'/);
            });

            it("rejects a trailing-slash key inside a scope map too", function () {
                expect(function () {
                    setMap({ scopes: { "/a/": { "pkg/": "http://example.com/pkg" } } });
                }).toThrowError(TypeError, /must end with '\/'/);
            });

            it("rejects a null or non-string target", function () {
                expect(function () {
                    setMap({ imports: { "pkg": null } });
                }).toThrowError(TypeError, /must be a string/);
                expect(function () {
                    setMap({ imports: { "pkg": 42 } });
                }).toThrowError(TypeError, /must be a string/);
            });

            it("rejects a target containing U+0000 and keeps the previous map", function (done) {
                setMap({ imports: { "ns-nul-prev": "~/esm/query-map/stripped.mjs" } });
                expect(function () {
                    setMap({
                        imports: {
                            "ns-nul-target": "~/esm/query-map/literal.mjs\u0000/../../x.mjs",
                        },
                    });
                }).toThrowError(TypeError,
                                "configureLoader: imports: the target for 'ns-nul-target' " +
                                "must not contain U+0000");
                import("ns-nul-prev").then(function (ns) {
                    expect(ns.name).toBe("stripped");
                    done();
                }).catch(function (error) {
                    expect("rejected: " + formatError(error)).toBe("resolved");
                    done();
                });
            });

            it("matches a specifier key containing U+0000 whole", function (done) {
                setMap({ imports: { "ns-nul-key\u0000x": "~/esm/query-map/literal.mjs" } });
                import("ns-nul-key").then(function () {
                    expect("resolved").toBe("rejected");
                    done();
                }, function (error) {
                    expect(String((error && error.message) || error)).toContain("Cannot find module");
                    done();
                });
            });

            it("rejects a key, target or scope key with a lone surrogate as not a string",
               function () {
                var scopes = {};
                scopes["/a\uD800/"] = { "pkg": "~/esm/query-map/literal.mjs" };
                expect(function () {
                    setMap({ imports: { "pkg\uD800": "~/esm/query-map/literal.mjs" } });
                }).toThrowError(TypeError, "configureLoader: imports: every key must be a string");
                expect(function () {
                    setMap({ imports: { "pkg": "~/esm/query-map/literal\uDC00.mjs" } });
                }).toThrowError(TypeError,
                                "configureLoader: imports: the target for 'pkg' must be a string");
                expect(function () {
                    setMap({ imports: {}, scopes: scopes });
                }).toThrowError(TypeError, "configureLoader: scopes: every scope key must be a string");
            });

            it("rejects a non-object scope map", function () {
                expect(function () {
                    setMap({ scopes: { "/a/": "not-an-object" } });
                }).toThrowError(TypeError, /must be an object/);
            });

            it("prefixes every validation failure with 'configureLoader: '", function () {
                expect(function () {
                    setMap({ imports: {}, integrity: {} });
                }).toThrowError(TypeError, /^configureLoader: /);
            });

            it("keeps the previous map when an update is rejected", function (done) {
                setMap({ imports: { "ns-survivor": origin + "/esm/graph-leaf.mjs?k=surv" } });

                expect(function () {
                    nsModule.configureLoader({ importMap: "{ this is not json" });
                }).toThrowError(TypeError, /valid JSON/);

                // The rejected update changed nothing, so the module installed
                // by the previous map still resolves.
                import("~/esm/scoped/survivor.mjs").then(function (mod) {
                    expect(mod.leaf).toBe("surv");
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            // The vocabulary is per-isolate; a worker gets a copy taken on the
            // parent's thread as it spawns.
            it("gives a worker spawned after configureLoader the parent's map", function (done) {
                setMap({ imports: { "ns-worker-leaf": origin + "/esm/graph-leaf.mjs?k=wa" } });

                var worker = new Worker("./importMapWorker.js");
                worker.onmessage = function (msg) {
                    expect(msg.data.ok ? "resolved" : "failed: " + msg.data.error).toBe("resolved");
                    expect(msg.data.name).toBe("wa");
                    worker.terminate();
                    done();
                };
                worker.postMessage("ns-worker-leaf");
            });

            it("leaves a running worker on the map it was spawned with", function (done) {
                setMap({ imports: { "ns-worker-leaf": origin + "/esm/graph-leaf.mjs?k=wb" } });

                var worker = new Worker("./importMapWorker.js");
                worker.onmessage = function (msg) {
                    expect(msg.data.ok ? "resolved" : "failed: " + msg.data.error).toBe("resolved");
                    expect(msg.data.name).toBe("wb");
                    worker.terminate();
                    done();
                };

                // Reconfigure the parent only after the worker exists, then ask
                // it to resolve. The parent's own isolate does see the update.
                setMap({ imports: { "ns-worker-leaf": origin + "/esm/graph-leaf.mjs?k=wc" } });
                worker.postMessage("ns-worker-leaf");
            });

            it("resolves through the scope cascade for every referrer", function (done) {
                // A scope key is prefix-matched against the referrer's canonical
                // registry key, which for a disk module is a bare absolute path.
                var insideScope = appRoot + "/esm/scoped/inside/";
                var deepScope = appRoot + "/esm/scoped/inside/deep/";
                var scopes = {};
                scopes[insideScope] = { "ns-scoped-leaf": origin + "/esm/graph-leaf.mjs?k=in" };
                scopes[deepScope] = { "ns-scoped-leaf": origin + "/esm/graph-leaf.mjs?k=deep" };
                setMap({
                    imports: {
                        "ns-scoped-leaf": origin + "/esm/graph-leaf.mjs?k=top",
                        "ns-scoped-fallthrough": origin + "/esm/graph-leaf.mjs?k=fall",
                    },
                    scopes: scopes,
                });

                Promise.all([
                    import("~/esm/scoped/inside/mid.mjs"),
                    import("~/esm/scoped/inside/deep/mid.mjs"),
                    import("~/esm/scoped/outside/mid.mjs"),
                ]).then(function (mods) {
                    // A scope wins over the top-level entry for a referrer inside it.
                    expect(mods[0].leaf).toBe("in");
                    // ...and a specifier the scope does not define falls through.
                    expect(mods[0].fallthrough).toBe("fall");
                    // Two scopes match; the more specific one wins.
                    expect(mods[1].leaf).toBe("deep");
                    // No scope matches this referrer.
                    expect(mods[2].leaf).toBe("top");
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("applies the referrer's scope to dynamic import()", function (done) {
                // The host names a dynamic import's referrer by script origin
                // (a file:// URL), not by registry key; the origin must land on
                // the same canonical key the scope prefixes match, or scoped
                // lookups silently fall through to top-level imports.
                var insideScope = appRoot + "/esm/scoped/inside/";
                var scopes = {};
                scopes[insideScope] = { "ns-scoped-leaf": origin + "/esm/graph-leaf.mjs?k=in" };
                setMap({
                    imports: { "ns-scoped-leaf": origin + "/esm/graph-leaf.mjs?k=top" },
                    scopes: scopes,
                });

                import("~/esm/scoped/inside/dynamic.mjs").then(function (mod) {
                    return mod.load();
                }).then(function (leafMod) {
                    expect(leafMod.name).toBe("in");
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });
        });

        // An imperative API rejects bad input loudly, the way WebIDL does on the
        // web and ERR_INVALID_ARG_TYPE does in Node. Silently skipping a
        // mistyped section or a typo'd key turns a caller's bug into a config
        // that quietly does nothing.
        describe("loader surface argument validation", function () {
            useHttpTimeout();

            var nsModule = require("ns:module");

            it("rejects a missing or non-object config", function () {
                expect(function () {
                    nsModule.configureLoader();
                }).toThrowError(TypeError, /configureLoader expects a config object/);
                expect(function () {
                    nsModule.configureLoader(42);
                }).toThrowError(TypeError, /configureLoader expects a config object/);
            });

            it("rejects an unknown top-level config key by name", function () {
                expect(function () {
                    nsModule.configureLoader({ typoKey: [] });
                }).toThrowError(TypeError, /unknown option 'typoKey'/);
            });

            it("rejects a non-array volatilePatterns", function () {
                expect(function () {
                    nsModule.configureLoader({ volatilePatterns: "x" });
                }).toThrowError(TypeError, /volatilePatterns must be an array of strings/);
            });

            it("rejects a non-string volatilePatterns element by index", function () {
                expect(function () {
                    nsModule.configureLoader({ volatilePatterns: [1] });
                }).toThrowError(TypeError, /volatilePatterns\[0\] must be a string/);
                expect(function () {
                    nsModule.configureLoader({ volatilePatterns: ["ok", null] });
                }).toThrowError(TypeError, /volatilePatterns\[1\] must be a string/);
            });

            it("rejects a non-object canonicalization", function () {
                expect(function () {
                    nsModule.configureLoader({ canonicalization: "x" });
                }).toThrowError(TypeError, /canonicalization must be an object/);
            });

            it("rejects a non-array canonicalization sub-key by name", function () {
                expect(function () {
                    nsModule.configureLoader({ canonicalization: { stripParams: "t" } });
                }).toThrowError(TypeError,
                                /canonicalization\.stripParams must be an array of strings/);
                expect(function () {
                    nsModule.configureLoader({ canonicalization: { forPathPrefixes: [7] } });
                }).toThrowError(TypeError, /canonicalization\.forPathPrefixes\[0\] must be a string/);
            });

            // A function is an object to the engine, and JSON.stringify answers
            // the literal text "undefined" for one rather than failing, so it
            // has to be turned away before the map parser ever sees it.
            it("rejects a function importMap and leaves the installed map in place", function (done) {
                nsModule.configureLoader({
                    importMap: { imports: { "ns-fnmap-leaf": "~/esm/vocab/leafA.mjs" } },
                });

                expect(function () {
                    nsModule.configureLoader({ importMap: function () {} });
                }).toThrowError(TypeError, /importMap must be an object or a JSON string/);

                function restore() {
                    nsModule.configureLoader({ importMap: { imports: {} } });
                }

                // A bare specifier resolves only through the map, so it still
                // importing proves the rejected call replaced nothing.
                import("ns-fnmap-leaf").then(function (mod) {
                    expect(mod.name).toBe("vocab-a");
                    restore();
                    done();
                }).catch(function (error) {
                    restore();
                    reportRejection(error, done);
                });
            });

            it("rejects a non-array invalidateModules argument", function () {
                expect(function () {
                    nsModule.invalidateModules("x");
                }).toThrowError(TypeError, /invalidateModules expects an array of URL strings/);
            });

            it("rejects a non-string invalidateModules element by index", function () {
                expect(function () {
                    nsModule.invalidateModules([1]);
                }).toThrowError(TypeError, /urls\[0\] must be a string/);
            });

            it("rejects a non-string canonicalizeHttpUrlKey argument", function () {
                // Debug-only diagnostic; release builds omit the member entirely.
                if (typeof nsModule.canonicalizeHttpUrlKey !== "function") {
                    pending("canonicalizeHttpUrlKey is debug-only; absent in this build");
                    return;
                }
                expect(function () {
                    nsModule.canonicalizeHttpUrlKey(42);
                }).toThrowError(TypeError, /canonicalizeHttpUrlKey expects a URL string/);
            });

            // Validate-before-apply: the whole config is checked before any of
            // it is installed, so a call that throws leaves every section on the
            // state it already had.
            it("applies no section when any part of the config is invalid", function () {
                if (typeof nsModule.canonicalizeHttpUrlKey !== "function") {
                    pending("canonicalizeHttpUrlKey is debug-only; absent in this build");
                    return;
                }
                var url = "http://h/dev/core?p=x&t=123";
                var before = nsModule.canonicalizeHttpUrlKey(url);

                // A well-formed canonicalization section paired with a typo'd key.
                expect(function () {
                    nsModule.configureLoader({
                        canonicalization: { stripParams: ["t"], forPathPrefixes: ["/dev/"] },
                        typoKey: 1,
                    });
                }).toThrowError(TypeError, /unknown option 'typoKey'/);

                // Had the canonicalization section been applied, `t` would now
                // be stripped and the key would differ.
                expect(nsModule.canonicalizeHttpUrlKey(url)).toBe(before);
            });

            it("leaves volatilePatterns untouched when the same call throws", function (done) {
                var url = origin + "/esm/graph-leaf.mjs?k=vpre";
                function evaluations() {
                    return (globalThis.__nsMixedOrdervpre || []).length;
                }

                // Nothing is volatile yet, so a second import reuses the entry.
                import(url).then(function () {
                    return import(url);
                }).then(function () {
                    expect(evaluations()).toBe(1);

                    // A valid volatilePatterns alongside an unknown key: the
                    // call throws and the patterns must NOT be installed.
                    expect(function () {
                        nsModule.configureLoader({
                            volatilePatterns: ["k=vpre"],
                            typoKey: 1,
                        });
                    }).toThrowError(TypeError, /unknown option 'typoKey'/);

                    return import(url);
                }).then(function () {
                    // Still not volatile: the rejected call installed nothing.
                    expect(evaluations()).toBe(1);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });
        });

        // Module scripts are strict about MIME on the web, and so is the
        // loader: the response policy lives in one classifier shared by the
        // synchronous fallback and the graph walk.
        describe("module MIME gate", function () {
            useHttpTimeout();

            function rejectionOf(url, callback) {
                import(url).then(function () {
                    callback("<resolved>");
                }).catch(function (error) {
                    callback(String((error && error.message) || error));
                });
            }

            it("rejects an SPA fallback that answers with text/html", function (done) {
                var url = origin + "/esm/html-fallback.mjs";
                rejectionOf(url, function (message) {
                    // The DX win: the cause is the MIME type, not a syntax
                    // error from HTML reaching the JS parser.
                    expect(message.indexOf("text/html") >= 0 ? "names the MIME" : message)
                        .toBe("names the MIME");
                    expect(message.indexOf(url) >= 0 ? "names the URL" : message)
                        .toBe("names the URL");
                    expect(message.indexOf("Unexpected token") >= 0 ? message : "no parse error")
                        .toBe("no parse error");
                    done();
                });
            });

            it("rejects a response that carries no MIME type", function (done) {
                var url = origin + "/esm/no-mime.mjs";
                rejectionOf(url, function (message) {
                    expect(message.indexOf("no MIME type") >= 0 ? "names the missing MIME" : message)
                        .toBe("names the missing MIME");
                    expect(message.indexOf(url) >= 0 ? "names the URL" : message)
                        .toBe("names the URL");
                    done();
                });
            });

            it("names the status for a non-2xx response", function (done) {
                var url = origin + "/esm/nonexistent-module-404.mjs";
                rejectionOf(url, function (message) {
                    expect(message).toBe("HTTP import failed: " + url + " (status=404)");
                    done();
                });
            });

            it("still serves an empty 200 with a JS MIME as the empty module", function (done) {
                // Type-only modules transform to zero runtime code; dev servers
                // serve them as empty 200s and they must stay valid.
                import(origin + "/esm/empty.mjs").then(function (mod) {
                    expect(typeof mod).toBe("object");
                    expect(Object.keys(mod)).toEqual([]);
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            it("routes a served JSON module through the JSON path, with stable identity",
               function (done) {
                var url = origin + "/esm/data.json";
                import(url).then(function (first) {
                    expect(first.default.kind).toBe("json-module");
                    expect(first.default.n).toBe(41);
                    return import(url).then(function (second) {
                        expect(second).toBe(first);
                        expect(second.default).toBe(first.default);
                        done();
                    });
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });

            // Re-importing from inside the first import's own resolution is
            // the case that exposed stale waiter routing: the reaction runs
            // while the first settle is still unwinding, so the loader must
            // already have cleared the state that would park this import on a
            // waiter list nothing will flush.
            it("settles a re-entrant re-import issued from the first import's handler",
               function (done) {
                var url = origin + "/esm/data.json?reentrant=1";
                var settled = "never settled";
                import(url).then(function (first) {
                    import(url).then(function (second) {
                        settled = second === first ? "same namespace" : "different namespace";
                    }, function (error) {
                        settled = "re-import rejected: " + ((error && error.message) || error);
                    });
                }, function (error) {
                    settled = "first import rejected: " + ((error && error.message) || error);
                });
                __ns__setTimeout(function () {
                    expect(settled).toBe("same namespace");
                    done();
                }, 1500);
            });
        });

        it("links and evaluates cyclic disk imports", function (done) {
            import("~/esm/graph/cycle-a.mjs").then(function (module) {
                expect(module.aValue).toBe("a");
                expect(module.roundTrip).toBe("b-saw-a");
                expect(module.describeB()).toBe("a-saw-b");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("gives nested disk modules a correct import.meta", function (done) {
            import("~/esm/relative/meta.mjs").then(function (module) {
                expect(typeof module.metaUrl).toBe("string");
                expect(module.metaUrl.indexOf("file://")).toBe(0);
                expect(module.metaUrl).toContain("esm/relative/meta.mjs");
                expect(typeof module.metaDirname).toBe("string");
                expect(module.metaDirname).toContain("esm/relative");
                expect(module.metaDirname).not.toContain("meta.mjs");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("returns one module identity for repeated JSON imports", function (done) {
            var spec = "~/esm/identity.json";
            Promise.all([import(spec), import(spec)]).then(function (results) {
                expect(results[0]).toBe(results[1]);
                expect(results[0].default.name).toBe("esm-identity-fixture");
                expect(results[0].default.value).toBe(42);
                return import(spec).then(function (third) {
                    expect(third).toBe(results[0]);
                    expect(third.default).toBe(results[0].default);
                    done();
                });
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("should fall back to filesystem when HTTP fetch fails", function (done) {
            import("~/esm/fs-fallback.mjs").then(function (module) {
                expect(module).toBeDefined();
                expect(module.ok || (module.default && module.default.ok)).toBe(true);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });
    });

    describe("Module Compilation", function () {

        it("should compile filesystem-backed ES modules successfully", function (done) {
            import("~/esm/hmr/test-esm-module.mjs").then(function (module) {
                expect(module).toBeDefined();
                expect(module.testValue).toBe("http-esm-loaded");
                expect(typeof module.default).toBe("function");
                expect(module.default()).toContain("HTTP ESM loader working");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("should reuse compiled modules across multiple dynamic imports", function (done) {
            var spec = "~/esm/hmr/test-esm-module.mjs";
            Promise.all([import(spec), import(spec)]).then(function (results) {
                expect(results[0]).toBeDefined();
                expect(results[1]).toBeDefined();
                expect(results[0].timestamp).toBe(results[1].timestamp);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });
    });

    describe("Error Handling", function () {
        useHttpTimeout();

        it("surfaces the real compile error for a served module with a syntax error", function (done) {
            var url = origin + "/esm/syntax-error.mjs";
            withTimeout(import(url), 10000, "import " + url)
                .then(function () {
                    expect("resolved").toBe("rejected");
                    done();
                })
                .catch(function (error) {
                    // The parse error itself, not a generic "compile failed" /
                    // instantiation failure that names no cause.
                    var message = String((error && error.message) || error);
                    expect(message.indexOf("Unexpected token") >= 0 ? "names the parse error" : message)
                        .toBe("names the parse error");
                    expect(message.indexOf("syntax-error.mjs") >= 0 ? "names the module" : message)
                        .toBe("names the module");
                    done();
                });
        });

        describe("unreachable and slow endpoints", function () {
            it("rejects an unreachable host as a network error", function (done) {
                // A closed loopback port refuses instantly, so this pins the
                // network-error wording without waiting out a real timeout.
                var url = "http://127.0.0.1:59999/unreachable.mjs";
                import(url).then(function () {
                    expect("resolved").toBe("rejected");
                    done();
                }).catch(function (error) {
                    expect(String((error && error.message) || error))
                        .toBe("HTTP import failed: " + url + " (network error)");
                    done();
                });
            });

            it("waits out a slow response instead of aborting it early", function (done) {
                var url = origin + "/esm/timeout.mjs?delayMs=1500";
                import(url).then(function (mod) {
                    expect(typeof mod.evaluatedAt).toBe("number");
                    done();
                }).catch(function (error) {
                    reportRejection(error, done);
                });
            });
        });

        it("should handle malformed URLs gracefully", function () {
            // The rejection is swallowed deliberately: the contract under test
            // is only that a malformed http specifier throws nothing inline.
            expect(function () {
                import("http://").catch(function () { });
            }).not.toThrow();
        });
    });

    describe("Integration with HMR", function () {

        it("should NOT attach a native import.meta.hot (hot contexts are injected by the dev server)", function (done) {
            // The runtime owns no HMR policy: `import.meta.hot` is only present
            // when the @nativescript/vite dev server injects a JS hot context
            // into the served module source.
            import("~/esm/hmr/test-esm-module.mjs").then(function (module) {
                expect(module.getHotContext()).toBeUndefined();
                expect(module.callInvalidateSafe()).toBe(false);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });
    });

    describe("URL Key Canonicalization", function () {
        useHttpTimeout();

        it("preserves query for non-dev/public URLs", function (done) {
            var u1 = origin + "/esm/query.mjs?v=1";
            var u2 = origin + "/esm/query.mjs?v=2";

            withTimeout(import(u1), 10000, "import " + u1)
                .then(function (m1) {
                    return withTimeout(import(u2), 10000, "import " + u2).then(function (m2) {
                        expect(m1.query).toContain("v=1");
                        expect(m2.query).toContain("v=2");
                        expect(m1.query).not.toBe(m2.query);
                        done();
                    });
                })
                .catch(function (error) {
                    reportRejection(error, done);
                });
        });

        // Collapsing cache-busters onto one registry key needs a vocabulary;
        // the runtime ships none, so these specs install one. Canonicalization
        // config is process-wide, hence the restore. (Jasmine 2.0.1 has no
        // beforeAll/afterAll.)
        describe("with a dev-endpoint vocabulary configured", function () {
            beforeEach(function () {
                require("ns:module").configureLoader({
                    canonicalization: {
                        stripParams: ["t", "v", "import"],
                        forPathPrefixes: ["/ns/"],
                        preserveQueryFor: [],
                    },
                });
            });

            afterEach(function () {
                require("ns:module").configureLoader({
                    canonicalization: { stripParams: [], forPathPrefixes: [], preserveQueryFor: [] },
                });
            });

            it("drops the configured cache-busters for dev endpoints", function (done) {
                var u1 = origin + "/ns/m/query.mjs?v=1";
                var u2 = origin + "/ns/m/query.mjs?v=2";

                withTimeout(import(u1), 10000, "import " + u1)
                    .then(function (m1) {
                        return withTimeout(import(u2), 10000, "import " + u2).then(function (m2) {
                            // Both URLs map to one cache key, so the second
                            // import reuses the first evaluated module.
                            expect(m2.evaluatedAt).toBe(m1.evaluatedAt);
                            expect(m2.query).toBe(m1.query);
                            done();
                        });
                    })
                    .catch(function (error) {
                        reportRejection(error, done);
                    });
            });

            it("sorts query params for dev endpoints", function (done) {
                var u1 = origin + "/ns/m/query.mjs?b=2&a=1";
                var u2 = origin + "/ns/m/query.mjs?a=1&b=2";

                withTimeout(import(u1), 10000, "import " + u1)
                    .then(function (m1) {
                        return withTimeout(import(u2), 10000, "import " + u2).then(function (m2) {
                            expect(m2.evaluatedAt).toBe(m1.evaluatedAt);
                            expect(m2.query).toBe(m1.query);
                            done();
                        });
                    })
                    .catch(function (error) {
                        reportRejection(error, done);
                    });
            });
        });

        it("ignores URL fragments for cache identity", function (done) {
            var u1 = origin + "/esm/query.mjs#one";
            var u2 = origin + "/esm/query.mjs#two";

            withTimeout(import(u1), 10000, "import " + u1)
                .then(function (m1) {
                    return withTimeout(import(u2), 10000, "import " + u2).then(function (m2) {
                        expect(m2.evaluatedAt).toBe(m1.evaluatedAt);
                        done();
                    });
                })
                .catch(function (error) {
                    reportRejection(error, done);
                });
        });
    });

    // The spelling of these URLs is what dev tooling compares module URLs
    // against, so it must survive every route into the loader byte for byte.
    describe("module URLs in the shapes dev tooling emits", function () {
        useHttpTimeout();

        var nsModule = require("ns:module");

        afterEach(function () {
            nsModule.configureLoader({ importMap: { imports: {} } });
        });

        // Each module reports the request target the server saw and its own
        // import.meta.url.
        function expectSpelledAsWritten(ns, url) {
            var target = url.slice(url.indexOf("/", url.indexOf("://") + 3));
            var q = target.indexOf("?");
            expect(ns.url).toBe(url);
            expect(ns.path).toBe(q < 0 ? target : target.slice(0, q));
            expect(ns.query).toBe(q < 0 ? "" : target.slice(q + 1));
            expect(nsModule.getLoadedModuleUrls()).toContain(url);
        }

        function expectEvicted(urls) {
            nsModule.invalidateModules(urls);
            var loaded = nsModule.getLoadedModuleUrls();
            urls.forEach(function (url) {
                expect(loaded).not.toContain(url);
            });
        }

        it("keeps them as written when a file module imports them", function (done) {
            var written = origin.replace("127.0.0.1", "LOCALHOST");
            var base = origin + "/esm/resolve/tooling-direct";
            var urls = [
                base + "/ns/m/src/app.ts?v=abc",
                base + "/ns/core/index.js",
                base + "/ns/node/x",
                base + "/ns/m/node_modules/pkg/index.js",
                base + "/ns/asm?path=%2Fsrc%2FApp.vue&mode=inline",
                base + "/ns/asm?path=/src/App.vue&mode=inline",
                base + "/ns/sfc/src/App.vue?vue&type=script",
                base + "/ns/m/q.js?b=2&a=1",
                base + "/@ng/component?c=x&t=1",
                base + "/@id/__x00__virtual:thing",
                base + "/@fs/Users/me/proj/x.ts",
                written + "/esm/resolve/tooling-direct/ns/m/upper.js?v=1",
            ];
            Promise.all(urls.map(function (url) {
                return import(url);
            })).then(function (namespaces) {
                namespaces.forEach(function (ns, i) {
                    expectSpelledAsWritten(ns, urls[i]);
                });
                expectEvicted(urls);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("keeps them as written when an import-map entry targets them", function (done) {
            var written = origin.replace("127.0.0.1", "LOCALHOST");
            var base = origin + "/esm/resolve/tooling-mapped";
            var dynamicUrl = base + "/ns/m/src/dynamic.ts?v=abc";
            var staticUrl = base + "/ns/asm?path=%2Fsrc%2FApp.vue&mode=inline";
            var upperUrl = written + "/esm/resolve/tooling-mapped/ns/m/upper.js?b=2&a=1";
            nsModule.configureLoader({
                importMap: {
                    imports: {
                        "ns-tooling-url-dynamic": dynamicUrl,
                        "ns-tooling-url-static": staticUrl,
                        "ns-tooling-url-upper": upperUrl,
                    },
                },
            });
            Promise.all([
                import("ns-tooling-url-dynamic"),
                import("~/esm/tooling-url/static-importer.mjs"),
                import("ns-tooling-url-upper"),
            ]).then(function (namespaces) {
                expectSpelledAsWritten(namespaces[0], dynamicUrl);
                expectSpelledAsWritten(namespaces[1].dep, staticUrl);
                expectSpelledAsWritten(namespaces[2], upperUrl);
                expectEvicted([dynamicUrl, staticUrl, upperUrl]);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });
    });

    describe("absolute http(s) URLs from a file module", function () {
        useHttpTimeout();

        var nsModule = require("ns:module");

        afterEach(function () {
            nsModule.configureLoader({ importMap: { imports: {} } });
        });

        it("are spelled by the URL parser, keeping the authority as written", function (done) {
            var hostport = origin.replace(/^http:\/\//, "");
            var base = origin + "/esm/resolve/file-abs";
            nsModule.configureLoader({
                importMap: { imports: { "ns-file-abs-mapped": base + "/mapped/../mapped.mjs" } },
            });
            Promise.all([
                import("HTTP://" + hostport + "/esm/resolve/file-abs/upper.mjs"),
                import("http:/" + hostport + "/esm/resolve/file-abs/collapsed.mjs?k=1"),
                import(base + "/sub/../dots.mjs"),
                import(base + "/m\u00f6dule.mjs"),
                import("ns-file-abs-mapped"),
            ]).then(function (mods) {
                expect(mods.map(function (m) { return m.url; })).toEqual([
                    base + "/upper.mjs",
                    base + "/collapsed.mjs?k=1",
                    base + "/dots.mjs",
                    base + "/m%C3%B6dule.mjs",
                    base + "/mapped.mjs",
                ]);
                expect(mods.map(function (m) { return m.path + "?" + m.query; })).toEqual([
                    "/esm/resolve/file-abs/upper.mjs?",
                    "/esm/resolve/file-abs/collapsed.mjs?k=1",
                    "/esm/resolve/file-abs/dots.mjs?",
                    "/esm/resolve/file-abs/m%C3%B6dule.mjs?",
                    "/esm/resolve/file-abs/mapped.mjs?",
                ]);
                nsModule.invalidateModules(["HTTP://" + hostport + "/esm/resolve/file-abs/upper.mjs"]);
                expect(nsModule.getLoadedModuleUrls()).not.toContain(base + "/upper.mjs");
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("are not unwrapped from a file:// URL", function (done) {
            var target = "/esm/resolve/file-abs/wrapped.mjs";
            import("file://" + origin + target).then(function () {
                expect("resolved").toBe("rejected");
            }, function (error) {
                expect(String((error && error.message) || error)).toContain("Cannot find module");
            }).then(function () {
                return import(origin + "/esm/request-stats.json?target=" +
                              encodeURIComponent(target) + "&n=" + (++requestStatsQueries));
            }).then(function (stats) {
                expect(stats.default.count).toBe(0);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("are refused by require() whatever their scheme's case", function () {
            ["http://h/x.js", "HTTP://h/x.js"].forEach(function (url) {
                var message = "";
                try {
                    require(url);
                } catch (e) {
                    message = String((e && e.message) || e);
                }
                expect(message).toContain("require() of URL module is not supported: " + url);
            });
        });
    });

    // Path and URL APIs read a specifier as a C string, so everything after a
    // U+0000 would be dropped and a different module loaded. A browser would
    // percent-encode it against an http(s) base; the loader refuses it from
    // every importer alike.
    describe("module specifiers containing U+0000", function () {
        useHttpTimeout();

        var rule = "a module specifier must not contain U+0000";

        function rejectionOf(promise) {
            return promise.then(function () {
                return null;
            }, function (e) {
                return e;
            });
        }

        function ruleMessage(shown) {
            return "Cannot resolve module specifier \"" + shown + "\": " + rule;
        }

        function expectRuleError(e, shown) {
            expect(e instanceof Error).toBe(true);
            expect(String((e && e.message) || e)).toBe(ruleMessage(shown));
        }

        // A static import that fails to link is reported inside the loader's
        // instantiation-failure wrapper, which ends with the resolver's error.
        function expectLinkRuleError(e, shown) {
            expect(e instanceof Error).toBe(true);
            var message = String((e && e.message) || e);
            var expected = ruleMessage(shown);
            expect(message.slice(-expected.length)).toBe(expected);
        }

        function requestCount(target) {
            return import(origin + "/esm/request-stats.json?target=" +
                          encodeURIComponent(target) + "&n=" + (++requestStatsQueries)).then(function (m) {
                return m.default.count;
            });
        }

        it("fail a static import from a file module, loading nothing", function (done) {
            rejectionOf(import("~/esm/nul-specifier/static-importer.mjs")).then(function (e) {
                expectLinkRuleError(e, "./decoy-static.mjs\\u0000junk");
                expect(globalThis.__nsNulDecoyStaticEvaluated).toBeUndefined();
                done();
            });
        });

        it("reject an import() from a file module, loading nothing", function (done) {
            import("~/esm/nul-specifier/dynamic-importer.mjs").then(function (mod) {
                return Promise.all([
                    rejectionOf(mod.load("./decoy-dynamic.mjs\u0000junk")),
                    rejectionOf(mod.load("./decoy-dynamic.mjs?v=1\u0000junk")),
                ]);
            }).then(function (errors) {
                expectRuleError(errors[0], "./decoy-dynamic.mjs\\u0000junk");
                expectRuleError(errors[1], "./decoy-dynamic.mjs?v=1\\u0000junk");
                expect(globalThis.__nsNulDecoyDynamicEvaluated).toBeUndefined();
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("names the specifier with U+0000 spelled as \\u0000", function (done) {
            rejectionOf(import("ns-nul-named\u0000tail")).then(function (e) {
                expectRuleError(e, "ns-nul-named\\u0000tail");
                done();
            });
        });

        it("rejects an import() from an HTTP module without fetching anything", function (done) {
            withTimeout(import(origin + "/esm/resolve/nul-dynamic/importer.mjs").then(function (mod) {
                return rejectionOf(mod.load("./target.mjs\u0000junk"));
            }).then(function (e) {
                expectRuleError(e, "./target.mjs\\u0000junk");
                return Promise.all([
                    requestCount("/esm/resolve/nul-dynamic/target.mjs"),
                    requestCount("/esm/resolve/nul-dynamic/target.mjs%00junk"),
                ]);
            }), 10000, "nul-dynamic").then(function (counts) {
                expect(counts).toEqual([0, 0]);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });

        it("fails a static import from an HTTP module without fetching anything", function (done) {
            var spec = "./nul-static/target.mjs\u0000junk";
            withTimeout(rejectionOf(import(origin + "/esm/resolve/static.mjs?spec=" +
                                           encodeURIComponent(spec))).then(function (e) {
                expectLinkRuleError(e, "./nul-static/target.mjs\\u0000junk");
                return Promise.all([
                    requestCount("/esm/resolve/nul-static/target.mjs"),
                    requestCount("/esm/resolve/nul-static/target.mjs%00junk"),
                ]);
            }), 10000, "nul-static").then(function (counts) {
                expect(counts).toEqual([0, 0]);
                done();
            }).catch(function (error) {
                reportRejection(error, done);
            });
        });
    });
});

// A bare `@` is not a specifier the runtime knows: it resolves through the
// normal path and fails, naming itself, instead of being swallowed into a
// fabricated empty module.
describe("invalid module specifiers", function () {
    it("rejects a dynamic import of '@' with an error naming the specifier", function (done) {
        import("@").then(function () {
            expect("resolved").toBe("rejected");
            done();
        }).catch(function (e) {
            var message = String((e && e.message) || e);
            expect(message.indexOf("Cannot find module '@'") >= 0 ? "names the specifier" : message)
                .toBe("names the specifier");
            expect(message.indexOf("tried " + appRoot + "/@") >= 0 ? "names the path tried" : message)
                .toBe("names the path tried");
            done();
        });
    });
});

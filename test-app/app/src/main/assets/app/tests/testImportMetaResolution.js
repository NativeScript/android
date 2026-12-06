// `import.meta` is populated by identifying the module in the loader registry,
// so each module in a graph must get its own — not the entry's, and not the
// importer's.
describe("import.meta resolution", function () {
    function loadGraph() {
        return import("~/esm/meta/parent.mjs");
    }

    function rejected(done) {
        return function (error) {
            expect("rejected: " + String((error && error.message) || error)).toBe("resolved");
            done();
        };
    }

    it("gives every module in a graph its own url and dirname", function (done) {
        loadGraph().then(function (graph) {
            var parent = graph.parentMeta;
            var child = graph.childMeta;

            expect(child).not.toBe(parent);
            // `dirname` is a filesystem path, `url` is a file: URL over it.
            expect(parent.url).toBe("file://" + parent.dirname + "/parent.mjs");
            expect(child.url).toBe("file://" + child.dirname + "/child.mjs");
            expect(child.dirname).toBe(parent.dirname + "/nested");
            done();
        }, rejected(done));
    });

    it("returns the identical import.meta object on a repeated import", function (done) {
        Promise.all([loadGraph(), loadGraph()]).then(function (results) {
            expect(results[1]).toBe(results[0]);
            expect(results[1].parentMeta).toBe(results[0].parentMeta);
            expect(results[1].childMeta).toBe(results[0].childMeta);
            done();
        }, rejected(done));
    });
});

// Script origins and import.meta.url spell a file's path verbatim, as
// "file://" + the absolute path, not percent-encoded. Written at run time: the
// fixtures live in the app's files directory only for the duration of the
// specs.
describe("module and script URLs of files with unusual names", function () {
    var appRoot = __dirname.slice(0, __dirname.length - "/tests".length);
    var fixtureDir = appRoot + "/esm/ident ö";
    var outsidePath = appRoot.slice(0, appRoot.lastIndexOf("/")) + "/ident-outside ö.mjs";
    var queryDir = fixtureDir + "/q?dir";
    var siblingRoot = appRoot + "x";
    var nsModule = require("ns:module");
    var metaBody =
        "export const url = import.meta.url;\n" +
        "export const dirname = import.meta.dirname;\n" +
        "export function fail() { throw new Error(\"ident\"); }\n";

    function writeFile(path, body) {
        var writer = new java.io.OutputStreamWriter(new java.io.FileOutputStream(path), "UTF-8");
        try {
            writer.write(body);
        } finally {
            writer.close();
        }
    }

    function stackOf(fn) {
        try {
            fn();
        } catch (e) {
            return String(e.stack);
        }
        return "did not throw";
    }

    function rejected(done) {
        return function (error) {
            expect("rejected: " + String((error && error.message) || error)).toBe("resolved");
            done();
        };
    }

    beforeAll(function () {
        new java.io.File(fixtureDir).mkdirs();
        writeFile(fixtureDir + "/meta.mjs", metaBody);
        writeFile(fixtureDir + "/pct%41.mjs", metaBody);
        writeFile(fixtureDir + "/h#.mjs", metaBody);
        writeFile(fixtureDir + "/cjs.js", "exports.fail = function () { throw new Error(\"ident\"); };\n");
        writeFile(outsidePath, metaBody);
        new java.io.File(queryDir).mkdirs();
        writeFile(queryDir + "/m.mjs", metaBody + "export { url as siblingUrl } from \"./sibling.mjs\";\n");
        writeFile(queryDir + "/sibling.mjs", "export const url = import.meta.url;\n");
        new java.io.File(siblingRoot).mkdirs();
        writeFile(siblingRoot + "/y.mjs", metaBody);
    });

    function deleteTree(file) {
        var children = file.listFiles();
        if (children !== null) {
            for (var i = 0; i < children.length; i++) {
                deleteTree(children[i]);
            }
        }
        file.delete();
    }

    afterAll(function () {
        deleteTree(new java.io.File(fixtureDir));
        deleteTree(new java.io.File(siblingRoot));
        new java.io.File(outsidePath).delete();
    });

    it("spells a module's import.meta.url, dirname and stack frames verbatim", function (done) {
        import("~/esm/ident ö/meta.mjs").then(function (m) {
            var url = "file://" + fixtureDir + "/meta.mjs";
            expect(m.url).toBe(url);
            expect(m.dirname).toBe(fixtureDir);
            expect(stackOf(m.fail)).toContain("(" + url + ":3:");
            done();
        }, rejected(done));
    });

    it("keeps the query in import.meta.url and stack frames", function (done) {
        import("~/esm/ident ö/meta.mjs?q=a b").then(function (m) {
            var url = "file://" + fixtureDir + "/meta.mjs?q=a%20b";
            expect(m.url).toBe(url);
            expect(stackOf(m.fail)).toContain("(" + url + ":3:");
            done();
        }, rejected(done));
    });

    it("does not decode a '%' sequence in a file name", function (done) {
        import("~/esm/ident ö/pct%41.mjs").then(function (m) {
            expect(m.url).toBe("file://" + fixtureDir + "/pct%41.mjs");
            done();
        }, rejected(done));
    });

    it("keeps a '#' in a file name", function () {
        var m = require(fixtureDir + "/h#.mjs");
        expect(m.url).toBe("file://" + fixtureDir + "/h#.mjs");
        expect(stackOf(m.fail)).toContain("(file://" + fixtureDir + "/h#.mjs:3:");
    });

    it("invalidates a '%' file name through its own import.meta.url", function (done) {
        import("~/esm/ident ö/pct%41.mjs").then(function (first) {
            nsModule.invalidateModules([first.url]);
            return import("~/esm/ident ö/pct%41.mjs").then(function (second) {
                expect(second).not.toBe(first);
                expect(second.url).toBe(first.url);
                done();
            });
        }).catch(rejected(done));
    });

    it("imports a '#' file name through a file: URL and invalidates it through its import.meta.url", function (done) {
        var spec = "file://" + fixtureDir + "/h%23.mjs";
        import(spec).then(function (first) {
            expect(first.url).toBe("file://" + fixtureDir + "/h#.mjs");
            nsModule.invalidateModules([first.url]);
            return import(spec).then(function (second) {
                expect(second).not.toBe(first);
                expect(second.url).toBe(first.url);
                done();
            });
        }).catch(rejected(done));
    });

    it("resolves inside a directory whose name has '?'", function (done) {
        import("file://" + fixtureDir + "/q%3Fdir/m.mjs").then(function (m) {
            expect(m.url).toBe("file://" + queryDir + "/m.mjs");
            expect(m.dirname).toBe(queryDir);
            expect(m.siblingUrl).toBe("file://" + queryDir + "/sibling.mjs");
            done();
        }, rejected(done));
    });

    // A root-absolute specifier is used as written only when it is under the
    // app root by whole path segments, after "." and ".." are folded.
    it("looks up a root-absolute path beside the app root under the app root", function (done) {
        import(siblingRoot + "/y.mjs").then(function () {
            expect("resolved").toBe("rejected");
            done();
        }, function (e) {
            expect(e.message).toBe("Cannot find module '" + siblingRoot + "/y.mjs' (tried " +
                                   appRoot + siblingRoot + "/y.mjs)");
            return import("file://" + siblingRoot + "/y.mjs").then(function (m) {
                expect(m.url).toBe("file://" + siblingRoot + "/y.mjs");
                done();
            });
        }).catch(rejected(done));
    });

    // A root-absolute path is folded before it is tested against the app root;
    // "~/", bare and prefixed root-absolute paths then drop a ".." at the app
    // root, as a URL drops one at its root.
    it("does not let '..' in a root-absolute path leave the app root", function (done) {
        import(appRoot + "/../ident-outside ö.mjs").then(function () {
            expect("resolved").toBe("rejected");
            done();
        }, function (e) {
            expect(e.message).toBe("Cannot find module '" + appRoot + "/../ident-outside ö.mjs' (tried " +
                                   appRoot + outsidePath + ")");
            done();
        });
    });

    it("clamps '..' at the app root for '~/', root-absolute and bare specifiers", function (done) {
        Promise.all([
            import("~/../../esm/ident ö/meta.mjs"),
            import("/../../esm/ident ö/meta.mjs"),
            import("esm/../../esm/ident ö/meta.mjs"),
            import("~/esm/ident ö/meta.mjs"),
        ]).then(function (r) {
            expect([r[0] === r[3], r[1] === r[3], r[2] === r[3]]).toEqual([true, true, true]);
            expect(r[3].url).toBe("file://" + fixtureDir + "/meta.mjs");
            done();
        }, rejected(done));
    });

    it("spells a file outside the app root the same way", function (done) {
        import("file://" + outsidePath).then(function (m) {
            expect(m.url).toBe("file://" + outsidePath);
            expect(stackOf(m.fail)).toContain("(file://" + outsidePath + ":3:");
            done();
        }, rejected(done));
    });

    it("spells a script's stack frames verbatim", function () {
        var cjs = require(fixtureDir + "/cjs.js");
        expect(stackOf(cjs.fail)).toContain("file://" + fixtureDir + "/cjs.js:");
    });
});

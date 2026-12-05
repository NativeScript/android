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

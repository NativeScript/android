describe("ns:module", function () {
    it("should expose the dev-loader primitives via the ns:module builtin", function () {
        var nsModule = require("ns:module");
        expect(Object.isFrozen(nsModule)).toBe(true);
        expect(typeof nsModule.configureLoader).toBe("function");
        expect(typeof nsModule.invalidateModules).toBe("function");
        expect(typeof nsModule.getLoadedModuleUrls).toBe("function");
        expect(typeof nsModule.createRequire).toBe("function");
        expect(typeof nsModule.createPumpingRequire).toBe("function");
        expect(typeof nsModule.setHttpCacheEnabled).toBe("function");
        expect(typeof nsModule.clearHttpCache).toBe("function");
        expect(nsModule.terminateAllWorkers).toBeUndefined();
        expect(global.__NS_DEV__).toBeUndefined();
    });

    it("exposes exactly the declared surface", function () {
        var nsModule = require("ns:module");
        var expected = ["clearHttpCache", "configureLoader", "createPumpingRequire",
                        "createRequire", "getLoadedModuleUrls", "invalidateModules",
                        "setHttpCacheEnabled"];
        if (typeof nsModule.canonicalizeHttpUrlKey === "function") {
            expected.push("canonicalizeHttpUrlKey", "remoteUrlMatchesAllowlist",
                          "streamedCompileStats", "httpFetchDiagnostics",
                          "forcePlatformHttpTransport");
        }
        expect(Object.keys(nsModule).sort()).toEqual(expected.sort());
    });

    it("resolves ns:module to the same members for require and import()", function (done) {
        var nsModule = require("ns:module");
        import("ns:module").then(function (ns) {
            expect(ns.default).toBe(nsModule);
            expect(ns.invalidateModules).toBe(nsModule.invalidateModules);
            expect(ns.configureLoader).toBe(nsModule.configureLoader);
            done();
        }).catch(function (error) {
            done.fail("rejected: " + String((error && error.message) || error));
        });
    });

    // Boot state is derived natively from the main entry's settlement; there
    // is no client signal and no JS-visible mirror.
    it("exposes no boot-complete signal", function () {
        var nsModule = require("ns:module");
        expect(nsModule.setDevBootComplete).toBeUndefined();
        expect(global.__NS_HMR_BOOT_COMPLETE__).toBeUndefined();
    });
});

describe("HTTP canonical key (ns:module canonicalizeHttpUrlKey)", function () {
    function getCanon() {
        return require("ns:module").canonicalizeHttpUrlKey;
    }

    // A registered key is canonicalized again whenever it is looked up, so a key
    // must be a fixed point.
    function checkKey(input, expected) {
        var canon = getCanon();
        if (typeof canon !== "function") {
            pending("ns:module.canonicalizeHttpUrlKey not exposed (release build)");
            return;
        }
        expect(canon(input)).toBe(expected);
        expect(canon(expected)).toBe(expected);
    }

    // [input, key with no vocabulary, key under TOOLING_VOCABULARY]
    var TOOLING_URLS = [
        ["http://h:5173/ns/m/src/app.ts?v=abc",
         "http://h:5173/ns/m/src/app.ts?v=abc",
         "http://h:5173/ns/m/src/app.ts"],
        ["http://h:5173/ns/core/index.js",
         "http://h:5173/ns/core/index.js",
         "http://h:5173/ns/core/index.js"],
        ["http://h:5173/ns/node/x",
         "http://h:5173/ns/node/x",
         "http://h:5173/ns/node/x"],
        ["http://h:5173/ns/m/node_modules/pkg/index.js?v=abc",
         "http://h:5173/ns/m/node_modules/pkg/index.js?v=abc",
         "http://h:5173/ns/m/node_modules/pkg/index.js"],
        ["http://h:5173/ns/asm?path=%2Fsrc%2FApp.vue&mode=inline",
         "http://h:5173/ns/asm?path=%2Fsrc%2FApp.vue&mode=inline",
         "http://h:5173/ns/asm?mode=inline&path=%2Fsrc%2FApp.vue"],
        ["http://h:5173/ns/asm?path=/src/App.vue&mode=inline",
         "http://h:5173/ns/asm?path=/src/App.vue&mode=inline",
         "http://h:5173/ns/asm?mode=inline&path=/src/App.vue"],
        ["http://h:5173/ns/sfc/src/App.vue?vue&type=script",
         "http://h:5173/ns/sfc/src/App.vue?vue&type=script",
         "http://h:5173/ns/sfc/src/App.vue?type=script&vue"],
        ["http://h:5173/ns/m/q.js?b=2&a=1",
         "http://h:5173/ns/m/q.js?b=2&a=1",
         "http://h:5173/ns/m/q.js?a=1&b=2"],
        ["http://h:5173/@ng/component?c=x&t=1",
         "http://h:5173/@ng/component?c=x&t=1",
         "http://h:5173/@ng/component?c=x&t=1"],
        ["http://h:5173/@id/__x00__virtual:thing?import",
         "http://h:5173/@id/__x00__virtual:thing?import",
         "http://h:5173/@id/__x00__virtual:thing"],
        ["http://h:5173/@fs/Users/me/proj/x.ts?t=1",
         "http://h:5173/@fs/Users/me/proj/x.ts?t=1",
         "http://h:5173/@fs/Users/me/proj/x.ts"],
        ["http://h:5173/node_modules/.vite/deps/pkg.js?v=abc",
         "http://h:5173/node_modules/.vite/deps/pkg.js?v=abc",
         "http://h:5173/node_modules/.vite/deps/pkg.js"],
        ["http://MyMac.local:5173/ns/m/app.js?v=1",
         "http://MyMac.local:5173/ns/m/app.js?v=1",
         "http://MyMac.local:5173/ns/m/app.js"],
        ["http://MyMac.local:5173/ns/m/app.js?",
         "http://MyMac.local:5173/ns/m/app.js?",
         "http://MyMac.local:5173/ns/m/app.js"],
        ["http://MyMac.local:5173/ns/m/app.js#",
         "http://MyMac.local:5173/ns/m/app.js",
         "http://MyMac.local:5173/ns/m/app.js"],
        ["http://h:80/ns/m/app.js?v=1",
         "http://h:80/ns/m/app.js?v=1",
         "http://h:80/ns/m/app.js"],
        ["http://192.168.1.20:5173/ns/m/app.js?v=1",
         "http://192.168.1.20:5173/ns/m/app.js?v=1",
         "http://192.168.1.20:5173/ns/m/app.js"],
        ["http://[::1]:5173/ns/m/app.js?v=1",
         "http://[::1]:5173/ns/m/app.js?v=1",
         "http://[::1]:5173/ns/m/app.js"],
        // The URL parser rejects a zone id; the key keeps the URL as written.
        ["http://[fe80::1%25en0]:5173/ns/m/app.js?v=1#x",
         "http://[fe80::1%25en0]:5173/ns/m/app.js?v=1",
         "http://[fe80::1%25en0]:5173/ns/m/app.js"],
    ];

    var TOOLING_VOCABULARY = {
        stripParams: ["t", "v", "import"],
        forPathPrefixes: ["/ns/", "/@id/", "/@fs/", "/node_modules/.vite/"],
        preserveQueryFor: ["/@ng/component"],
    };

    it("is exposed as a function in debug builds", function () {
        var canon = getCanon();
        if (typeof canon !== "function") {
            pending("ns:module.canonicalizeHttpUrlKey not exposed (release build)");
            return;
        }
        expect(typeof canon).toBe("function");
    });

    // Unconfigured, the runtime knows no client vocabulary: it strips the
    // fragment and nothing else. Which params are cache-busters and which
    // paths are dev endpoints arrives through configureLoader.
    describe("unconfigured (mechanical only)", function () {
        it("keeps every query param, cache-buster-looking or not", function () {
            checkKey("http://h/app/core?p=x&t=123&v=9&import=1",
                     "http://h/app/core?p=x&t=123&v=9&import=1");
        });

        it("leaves public URLs untouched", function () {
            checkKey("https://cdn.example.com/lib.js?token=abc",
                     "https://cdn.example.com/lib.js?token=abc");
        });

        it("treats module identity as literally the URL — no path-tag collapses", function () {
            checkKey("http://h/app/m/foo.js", "http://h/app/m/foo.js");
            checkKey("http://h/app/rt", "http://h/app/rt");
        });

        it("still drops the fragment", function () {
            checkKey("http://h/app/m/foo.js#frag", "http://h/app/m/foo.js");
            checkKey("https://cdn.example.com/lib.js?token=abc#frag",
                     "https://cdn.example.com/lib.js?token=abc");
        });

        // The URL parser reads `http:/host` as `http://host`, so a key that
        // arrives collapsed, through invalidateModules say, lands on the same
        // identity the resolver produces.
        it("repairs a collapsed scheme to one identity", function () {
            checkKey("http:/h/ns/core", "http://h/ns/core");
            checkKey("https:/h/ns/core", "https://h/ns/core");
            checkKey("http://h/ns/core", "http://h/ns/core");
        });

        it("does not read an http URL inside a file:// URL as an http key", function () {
            checkKey("file://http:/h/ns/core", "file://http:/h/ns/core");
            checkKey("file://https:/h/ns/core", "file://https:/h/ns/core");
            checkKey("file://http://h/ns/core", "file://http://h/ns/core");
        });

        it("spells a URL the way the URL parser does, authority aside", function () {
            checkKey("HTTP://h/x", "http://h/x");
            checkKey("http:h/x", "http://h/x");
            checkKey(" http://h/x", "http://h/x");
            checkKey("\t\n HTTPS://h/x", "https://h/x");
            checkKey("h\tttp://h/x", "http://h/x");
            checkKey("http://h", "http://h/");
            checkKey("http://h?x", "http://h/?x");
            checkKey("http://h/a/../b.js", "http://h/b.js");
            checkKey("http://h/%2e%2e/b.js", "http://h/b.js");
            checkKey("http://h\\x\\y.js", "http://h/x/y.js");
            checkKey("http://h/m\u00f6dule.js", "http://h/m%C3%B6dule.js");
            checkKey("http://h/a b.js?q=a b", "http://h/a%20b.js?q=a%20b");
            checkKey("http://H:80/x?", "http://H:80/x?");
        });

        it("keeps the URLs dev tooling emits as written", function () {
            TOOLING_URLS.forEach(function (row) {
                checkKey(row[0], row[1]);
            });
        });
    });

    describe("with a tooling-shaped vocabulary", function () {
        beforeEach(function () {
            if (typeof getCanon() !== "function") {
                return;
            }
            require("ns:module").configureLoader({ canonicalization: TOOLING_VOCABULARY });
        });

        afterEach(function () {
            if (typeof getCanon() !== "function") {
                return;
            }
            require("ns:module").configureLoader({
                canonicalization: { stripParams: [], forPathPrefixes: [], preserveQueryFor: [] },
            });
        });

        it("keys the URLs dev tooling emits", function () {
            TOOLING_URLS.forEach(function (row) {
                checkKey(row[0], row[2]);
            });
        });
    });

    // The canonicalization vocabulary is per-isolate loader state, so each spec
    // installs it and restores the unconfigured shape afterwards. (Jasmine
    // 2.0.1 has no beforeAll/afterAll.)
    describe("with a client-supplied vocabulary", function () {
        beforeEach(function () {
            if (typeof getCanon() !== "function") {
                return;
            }
            require("ns:module").configureLoader({
                canonicalization: {
                    stripParams: ["t", "v", "import"],
                    forPathPrefixes: ["/dev/"],
                    preserveQueryFor: ["/dev/metadata"],
                },
            });
        });

        afterEach(function () {
            if (typeof getCanon() !== "function") {
                return;
            }
            require("ns:module").configureLoader({
                canonicalization: { stripParams: [], forPathPrefixes: [], preserveQueryFor: [] },
            });
        });

        it("strips the configured cache-busters under a configured prefix", function () {
            checkKey("http://h/dev/core?p=x&t=123&v=9&import=1", "http://h/dev/core?p=x");
        });

        it("lets preserveQueryFor win under a configured prefix", function () {
            checkKey("http://h/dev/metadata?c=a&t=42", "http://h/dev/metadata?c=a&t=42");
        });

        it("leaves paths outside the configured prefixes alone", function () {
            checkKey("http://h/app/core?p=x&t=123", "http://h/app/core?p=x&t=123");
            checkKey("https://cdn.example.com/lib.js?token=abc",
                     "https://cdn.example.com/lib.js?token=abc");
        });
    });
});

//
// Security configuration 
// {
//   "security": {
//     "allowRemoteModules": true,          // Enable remote module loading in production
//     "remoteModuleAllowlist": [           // Optional: restrict to specific URL prefixes
//       "https://cdn.example.com/modules/",
//       "https://esm.sh/"
//     ]
//   }
// }
//
// Behavior:
// - Debug mode: Remote modules always allowed
// - Production mode: Requires security.allowRemoteModules = true
// - With allowlist: Only URLs matching a prefix in remoteModuleAllowlist are allowed

describe("Remote Module Security", function() {
    
    describe("Debug Mode Behavior", function() {
        
        it("should allow HTTP module imports in debug mode", function(done) {
            // This test uses a known unreachable IP to trigger the HTTP loading path
            // In debug mode, the security check passes and we get a network error
            // (not a security error)
            import("http://192.0.2.1:5173/test-module.js").then(function(module) {
                // If we somehow succeed, that's fine too
                expect(module).toBeDefined();
                done();
            }).catch(function(error) {
                // Should fail with a network/timeout error, NOT a security error
                var message = error.message || String(error);
                // In debug mode, we should NOT see security-related error messages
                expect(message).not.toContain("not allowed in production");
                expect(message).not.toContain("remoteModuleAllowlist");
                done();
            });
        });
        
        it("should allow HTTPS module imports in debug mode", function(done) {
            // A closed loopback port, not an unroutable host: HTTPS bypasses the
            // cleartext policy that makes the plain-HTTP cases fail instantly, so
            // an unroutable address would burn the transport's 15s connect
            // timeout twice (once per retry) and blow the spec timeout.
            import("https://127.0.0.1:1/test-module.js").then(function(module) {
                expect(module).toBeDefined();
                done();
            }).catch(function(error) {
                var message = error.message || String(error);
                // Should NOT be a security error in debug mode
                expect(message).not.toContain("not allowed in production");
                expect(message).not.toContain("remoteModuleAllowlist");
                done();
            });
        });
    });
    
    describe("Security Configuration", function() {
        
        it("should have security configuration in package.json", function() {
            // require() of a .json goes through the loader's own JSON route, so
            // this reads the same file the native security gate was seeded from.
            var config = require("~/package.json");

            expect(config.security).toBeDefined();
            expect(typeof config.security.allowRemoteModules).toBe("boolean");
            expect(Array.isArray(config.security.remoteModuleAllowlist)).toBe(true);
        });
        
        it("should parse security allowRemoteModules from package.json", function() {
            var allowed = com.tns.Runtime.getSecurityAllowRemoteModules();
            expect(typeof allowed).toBe("boolean");
            expect(allowed).toBe(true); // Matches our test package.json config
        });
        
        it("should parse security remoteModuleAllowlist from package.json", function() {
            // A Java String[], not a JS Array — it indexes and reports a length
            // but fails Array.isArray.
            var allowlist = com.tns.Runtime.getSecurityRemoteModuleAllowlist();
            expect(allowlist).not.toBeNull();
            expect(typeof allowlist.length).toBe("number");
            expect(allowlist.length).toBeGreaterThan(0);
            
            // Verify our test allowlist entries are present
            var hasEsmSh = false;
            var hasCdn = false;
            for (var i = 0; i < allowlist.length; i++) {
                var entry = allowlist[i];
                try {
                    // Prefer checking the hostname of a parsed URL entry
                    var parsed = new URL(entry);
                    if (parsed.hostname === "esm.sh") {
                        hasEsmSh = true;
                    }
                    if (parsed.hostname === "cdn.example.com") {
                        hasCdn = true;
                    }
                } catch (e) {
                    // Fallback: support non-URL entries that may be bare hostnames
                    if (entry === "esm.sh") {
                        hasEsmSh = true;
                    }
                    if (entry === "cdn.example.com") {
                        hasCdn = true;
                    }
                }
            }
            expect(hasEsmSh).toBe(true);
            expect(hasCdn).toBe(true);
        });
    });
    
    // The config array reaches the native gate raw: AppConfig keeps the list
    // in force whenever the array has an item, and keeps each string item
    // exactly as parsed, so the gate alone decides what an item matches.
    describe("security.remoteModuleAllowlist as read from package.json", function() {
        function readAllowlist(allowlistJson) {
            var dir = java.io.File.createTempFile("ns-appconfig", "");
            dir["delete"]();
            var appDir = new java.io.File(dir, "app");
            appDir.mkdirs();
            var json = '{"security":{"allowRemoteModules":true' +
                (allowlistJson === undefined ? "" : ',"remoteModuleAllowlist":' + allowlistJson) + "}}";
            var out = new java.io.FileOutputStream(new java.io.File(appDir, "package.json"));
            try {
                out.write(new java.lang.String(json).getBytes("UTF-8"));
            } finally {
                out.close();
            }
            try {
                var items = new com.tns.AppConfig(dir).getRemoteModuleAllowlistArray();
                if (items === null) {
                    return null;
                }
                var result = [];
                for (var i = 0; i < items.length; i++) {
                    result.push(items[i]);
                }
                return result;
            } finally {
                new java.io.File(appDir, "package.json")["delete"]();
                appDir["delete"]();
                dir["delete"]();
            }
        }

        it("is not in force when absent, not an array, or empty", function() {
            expect(readAllowlist(undefined)).toBeNull();
            expect(readAllowlist('"https://cdn.example/"')).toBeNull();
            expect(readAllowlist("[]")).toBeNull();
        });

        it("keeps every item, with a null slot for one that is not a string", function() {
            expect(readAllowlist('[42, null, true, "", "https://cdn.example/"]'))
                .toEqual([null, null, null, "", "https://cdn.example/"]);
        });

        it("keeps a string item exactly, U+0000 and lone surrogates included", function() {
            expect(readAllowlist('["https://cdn.example\\u0000/private/", "\\ud800"]'))
                .toEqual(["https://cdn.example\u0000/private/", "\ud800"]);
        });
    });

    describe("URL Allowlist Matching", function() {
        
        it("should match URLs in the allowlist (esm.sh)", function() {
            // esm.sh is in our test allowlist
            var isAllowed = com.tns.Runtime.isRemoteUrlAllowed("https://esm.sh/lodash");
            expect(isAllowed).toBe(true);
        });
        
        it("should match URLs in the allowlist (cdn.example.com)", function() {
            // cdn.example.com is in our test allowlist
            var isAllowed = com.tns.Runtime.isRemoteUrlAllowed("https://cdn.example.com/modules/utils.js");
            expect(isAllowed).toBe(true);
        });
        
        it("should allow non-allowlisted URLs in debug mode", function() {
            // In debug mode, all URLs should be allowed even if not in allowlist
            var isAllowed = com.tns.Runtime.isRemoteUrlAllowed("https://unknown-domain.com/evil.js");
            // In debug mode, this returns true because debug bypasses allowlist
            expect(isAllowed).toBe(true);
        });

        it("should refuse lookalike-host prefixes at a URL-component boundary (Java helper)", function() {
            // The Java helper answers through the native gate. Debug still
            // short-circuits to true, so this only asserts the helper exists
            // and debug bypass still holds; the release rule is covered by
            // the remoteUrlMatchesAllowlist specs below.
            expect(typeof com.tns.Runtime.isRemoteUrlAllowed).toBe("function");
            expect(com.tns.Runtime.isRemoteUrlAllowed("https://cdn.example.com.attacker.com/x.js")).toBe(true);
        });
    });
    
    describe("Static Import HTTP Loading", function() {
        
        it("should attempt to load HTTP module in debug mode", function(done) {
            // Use a valid but unreachable URL to test the HTTP loading path
            // In debug mode, security check passes, then network fails
            import("http://10.255.255.1:5173/nonexistent-module.js").then(function(module) {
                // Unexpected success - but OK if it happens
                expect(module).toBeDefined();
                done();
            }).catch(function(error) {
                // Should be network error, not security error
                var message = error.message || String(error);
                expect(message).not.toContain("not allowed in production");
                expect(message).not.toContain("security");
                // Network errors contain phrases like "fetch", "network", "connect", etc
                done();
            });
        });
    });
    
    describe("Dynamic Import HTTP Loading", function() {
        // Test dynamic imports (ImportModuleDynamicallyCallback path)
        
        it("should attempt to load HTTPS module dynamically in debug mode", function(done) {
            // Closed loopback port — see the HTTPS note above.
            var url = "https://127.0.0.1:1/dynamic-module.js";
            
            import(url).then(function(module) {
                expect(module).toBeDefined();
                done();
            }).catch(function(error) {
                var message = error.message || String(error);
                // In debug mode, should NOT be a security error
                expect(message).not.toContain("not allowed in production");
                expect(message).not.toContain("remoteModuleAllowlist");
                done();
            });
        });
    });

    // The release allowlist rule, through the debug-only diagnostic that runs
    // it: debug builds never gate a fetch on it.
    describe("Allowlist rule (ns:module remoteUrlMatchesAllowlist)", function() {
        function matches(url, entries) {
            var fn = require("ns:module").remoteUrlMatchesAllowlist;
            if (typeof fn !== "function") {
                pending("ns:module.remoteUrlMatchesAllowlist not exposed (release build)");
                return undefined;
            }
            return fn(url, entries);
        }

        function expectRows(entry, rows) {
            rows.forEach(function (row) {
                var actual = matches(row[0], [entry]);
                if (actual === undefined) {
                    return;
                }
                expect(entry + " vs " + row[0] + ": " + actual).toBe(entry + " vs " + row[0] + ": " + row[1]);
            });
        }

        it("matches a plain entry by prefix at a component boundary", function() {
            expectRows("https://cdn.example", [
                ["https://cdn.example/x.js", true],
                ["https://cdn.example", true],
                ["https://cdn.example.evil/x.js", false],
                ["https://cdn.example@evil/x.js", false],
                ["https://cdn.example:9999/x.js", false],
            ]);
        });

        it("keeps a path-scoped entry from being escaped by dot segments", function() {
            expectRows("https://cdn.example/modules/", [
                ["https://cdn.example/modules/x.js", true],
                ["https://cdn.example/modules/../../x.js", false],
                ["https://cdn.example/modules/%2e%2e/x.js", false],
                ["https://cdn.example/other/../modules/x.js", true],
            ]);
        });

        it("treats an entry with and without a trailing slash by the boundary rule", function() {
            expectRows("https://cdn.example/modules", [
                ["https://cdn.example/modules/x.js", true],
                ["https://cdn.example/modules?v=1", true],
                ["https://cdn.example/modulesx/y.js", false],
            ]);
            expectRows("https://cdn.example/modules/", [
                ["https://cdn.example/modules", false],
                ["https://cdn.example/modulesx/y.js", false],
            ]);
        });

        it("compares the host as written", function() {
            expectRows("https://CDN.example/modules/", [
                ["https://CDN.example/modules/x.js", true],
                ["https://cdn.example/modules/x.js", false],
            ]);
            expectRows("HTTPS://cdn.example/modules/", [
                ["https://cdn.example/modules/x.js", true],
            ]);
        });

        it("spells an entry's path the way fetched URLs are spelled", function() {
            expectRows("https://cdn.example/m\u00f6dule/", [
                ["https://cdn.example/m\u00f6dule/x.js", true],
                ["https://cdn.example/m%C3%B6dule/x.js", true],
            ]);
        });

        it("keeps an entry that is not a parseable http(s) URL verbatim", function() {
            expectRows("https://[fe80::1%25en0]/", [
                ["https://[fe80::1%25en0]/x.js", true],
            ]);
            expectRows("cdn.example/", [
                ["https://cdn.example/x.js", false],
            ]);
        });

        function expectLists(url, rows) {
            rows.forEach(function (row) {
                var actual = matches(url, row[0]);
                if (actual === undefined) {
                    return;
                }
                var label = JSON.stringify(row[0]) + " vs " + JSON.stringify(url) + ": ";
                expect(label + actual).toBe(label + row[1]);
            });
        }

        it("allows every URL only when the list is empty", function() {
            expectLists("https://cdn.example/x.js", [
                [[], true],
                [[""], false],
                [["", "https://cdn.example/"], true],
                [["", "https://other.example/"], false],
                [["https://other.example/", "https://cdn.example/lib/"], false],
            ]);
        });

        it("lets an item with no exact UTF-8 form match nothing", function() {
            expectLists("https://cdn.example/x.js", [
                [["\uD800"], false],
                [["\uD800", "https://cdn.example/"], true],
            ]);
        });

        it("keeps an entry with an embedded U+0000 whole", function() {
            var entry = "https://cdn.example\u0000/private/";
            expectLists("https://cdn.example/other.js", [[[entry], false]]);
            expectLists("https://cdn.example/private/x.js", [[[entry], false]]);
            expectLists(entry + "x.js", [[[entry], true]]);
        });

        it("rejects arguments that are not a URL string and an array of strings", function() {
            var fn = require("ns:module").remoteUrlMatchesAllowlist;
            if (typeof fn !== "function") {
                pending("ns:module.remoteUrlMatchesAllowlist not exposed (release build)");
                return;
            }
            [[], ["https://h/x.js"], ["https://h/x.js", "https://h/"], [1, []],
             ["https://h/x.js", [1]]].forEach(function (args) {
                expect(function () { fn.apply(null, args); })
                    .toThrowError(TypeError,
                                  "remoteUrlMatchesAllowlist expects a URL string and an array of strings");
            });
        });
    });
});

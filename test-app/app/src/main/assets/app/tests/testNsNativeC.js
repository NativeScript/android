// C libraries in ns:native. The libraries are built for local Debug builds only,
// as the Node-API addons are (NAPI_TEST_SOURCES in the runtime's CMakeLists.txt);
// on any other runtime flavor the suites are skipped. The addon tells which it
// is, so that a library ns:native can't read fails the suites.
var nsNative = require("ns:native");
var interop = require("ns:interop");
var makeCases = require("./generated/nativeCalls");

var calls = nsNative.namespace("ns:native/android/calls");
var sqlite = nsNative.namespace("ns:native/android/sqlite3");
var hasLibraries = true;
try {
    require("napitestmodule");
} catch (e) {
    hasLibraries = false;
}
var describeLibraries = hasLibraries ? describe : xdescribe;

function collectGarbage() {
    gc();
    java.lang.System.gc();
    java.lang.Runtime.getRuntime().runFinalization();
    gc();
}

describeLibraries("ns:native C functions", function () {
    var cases = makeCases(calls, interop, {
        equal: function (actual, expected) {
            // toBe describes what it compares, and would call into native code
            // for it.
            if (Object.is(actual, expected)) {
                expect(true).toBe(true);
            } else {
                expect(String(actual)).toBe("the same as " + String(expected));
            }
        },
        throws: function (body, type, pattern) {
            try {
                body();
            } catch (e) {
                if (type === undefined) {
                    expect(e).toBeUndefined();
                } else {
                    expect(e instanceof type).toBe(true);
                    expect(e.message).toMatch(pattern || /./);
                }
                return;
            }
            fail("expected an exception");
        },
        gc: collectGarbage,
        resolve: function (name) {
            return nsNative.resolve("ns:native/android/calls/" + name);
        },
    });
    Object.keys(cases).forEach(function (name) {
        it(name, function () {
            return cases[name]();
        });
    });
});

// Part of the platform, so there on every runtime flavor.
describe("ns:native C library of the NDK", function () {
    var log = nsNative.namespace("ns:native/android/liblog");

    it("is declared by its name alone", function () {
        expect(log.android_LogPriority).toBeDefined();
        expect(log.ANDROID_LOG_INFO).toBe(android.util.Log.INFO);
        expect(log.__android_log_write(log.ANDROID_LOG_INFO, "ns:native", "hello from C")).toBeGreaterThan(0);
    });

    it("exports what its headers declare and nothing more", function () {
        // Since API 30: the metadata lists it, and an older device's .so lacks it.
        expect(typeof log.__android_log_is_loggable).toBe(
            android.os.Build.VERSION.SDK_INT >= 30 ? "function" : "undefined");
        expect(log.getpid).toBeUndefined();
    });

    it("is not there unless it is declared", function () {
        expect(nsNative.namespace("ns:native/android/libvulkan").vkCreateInstance).toBeUndefined();
    });
});

// Compiled by the app's build, so there on every runtime flavor too.
describe("ns:native C library compiled from its sources", function () {
    var compiled = nsNative.namespace("ns:native/android/compiled");

    it("has the functions of each of its files", function () {
        expect(compiled.compiled_twice(21)).toBe(42);
    });

    it("is compiled with the defines its metadata was read with", function () {
        var info = compiled.compiled_describe(64);
        expect(info.answer).toBe(42);
        expect(interop.stringFromCString(info.name)).toBe("compiled");
        expect(info.root).toBe(4);
    });

    it("can use the libraries of the NDK", function () {
        expect(compiled.compiled_log("hello from compiled C")).toBeGreaterThan(0);
    });

    it("has no path of the computer that built it", function () {
        expect(interop.stringFromCString(compiled.compiled_file())).toBe("sources/compiled.c");
    });
});

describeLibraries("ns:native C libraries", function () {
    it("are reachable through ns:native only", function () {
        ["echo_int32", "counter", "color", "CALLS_VERSION", "point", "sqlite3_open", "SQLITE_OK", "calls", "sqlite3"]
            .forEach(function (name) {
                expect(name in globalThis).toBe(false);
            });
    });

    it("resolve by specifier to what the namespace has", function () {
        expect(nsNative.resolve("ns:native/android/calls/echo_int32") === calls.echo_int32).toBe(true);
        expect(nsNative.resolve("ns:native/android/calls/color")).toBe(calls.color);
        expect(nsNative.tryResolve("ns:native/android/calls/nothing")).toBeUndefined();
        expect(nsNative.tryResolve("ns:native/android/calls/color.RED")).toBeUndefined();
        expect(function () {
            nsNative.resolve("ns:native/android/calls/nothing");
        }).toThrowError("'nothing' from 'ns:native/android/calls' is not declared in its headers");
    });

    it("are the same namespace under shared", async function () {
        expect(nsNative.namespace("ns:native/shared/calls") === calls).toBe(true);
        expect(require("ns:native/shared/calls") === calls).toBe(true);
        expect((await import("ns:native/shared/calls")).default === calls).toBe(true);
        expect(nsNative.resolve("ns:native/shared/calls/echo_int32") === calls.echo_int32).toBe(true);
        expect(nsNative.resolve("ns:native/shared/calls/color")).toBe(calls.color);
    });

    it("are not found under another platform's name", function () {
        expect(nsNative.namespace("ns:native/ios/calls").echo_int32).toBeUndefined();
    });

    it("are read-only", function () {
        "use strict";
        ["echo_int32", "counter", "nothing"].forEach(function (name) {
            expect(function () { calls[name] = 1; }).toThrowError(TypeError);
        });
        ["echo_int32", "counter"].forEach(function (name) {
            expect(function () { delete calls[name]; }).toThrowError(TypeError);
        });
        expect("counter" in calls).toBe(true);
    });

    it("are ES modules with a default export", async function () {
        var module = await import("ns:native/android/calls");
        expect(module.default === calls).toBe(true);
        expect(Object.keys(module)).toEqual(["default"]);
    });

    it("can be called by Java, and call it, in the middle of a call", function () {
        var seen = [];
        var error = new Error("through C and Java");
        var run = function (body) {
            new java.lang.Runnable({ run: body }).run();
        };
        expect(calls.apply(function (a, b) {
            run(function () {
                seen.push(calls.apply(function (c, d) { return c * d; }, a, b));
            });
            return seen[0] + 1;
        }, 6, 7)).toBe(43);
        var caught;
        try {
            calls.apply(function () {
                new java.util.ArrayList().get(5);
            }, 0, 0);
        } catch (e) {
            caught = e;
        }
        expect(caught.nativeException instanceof java.lang.IndexOutOfBoundsException).toBe(true);
        caught = undefined;
        try {
            calls.apply(function () { throw error; }, 0, 0);
        } catch (e) {
            caught = e;
        }
        expect(caught).toBe(error);
    });

    it("leave native memory to a Java wrapper that holds a Pointer", function (done) {
        // Every wrapper lifetime mode keeps the properties of an extended class's
        // instances.
        var Holder = java.lang.Object.extend({ holdsNativeMemory: true });
        var holder = new Holder();
        var list = new java.util.ArrayList();
        list.add(holder);
        (function () {
            var memory = interop.alloc(1024);
            new interop.Reference(interop.types.int32, memory).value = 1234;
            holder.memory = memory;
        })();
        holder = null;
        setTimeout(function () {
            collectGarbage();
            for (var i = 0; i < 100; i++) {
                calls.fill(interop.alloc(1024), 255, 1024);
            }
            collectGarbage();
            expect(interop.types.int32(list.get(0).memory)).toBe(1234);
            done();
        }, 0);
    });

    it("work in a worker, and outlive it", function (done) {
        var worker = new Worker("./nsNativeCWorker.js");
        worker.onerror = function (event) {
            worker.terminate();
            fail("worker error: " + event.message);
            done();
        };
        worker.onmessage = function (event) {
            expect(event.data).toEqual({ sum: 5, counted: 3, version: "1.2.3", isGlobal: false });
            worker.terminate();
            // The worker's listener is still registered with the library.
            setTimeout(function () {
                calls.fire(1);
                calls.fire_on_thread(2);
                calls.set_listener(null);
                expect(calls.echo_int32(5)).toBe(5);
                done();
            }, 300);
        };
    });
});

describeLibraries("ns:native/android/sqlite3", function () {
    var Reference = interop.Reference;
    var text = function (reference) {
        return reference === null ? null : interop.stringFromCString(reference);
    };
    // SQLITE_TRANSIENT: SQLite copies the value before the call returns.
    var TRANSIENT = new interop.Pointer(-1);
    var db;

    function check(result) {
        if (result !== sqlite.SQLITE_OK) {
            throw new Error(result + ": " + text(sqlite.sqlite3_errmsg(db)));
        }
    }

    function open(path) {
        var out = new Reference();
        check(sqlite.sqlite3_open(path, out));
        return out.value;
    }

    function execute(sql) {
        check(sqlite.sqlite3_exec(db, sql, null, null, null));
    }

    function query(sql) {
        var rows = [];
        check(sqlite.sqlite3_exec(db, sql, function (context, count, values, names) {
            var row = {};
            for (var i = 0; i < count; i++) {
                row[text(names[i])] = text(values[i]);
            }
            rows.push(row);
            return 0;
        }, null, null));
        return rows;
    }

    function prepare(sql) {
        var out = new Reference();
        check(sqlite.sqlite3_prepare_v2(db, sql, -1, out, null));
        return out.value;
    }

    beforeEach(function () {
        db = open(":memory:");
    });

    afterEach(function () {
        expect(sqlite.sqlite3_close(db)).toBe(sqlite.SQLITE_OK);
    });

    it("is the library its headers describe", function () {
        expect(text(sqlite.sqlite3_libversion())).toBe(sqlite.SQLITE_VERSION);
        expect(sqlite.sqlite3_libversion_number()).toBe(sqlite.SQLITE_VERSION_NUMBER);
        expect(text(sqlite.sqlite3_sourceid())).toBe(sqlite.SQLITE_SOURCE_ID);
    });

    it("runs statements and hands rows to a function", function () {
        execute("CREATE TABLE people (name TEXT, age INTEGER); INSERT INTO people VALUES ('Zoë', 41), ('Sam 😀', NULL)");
        expect(query("SELECT name, age FROM people ORDER BY rowid")).toEqual([
            { name: "Zoë", age: "41" }, { name: "Sam 😀", age: null }]);
    });

    it("reads a struct SQLite owns", function () {
        var vfs = sqlite.sqlite3_vfs_find(null).value;
        expect(vfs instanceof sqlite.sqlite3_vfs).toBe(true);
        expect(text(vfs.zName)).toBe("unix");
        expect(vfs.mxPathname).toBeGreaterThan(100);
        expect(vfs.szOsFile).toBeGreaterThan(0);
    });

    it("reads a table that JS implements", function () {
        var words = ["one", "two", "three"];
        var callbacks = [];
        function callback(body) {
            var reference = new interop.FunctionReference(body);
            callbacks.push(reference);
            return reference;
        }
        // What SQLite holds a pointer to until the matching xDisconnect or xClose.
        var tables = [];
        var cursors = [];
        var rowOf = function (cursor) {
            return cursors.find(function (candidate) {
                return interop.handleof(candidate.memory) === interop.handleof(cursor);
            });
        };
        var module = new sqlite.sqlite3_module({
            xConnect: callback(function (database, aux, count, args, table, error) {
                tables.push(new sqlite.sqlite3_vtab());
                table.value = tables[tables.length - 1];
                return sqlite.sqlite3_declare_vtab(database, "CREATE TABLE x(word TEXT, length INTEGER)");
            }),
            xBestIndex: callback(function (table, info) {
                info.value.estimatedCost = words.length;
                return sqlite.SQLITE_OK;
            }),
            xDisconnect: callback(function () {
                tables.pop();
                return sqlite.SQLITE_OK;
            }),
            xOpen: callback(function (table, cursor) {
                var memory = new sqlite.sqlite3_vtab_cursor();
                cursors.push({ memory: memory, row: 0 });
                cursor.value = memory;
                return sqlite.SQLITE_OK;
            }),
            xClose: callback(function (cursor) {
                cursors.splice(cursors.indexOf(rowOf(cursor)), 1);
                return sqlite.SQLITE_OK;
            }),
            xFilter: callback(function (cursor) {
                rowOf(cursor).row = 0;
                return sqlite.SQLITE_OK;
            }),
            xNext: callback(function (cursor) {
                rowOf(cursor).row++;
                return sqlite.SQLITE_OK;
            }),
            xEof: callback(function (cursor) {
                return rowOf(cursor).row >= words.length;
            }),
            xColumn: callback(function (cursor, context, column) {
                var word = words[rowOf(cursor).row];
                if (column === 0) {
                    sqlite.sqlite3_result_text(context, word, -1, TRANSIENT);
                } else {
                    sqlite.sqlite3_result_int(context, word.length);
                }
                return sqlite.SQLITE_OK;
            }),
            xRowid: callback(function (cursor, id) {
                id.value = rowOf(cursor).row;
                return sqlite.SQLITE_OK;
            }),
        });
        check(sqlite.sqlite3_create_module(db, "words", module, null));
        collectGarbage();
        expect(query("SELECT word, length FROM words WHERE length > 3 OR word = 'one' ORDER BY word")).toEqual([
            { word: "one", length: "3" }, { word: "three", length: "5" }]);
        expect(query("SELECT count(*) AS n FROM words AS a JOIN words AS b")).toEqual([{ n: "9" }]);
        expect(cursors.length).toBe(0);
        expect(tables.length).toBe(1);
        check(sqlite.sqlite3_close(db));
        expect(tables.length).toBe(0);
        // `module` has to be reachable until here.
        expect(module.xEof).not.toBeNull();
        db = open(":memory:");
    });

    it("binds and reads every type", function () {
        execute("CREATE TABLE t (a, b, c, d, e)");
        var insert = prepare("INSERT INTO t VALUES (?, ?, ?, ?, ?)");
        check(sqlite.sqlite3_bind_int64(insert, 1, 9007199254740993n));
        check(sqlite.sqlite3_bind_double(insert, 2, 0.1));
        check(sqlite.sqlite3_bind_text(insert, 3, "héllo", -1, TRANSIENT));
        check(sqlite.sqlite3_bind_blob(insert, 4, new Uint8Array([1, 0, 255]), 3, TRANSIENT));
        check(sqlite.sqlite3_bind_null(insert, 5));
        expect(sqlite.sqlite3_step(insert)).toBe(sqlite.SQLITE_DONE);
        check(sqlite.sqlite3_finalize(insert));

        var select = prepare("SELECT * FROM t");
        expect(sqlite.sqlite3_step(select)).toBe(sqlite.SQLITE_ROW);
        expect(sqlite.sqlite3_column_count(select)).toBe(5);
        expect(sqlite.sqlite3_column_int64(select, 0) === 9007199254740993n).toBe(true);
        expect(sqlite.sqlite3_column_double(select, 1)).toBe(0.1);
        expect(text(sqlite.sqlite3_column_text(select, 2))).toBe("héllo");
        var blob = new Reference(interop.types.uint8, sqlite.sqlite3_column_blob(select, 3));
        expect(sqlite.sqlite3_column_bytes(select, 3)).toBe(3);
        expect([blob[0], blob[1], blob[2]]).toEqual([1, 0, 255]);
        expect(sqlite.sqlite3_column_type(select, 4)).toBe(sqlite.SQLITE_NULL);
        expect(sqlite.sqlite3_column_text(select, 4)).toBe(null);
        expect(sqlite.sqlite3_step(select)).toBe(sqlite.SQLITE_DONE);
        check(sqlite.sqlite3_finalize(select));
    });

    it("reports errors", function () {
        var message = new Reference();
        expect(sqlite.sqlite3_exec(db, "SELECT nonsense", null, null, message)).toBe(sqlite.SQLITE_ERROR);
        expect(text(message.value)).toBe("no such column: nonsense");
        sqlite.sqlite3_free(message.value);
        expect(function () { execute("SELEC"); }).toThrowError(/syntax error/);
    });

    it("stops at what a row's function throws", function () {
        var error = new Error("enough");
        var rows = 0;
        var caught;
        try {
            sqlite.sqlite3_exec(db, "VALUES (1), (2), (3)", function () {
                rows++;
                throw error;
            }, null, null);
        } catch (e) {
            caught = e;
        }
        expect(caught).toBe(error);
        expect(rows).toBe(1);
        // The connection is still usable.
        expect(query("SELECT 1 AS one")).toEqual([{ one: "1" }]);
    });

    it("calls a function JS registers", function () {
        var reverse = new interop.FunctionReference(function (context, count, values) {
            var value = text(sqlite.sqlite3_value_text(values[0]));
            sqlite.sqlite3_result_text(context, value.split("").reverse().join(""), -1, TRANSIENT);
        });
        check(sqlite.sqlite3_create_function(db, "js_reverse", 1, sqlite.SQLITE_UTF8, null, reverse, null, null));
        collectGarbage();
        expect(query("SELECT js_reverse(column1) AS r FROM (VALUES ('abc'), ('xyz'))")).toEqual([
            { r: "cba" }, { r: "zyx" }]);
        check(sqlite.sqlite3_create_function(db, "js_reverse", 1, sqlite.SQLITE_UTF8, null, null, null, null));
        expect(typeof reverse).toBe("function");
    });

    it("stays apart from another SQLite in the app", function () {
        var other = nsNative.namespace("ns:native/android/UnthreadedSQLite");
        // Asked through SQL as well, so that each library is seen calling itself.
        var threadsafe = function (library) {
            var out = new Reference();
            expect(library.sqlite3_open(":memory:", out)).toBe(library.SQLITE_OK);
            var connection = out.value;
            var answer;
            library.sqlite3_exec(connection, "SELECT sqlite_compileoption_used('THREADSAFE=0')",
                function (context, count, values) {
                    answer = text(values[0]);
                    return 0;
                }, null, null);
            expect(library.sqlite3_close(connection)).toBe(library.SQLITE_OK);
            return [library.sqlite3_threadsafe(), answer];
        };
        expect(threadsafe(sqlite)).toEqual([1, "0"]);
        expect(threadsafe(other)).toEqual([0, "1"]);
    });

    it("keeps a database in a file", function () {
        var file = new java.io.File(__dirname, "ns-native-c.db");
        file.delete();
        var memory = db;
        try {
            db = open(file.getAbsolutePath());
            execute("CREATE TABLE t (a); INSERT INTO t VALUES (42)");
            expect(sqlite.sqlite3_close(db)).toBe(sqlite.SQLITE_OK);
            db = open(file.getAbsolutePath());
            expect(query("SELECT a FROM t")).toEqual([{ a: "42" }]);
            expect(sqlite.sqlite3_close(db)).toBe(sqlite.SQLITE_OK);
            expect(file.exists()).toBe(true);
        } finally {
            db = memory;
            file.delete();
        }
    });
});

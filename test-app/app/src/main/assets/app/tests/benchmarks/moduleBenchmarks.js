// Module loader rows for the JniBench harness: import() of cached modules
// through each specifier form, and links of a fresh module whose 20 static
// imports are cached. Async, so each row awaits every import.

function rows(appRoot) {
    var leafPath = appRoot + "/tests/benchmarks/modbench/leaf.mjs";
    var hubSeq = 0;
    return [
        ["module.import() cached relative", 2000, function () { return import("./modbench/leaf.mjs"); }],
        ["module.import() cached bare mapped", 2000, function () { return import("ns-modbench-leaf"); }],
        ["module.import() cached app-relative", 2000, function () { return import("~/tests/benchmarks/modbench/leaf.mjs"); }],
        ["module.import() cached absolute path", 2000, function () { return import(leafPath); }],
        ["module.import() cached file URL", 2000, function () { return import("file://" + leafPath); }],
        ["module.import() fresh hub, 20 cached static imports", 200, function () {
            return import("./modbench/hub.mjs?i=" + (hubSeq++));
        }]
    ];
}

exports.run = function (report, skipped, rounds, scale, done) {
    // The runtime's own spelling of the app root; getFilesDir() may spell it
    // through another mount (/data/user/0 for /data/data).
    var appRoot = __dirname.slice(0, __dirname.length - "/tests/benchmarks".length);
    require("ns:module").configureLoader({ importMap: { imports: { "ns-modbench-leaf": "~/tests/benchmarks/modbench/leaf.mjs" } } });
    var list = rows(appRoot).filter(function (row) { return !skipped(row[0]); });
    var results = [];
    function loop(body, n) {
        var i = 0;
        return new Promise(function (resolve, reject) {
            function step() {
                if (i >= n) { resolve(); return; }
                i++;
                body().then(step, reject);
            }
            step();
        });
    }
    function runRow(index) {
        if (index >= list.length) { done(results); return; }
        var row = list[index];
        var n = row[1] * scale;
        var samples = [];
        var r = 0;
        loop(row[2], Math.max(200, n >> 2)).then(function round() {
            if (r >= rounds) {
                results.push(report(row[0], samples, null, n * rounds));
                setTimeout(function () { runRow(index + 1); }, 50);
                return;
            }
            r++;
            var start = performance.now();
            return loop(row[2], n).then(function () {
                samples.push(((performance.now() - start) * 1e6) / n);
                return round();
            });
        }).catch(function (e) {
            console.log("JNIBENCH_ERROR " + row[0] + ": " + e);
            runRow(index + 1);
        });
    }
    runRow(0);
};

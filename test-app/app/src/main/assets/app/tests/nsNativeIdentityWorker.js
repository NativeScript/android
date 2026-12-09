// Touches every entry through its namespace before the global, so the
// namespace path is the one that first creates each value in this runtime,
// extras (Symbol.hasInstance, JSONObject.from) included.
var nsNative = require("ns:native");
var view = nsNative.namespace("ns:native/android/android.view");

var mismatches = [];
function check(name, viaNamespace, viaGlobal) {
    if (viaNamespace !== viaGlobal) {
        mismatches.push(name);
    }
}
var View = view.View;
var Runnable = nsNative.namespace("ns:native/android/java.lang").Runnable;
var JSONObject = nsNative.resolve("ns:native/android/org.json/JSONObject");
var onClick = nsNative.resolve("ns:native/android/android.view/View.OnClickListener");
check("View", View, android.view.View);
check("Runnable", Runnable, java.lang.Runnable);
check("JSONObject", JSONObject, org.json.JSONObject);
check("View.OnClickListener", onClick, android.view.View.OnClickListener);
check("require", require("ns:native/android/android.view"), view);

var runnable = new java.lang.Runnable({ run: function () {} });
var thread = new java.lang.Thread();

self.postMessage({
    mismatches: mismatches,
    missIsUndefined: view.NoSuchClass === undefined,
    runnableInstanceOf: runnable instanceof Runnable && !(thread.getName() instanceof Runnable) &&
        new java.lang.Thread(runnable) instanceof java.lang.Thread,
    viewInstanceOf: !(runnable instanceof View),
    jsonFrom: String(JSONObject.from({ a: 1 })),
});

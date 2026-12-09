var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var nsNative = require("ns:native");
var ns_native_1 = require("ns:native");
var view = require("ns:native/android/android.view");
var viewDefault = __importDefault(require("ns:native/android/android.view"));
var { tryResolve } = require("ns:native");

exports.required = view.View.extend({ rawCjsRequire: function () { } });
exports.sequence = (0, ns_native_1.namespace)("ns:native/android/android.view").View.extend({ rawCjsSequence: function () { } });
exports.importDefault = viewDefault.default.ViewGroup.extend({ rawCjsImportDefault: function () { } });
exports.listed = nsNative.namespace("ns:native/android/android.view").View.extend({
    interfaces: [nsNative.namespace("ns:native/android/java.lang").Runnable],
    rawCjsListed: function () { }
});
// tryResolve() is for types the app may lack.
var Optional = tryResolve("ns:native/android/com.example.optional/Optional");
exports.optional = Optional.extend({ rawCjsOptional: function () { } });
exports.named = view.View.extend("org.example.RawCjsNamed", { rawCjsNamed: function () { } });

var nsNative = require("ns:native");
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var spread = {};

exports.valid = nsNative.namespace("ns:native/android/android.view").View.extend({ formsValid: function () { } });

// Splits of a type's name the runtime does not find: it looks a type up only in its own package.
exports.subpackage = nsNative.namespace("ns:native/android/android").view.View.extend({ warnSubpackage: function () { } });
exports.splitResolve = nsNative.resolve("ns:native/android/android/view.View").extend({ warnSplitResolve: function () { } });
exports.classAsNamespace = new (nsNative.namespace("ns:native/android/android.view.View").OnClickListener)({ warnClassAsNamespace: function () { } });
exports.splitInterface = android.view.View.extend({
    interfaces: [nsNative.namespace("ns:native/android/android").view.View.OnClickListener],
    warnSplitInterface: function () { }
});
exports.importDefaultFunctions = __importDefault(require("ns:native")).namespace("ns:native/android/android.view").View.extend({ warnImportDefaultFunctions: function () { } });
exports.badPackage = nsNative.namespace("ns:native/android/android-view").View.extend({ warnBadPackage: function () { } });

// Malformed call sites are warned about, never a parser error.
exports.noArguments = new (nsNative.resolve("ns:native/android/android.view/View.OnClickListener"))();
exports.badName = nsNative.namespace("ns:native/android/android.view").View.extend("not a name!", { warnBadName: function () { } });

// A type the app may lack, in a package it has.
exports.future = nsNative.tryResolve("ns:native/android/android.view/FutureView").extend({ futureView: function () { } });

// Chains rooted at a local binding are JavaScript values, whatever their names.
exports.localRoot = (function (android) {
    return android.view.View.extend({ ...spread, localRootSpread: function () { } });
})(globalThis);
exports.localClass = (function (android) {
    return class LocalRootClass extends android.view.View { };
})(globalThis);

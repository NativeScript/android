var nsNative = require("ns:native");
var nsFunction = nsNative.namespace;
var VAR_SPECIFIER = "ns:native/android/android.view";
const pkg = "android.view";
var memberName = "View";
var spread = {};

exports.varSpecifier = nsNative.namespace(VAR_SPECIFIER).View.extend({ warnVarSpecifier: function () { } });
exports.concatenated = nsNative.namespace("ns:native/android/" + pkg).View.extend({ warnConcatenated: function () { } });
exports.template = nsFunction(`ns:native/android/${pkg}`).View.extend({ warnTemplate: function () { } });
exports.required = require("ns:native/android/" + pkg).View.extend({ warnRequire: function () { } });
exports.computed = nsNative.namespace("ns:native/android/android.view")[memberName].extend({ warnComputed: function () { } });
let reassigned = nsNative.namespace("ns:native/android/android.view");
reassigned = null;
exports.reassigned = reassigned.View.extend({ warnReassigned: function () { } });
exports.missing = nsNative.namespace("ns:native/android/android.view").NoSuchView.extend({ warnMissing: function () { } });
var MissingListener = nsNative.resolve("ns:native/android/android.view/View.NoSuchListener");
exports.missingInterface = new MissingListener({ warnMissingInterface: function () { } });
exports.spread = nsNative.namespace("ns:native/android/android.view").View.extend({ ...spread, warnSpread: function () { } });
exports.unresolvedInterface = nsNative.namespace("ns:native/android/android.view").View.extend({
    interfaces: [nsNative.namespace(VAR_SPECIFIER).View.OnClickListener],
    warnUnresolvedInterface: function () { }
});
exports.classSyntax = class WarnClassSyntax extends nsNative.namespace("ns:native/android/android.view").View { };
exports.notUsedForABinding = nsNative.tryResolve(VAR_SPECIFIER + "/View");

// Nothing to bind on Android.
exports.ios = nsNative.namespace("ns:native/ios/UIKit").UIView.extend({ foreignPlatform: function () { } });
exports.shared = nsNative.namespace("ns:native/shared/sqlite3").Database.extend({ foreignShared: function () { } });
exports.instance = new (nsNative.namespace("ns:native/android/android.view").View)();

// Global chains.
exports.globalTypo = android.view.Viewz.extend({ warnGlobalTypo: function () { } });
exports.globalSpread = android.view.View.extend({ ...spread, warnGlobalSpread: function () { } });
exports.globalFinal = android.widget.FinalWidget.extend({ warnGlobalFinal: function () { } });
exports.globalClassSyntax = class WarnGlobalClassSyntax extends android.view.View { };
exports.namedUnknownBase = SomeObject.extend("org.example.WarnNamedUnknownBase", { warnNamedUnknownBase: function () { } });

// JavaScript objects with an extend method.
exports.jsExtend = jQuery.fn.extend({ ...spread, notJava: function () { } });
exports.jsDotted = Backbone.Model.extend({ notJavaEither: function () { } });
exports.jsClass = class NotJava extends React.Component { };

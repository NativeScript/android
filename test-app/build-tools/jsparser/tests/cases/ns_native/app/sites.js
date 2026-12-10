var nsNative = require("ns:native");
var nsFunction = nsNative.namespace;
var VAR_SPECIFIER = "ns:native/android/android.view";
const pkg = "android.view";
var memberName = "View";
var spread = {};

// A class on the classpath the generator cannot prebuild a class of.
exports.spread = nsNative.namespace("ns:native/android/android.view").View.extend({ ...spread, reportedSpread: function () { } });
exports.classSyntax = class ReportedClassSyntax extends nsNative.namespace("ns:native/android/android.view").View { };
exports.globalSpread = android.view.View.extend({ ...spread, reportedGlobalSpread: function () { } });
exports.globalFinal = android.widget.FinalWidget.extend({ reportedGlobalFinal: function () { } });
exports.globalClassSyntax = class ReportedGlobalClassSyntax extends android.view.View { };
exports.namedSpread = nsNative.namespace("ns:native/android/android.view").View.extend("org.example.ReportedNamedSpread", { ...spread, reportedNamedSpread: function () { } });
exports.globalNamedSpread = android.view.View.extend("org.example.ReportedGlobalNamedSpread", { ...spread, reportedGlobalNamedSpread: function () { } });
exports.named = nsNative.namespace("ns:native/android/android.view").View.extend("org.example.BoundNamed", { boundNamed: function () { } });
var ReportedNamedTs = (function (_super) {
    __extends(ReportedNamedTs, _super);
    function ReportedNamedTs() {
        return _super.apply(this, arguments) || this;
    }
    ReportedNamedTs.prototype.reportedNamedTs = function () { };
    ReportedNamedTs.prototype[memberName] = function () { };
    return ReportedNamedTs;
}(android.view.View));
ReportedNamedTs = __decorate([
    JavaProxy("org.example.ReportedNamedTs")
], ReportedNamedTs);
exports.namedTs = ReportedNamedTs;

// Types it cannot name, or that are not on its classpath: the runtime's to report.
exports.varSpecifier = nsNative.namespace(VAR_SPECIFIER).View.extend({ silentVarSpecifier: function () { } });
exports.concatenated = nsNative.namespace("ns:native/android/" + pkg).View.extend({ silentConcatenated: function () { } });
exports.template = nsFunction(`ns:native/android/${pkg}`).View.extend({ silentTemplate: function () { } });
exports.required = require("ns:native/android/" + pkg).View.extend({ silentRequire: function () { } });
exports.computed = nsNative.namespace("ns:native/android/android.view")[memberName].extend({ silentComputed: function () { } });
let reassigned = nsNative.namespace("ns:native/android/android.view");
reassigned = null;
exports.reassigned = reassigned.View.extend({ silentReassigned: function () { } });
exports.missing = nsNative.namespace("ns:native/android/android.view").NoSuchView.extend({ silentMissing: function () { } });
var MissingListener = nsNative.resolve("ns:native/android/android.view/View.NoSuchListener");
exports.missingInterface = new MissingListener({ silentMissingInterface: function () { } });
exports.unresolvedInterface = nsNative.namespace("ns:native/android/android.view").View.extend({
    interfaces: [nsNative.namespace(VAR_SPECIFIER).View.OnClickListener],
    silentUnresolvedInterface: function () { }
});
exports.globalTypo = android.view.Viewz.extend({ silentGlobalTypo: function () { } });
exports.namedUnknownBase = SomeObject.extend("org.example.SilentNamedUnknownBase", { silentNamedUnknownBase: function () { } });

// Malformed ns:native call sites are the runtime's to reject, never a parser error.
exports.noArguments = new (nsNative.resolve("ns:native/android/android.view/View.OnClickListener"))();
exports.badName = nsNative.namespace("ns:native/android/android.view").View.extend("not a name!", { silentBadName: function () { } });
exports.stillBound = nsNative.namespace("ns:native/android/android.view").View.extend({ boundBesideMalformedSites: function () { } });

// JavaScript objects with an extend method, and chains rooted at a local binding.
exports.jsExtend = jQuery.fn.extend({ ...spread, notJava: function () { } });
exports.jsDotted = Backbone.Model.extend({ notJavaEither: function () { } });
exports.jsClass = class NotJava extends React.Component { };
exports.localRoot = (function (android) {
    return android.view.View.extend({ ...spread, localRootSpread: function () { } });
})(globalThis);
exports.localClass = (function (android) {
    return class LocalRootClass extends android.view.View { };
})(globalThis);

// Nothing to bind on Android.
exports.ios = nsNative.namespace("ns:native/ios/UIKit").UIView.extend({ foreignPlatform: function () { } });
exports.shared = nsNative.namespace("ns:native/shared/sqlite3").Database.extend({ foreignShared: function () { } });
exports.instance = new (nsNative.namespace("ns:native/android/android.view").View)();

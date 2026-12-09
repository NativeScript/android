var nsNative = require("ns:native");
var view = nsNative.namespace("ns:native/android/android.view");
var Button = nsNative.resolve("ns:native/android/android.widget/Button");
var Runnable = nsNative.resolve("ns:native/android/java.lang/Runnable");
var os = require("ns:native/android/android.os");
var EqClass = (function (_super) {
    __extends(EqClass, _super);
    function EqClass() {
        return _super !== null && _super.apply(this, arguments) || this;
    }
    EqClass.prototype.onDraw = function () { };
    return EqClass;
}(view.View));
exports.extend = view.ViewGroup.extend({ onLayout: function () { }, eqExtend: function () { } });
exports.interfaces = Button.extend({ interfaces: [view.View.OnClickListener, Runnable], onClick: function () { }, run: function () { } });
exports.nested = new view.View.OnLongClickListener({ onLongClick: function () { return true; } });
exports.handler = new os.Handler.Callback({ handleMessage: function () { return true; } });

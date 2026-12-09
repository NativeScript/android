var EqClass = (function (_super) {
    __extends(EqClass, _super);
    function EqClass() {
        return _super !== null && _super.apply(this, arguments) || this;
    }
    EqClass.prototype.onDraw = function () { };
    return EqClass;
}(android.view.View));
exports.extend = android.view.ViewGroup.extend({ onLayout: function () { }, eqExtend: function () { } });
exports.interfaces = android.widget.Button.extend({ interfaces: [android.view.View.OnClickListener, java.lang.Runnable], onClick: function () { }, run: function () { } });
exports.nested = new android.view.View.OnLongClickListener({ onLongClick: function () { return true; } });
exports.handler = new android.os.Handler.Callback({ handleMessage: function () { return true; } });

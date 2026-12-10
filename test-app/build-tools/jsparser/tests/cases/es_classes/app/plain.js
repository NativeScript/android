var interop = require("ns:interop");
var NC = interop.NativeClass;
exports.anonymous = NC()(class extends android.view.View {
    plainAnonymousDraw() { }
    get accessorNotBound() { return 1; }
    fieldNotBound = function () { };
    static staticNotBound() { }
});
exports.global = NativeClass(class GlobalView extends android.view.View {
    constructor /* the position V8 reports */
        (o) { super(o); }
    globalDraw() { }
});
exports.listener = NativeClass()(class extends android.view.View.OnClickListener {
    onClick(view) { }
});
@NativeClass({ name: "com.example.SyntaxNamed" })
class SyntaxNamed extends android.view.View {
    syntaxNamedDraw() { }
}

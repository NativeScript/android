var NativeClass = require("ns:interop").NativeClass;
class Undecorated extends android.view.View {
    undecoratedDraw() { }
}
var StaticInterfaces = NativeClass()(class extends android.view.View {
    static interfaces = [android.view.View.OnClickListener];
    staticInterfacesDraw() { }
});
var DynamicName = NativeClass({ name: computeName() })(class extends android.view.View {
    dynamicNameDraw() { }
});
var Computed = NativeClass()(class extends android.view.View {
    ["computed" + 1]() { }
    computedDraw() { }
});
var NamedComputed = NativeClass({ name: "com.example.NamedComputed" })(class extends android.view.View {
    ["computed" + 2]() { }
    namedComputedDraw() { }
});
var WithInit = NativeClass()(class extends android.view.View {
    init() { }
});
var Parent = NativeClass()(class extends android.view.View { parentDraw() { } });
var Child = NativeClass()(class extends Parent {
    childDraw() { }
});
var UnknownInterface = NativeClass({ android: { interfaces: [someInterface] } })(class extends android.view.View {
    unknownInterfaceDraw() { }
});
var TopLevelInterfaces = NativeClass({ interfaces: [android.view.View.OnClickListener] })(class extends android.view.View {
    topLevelDraw() { }
});
function computeName() { return "com.example.Dynamic"; }

var NativeClass = require("ns:interop").NativeClass;
var external = require("./external");
const FIRST = [android.view.View.OnClickListener, android.view.View.OnLongClickListener];
const SECOND = [android.view.View.OnLongClickListener, android.view.View.OnHoverListener];
var SpreadLists = NativeClass({ name: "com.example.SpreadLists", android: { interfaces: [...FIRST, ...SECOND] } })(class extends android.view.View {
    spreadListsDraw() { }
});
const NESTED = [...FIRST];
var OUTER = [...NESTED, android.view.View.OnHoverListener];
var NestedSpread = NativeClass({ name: "com.example.NestedSpread", android: { interfaces: OUTER } })(class extends android.view.View {
    nestedSpreadDraw() { }
});
class StaticSpread extends android.view.View {
    static interfaces = [...SECOND];
    staticSpreadDraw() { }
}
NativeClass({ name: "com.example.StaticSpread" })(StaticSpread);
var LegacySpread = android.view.View.extend("com.example.LegacySpread", {
    interfaces: [...FIRST],
    legacySpreadDraw: function () { }
});
var AnonymousSpread = NativeClass({ android: { interfaces: [...SECOND] } })(class extends android.view.View {
    anonymousSpreadDraw() { }
});
const BASE_OPTIONS = { name: "com.example.SpreadOptions" };
const BASE_ANDROID = { interfaces: [...FIRST] };
const NESTED_OPTIONS = { ...BASE_OPTIONS, android: { ...BASE_ANDROID } };
var SpreadOptions = NativeClass({ ...NESTED_OPTIONS })(class extends android.view.View {
    spreadOptionsDraw() { }
});
var OverriddenSpread = NativeClass({ ...BASE_OPTIONS, name: "com.example.OverriddenSpread", android: { ...BASE_ANDROID, interfaces: SECOND } })(class extends android.view.View {
    overriddenSpreadDraw() { }
});
const LATER_NAME = { name: "com.example.FromSpread" };
var OverridingSpread = NativeClass({ name: "com.example.Overridden", ...LATER_NAME })(class extends android.view.View {
    overridingSpreadDraw() { }
});

// Not prebuilt: a spread of something the file does not define as a constant list or object.
var ImportedSpread = NativeClass({ name: "com.example.ImportedSpread", android: { interfaces: [...external.INTERFACES] } })(class extends android.view.View {
    importedSpreadDraw() { }
});
let reassigned = [android.view.View.OnClickListener];
reassigned = [];
var ReassignedSpread = NativeClass({ name: "com.example.ReassignedSpread", android: { interfaces: [...reassigned] } })(class extends android.view.View {
    reassignedSpreadDraw() { }
});
var CalledSpread = NativeClass({ name: "com.example.CalledSpread", android: { interfaces: [...external.interfaces()] } })(class extends android.view.View {
    calledSpreadDraw() { }
});
const MIXED = [android.view.View.OnClickListener, external.Listener];
var MixedSpread = NativeClass({ name: "com.example.MixedSpread", android: { interfaces: [...MIXED] } })(class extends android.view.View {
    mixedSpreadDraw() { }
});
var ImportedOptions = NativeClass({ ...external.OPTIONS, name: "com.example.ImportedOptions" })(class extends android.view.View {
    importedOptionsDraw() { }
});
const METHOD_OPTIONS = { name: "com.example.MethodOptions", android() { } };
var MethodOptions = NativeClass({ ...METHOD_OPTIONS })(class extends android.view.View {
    methodOptionsDraw() { }
});

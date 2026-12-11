var NativeClass = require("ns:interop").NativeClass;
var ProtoAndroid = NativeClass({ name: "com.example.ProtoAndroid", android: { __proto__: { interfaces: [android.view.View.OnClickListener] } } })(class extends android.view.View {
    protoAndroidDraw() { }
});
var ProtoOptions = NativeClass({ "__proto__": { name: "com.example.ProtoOptions" } })(class extends android.view.View {
    protoOptionsDraw() { }
});
var OwnProtoKey = NativeClass({ name: "com.example.OwnProtoKey", ["__proto__"]: { name: "com.example.Ignored" } })(class extends android.view.View {
    ownProtoKeyDraw() { }
});

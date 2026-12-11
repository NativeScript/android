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
const mutatedAndroid = { interfaces: [android.view.View.OnClickListener] };
mutatedAndroid.interfaces = [];
var MutatedAndroid = NativeClass({ name: "com.example.MutatedAndroid", android: mutatedAndroid })(class extends android.view.View {
    mutatedAndroidDraw() { }
});
const mutatedOptions = { name: "com.example.MutatedOptions" };
mutatedOptions.name = "com.example.Renamed";
var MutatedOptions = NativeClass(mutatedOptions)(class extends android.view.View {
    mutatedOptionsDraw() { }
});
const heldAndroid = { interfaces: [android.view.View.OnClickListener] };
const holder = { android: heldAndroid };
holder.android.interfaces = [];
var HeldAndroid = NativeClass({ name: "com.example.HeldAndroid", android: heldAndroid })(class extends android.view.View {
    heldAndroidDraw() { }
});
const sharedAndroid = { interfaces: [android.view.View.OnClickListener] };
const sharedOptions = { name: "com.example.SharedOptions", android: sharedAndroid };
var SharedOptions = NativeClass(sharedOptions)(class extends android.view.View {
    sharedOptionsDraw() { }
});
var SharedAndroid = NativeClass({ name: "com.example.SharedAndroid", android: sharedAndroid })(class extends android.view.View {
    sharedAndroidDraw() { }
});
class EagerAfter extends android.view.View {
    eagerAfterDraw() { }
}
NativeClass({ name: "com.example.EagerAfter", eager: true })(EagerAfter);
EagerAfter.interfaces = [android.view.View.OnClickListener];
class EagerBefore extends android.view.View {
    eagerBeforeDraw() { }
}
EagerBefore.interfaces = [android.view.View.OnClickListener];
NativeClass({ name: "com.example.EagerBefore", eager: true })(EagerBefore);
class LazyAfter extends android.view.View {
    lazyAfterDraw() { }
}
NativeClass({ name: "com.example.LazyAfter", eager: false })(LazyAfter);
LazyAfter.interfaces = [android.view.View.OnClickListener];
class EagerPrototypeAfter extends android.view.View {
    eagerPrototypeAfterDraw() { }
}
NativeClass({ name: "com.example.EagerPrototypeAfter", eager: 1 })(EagerPrototypeAfter);
EagerPrototypeAfter.prototype.interfaces = [android.view.View.OnClickListener];
class EagerUnknown extends android.view.View {
    eagerUnknownDraw() { }
}
if (EagerUnknown) {
    EagerUnknown.interfaces = [android.view.View.OnClickListener];
}
NativeClass({ name: "com.example.EagerUnknown", eager: true })(EagerUnknown);
@Interfaces([android.view.View.OnClickListener])
@NativeClass({ name: "com.example.EagerOuterInterfaces", eager: true })
class EagerOuterInterfaces extends android.view.View {
    eagerOuterInterfacesDraw() { }
}
@NativeClass({ name: "com.example.EagerInnerInterfaces", eager: true })
@Interfaces([android.view.View.OnClickListener])
class EagerInnerInterfaces extends android.view.View {
    eagerInnerInterfacesDraw() { }
}
var __decorate = function (decorators, target) {
    for (var i = decorators.length - 1; i >= 0; i--) target = decorators[i](target) || target;
    return target;
};
let EagerListOrder = class EagerListOrder extends android.view.View {
    eagerListOrderDraw() { }
};
EagerListOrder = __decorate([
    Interfaces([android.view.View.OnClickListener]),
    NativeClass({ name: "com.example.EagerListOrder", eager: true })
], EagerListOrder);
let EagerDecorated = class EagerDecorated extends android.view.View {
    eagerDecoratedDraw() { }
};
EagerDecorated.interfaces = [android.view.View.OnClickListener];
EagerDecorated = __decorate([
    NativeClass({ name: "com.example.EagerDecorated", eager: true })
], EagerDecorated);
let ProtoTwice = class ProtoTwice extends android.view.View {
    protoTwiceDraw() { }
};
ProtoTwice.prototype.interfaces = [android.view.View.OnClickListener];
ProtoTwice.prototype.interfaces = [android.view.View.OnLongClickListener];
NativeClass({ name: "com.example.ProtoTwice" })(ProtoTwice);
@Interfaces([android.view.View.OnClickListener])
class DecoratedThenAssigned extends android.view.View {
    decoratedThenAssignedDraw() { }
}
DecoratedThenAssigned.prototype.interfaces = [android.view.View.OnLongClickListener];
NativeClass({ name: "com.example.DecoratedThenAssigned" })(DecoratedThenAssigned);
const heldList = [android.view.View.OnClickListener];
const listHolder = { interfaces: heldList };
listHolder.interfaces.length = 0;
var HeldList = NativeClass({ name: "com.example.HeldList", android: { interfaces: heldList } })(class extends android.view.View {
    heldListDraw() { }
});
const sharedList = [android.view.View.OnClickListener];
const androidWithList = { interfaces: sharedList };
var ExtendedWithList = android.view.View.extend("com.example.ExtendedWithList", { interfaces: sharedList, extendedWithListDraw() { } });
var SharedList = NativeClass({ name: "com.example.SharedList", android: androidWithList })(class extends android.view.View {
    sharedListDraw() { }
});

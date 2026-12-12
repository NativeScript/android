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
const assignedList = [android.view.View.OnClickListener];
const assignedHolder = {};
assignedHolder.interfaces = assignedList;
assignedHolder.interfaces.length = 0;
var AssignedList = NativeClass({ name: "com.example.AssignedList", android: { interfaces: assignedList } })(class extends android.view.View {
    assignedListDraw() { }
});
const fieldList = [android.view.View.OnClickListener];
class FieldHolder {
    static interfaces = fieldList;
}
FieldHolder.interfaces.length = 0;
var FieldList = NativeClass({ name: "com.example.FieldList", android: { interfaces: fieldList } })(class extends android.view.View {
    fieldListDraw() { }
});
const otherHeldList = [android.view.View.OnClickListener];
class OtherHolder {
    static interfaces = otherHeldList;
}
OtherHolder.interfaces.length = 0;
class OtherHeld extends android.view.View {
    static interfaces = otherHeldList;
    otherHeldDraw() { }
}
NativeClass({ name: "com.example.OtherHeld" })(OtherHeld);
const ownList = [android.view.View.OnClickListener];
class OwnList extends android.view.View {
    static interfaces = ownList;
    ownListDraw() { }
}
NativeClass({ name: "com.example.OwnList" })(OwnList);
const ownPrototypeList = [android.view.View.OnLongClickListener];
class OwnPrototypeList extends android.view.View {
    ownPrototypeListDraw() { }
}
OwnPrototypeList.prototype.interfaces = ownPrototypeList;
NativeClass({ name: "com.example.OwnPrototypeList" })(OwnPrototypeList);
const helperList = [android.view.View.OnClickListener];
const helper = {
    extend(implementation) {
        implementation.interfaces.length = 0;
    }
};
helper.extend({ interfaces: helperList });
var HelperList = NativeClass({ name: "com.example.HelperList", android: { interfaces: helperList } })(class extends android.view.View {
    helperListDraw() { }
});
const decoratorList = [android.view.View.OnClickListener];
class DecoratorHolder {
}
Interfaces(decoratorList)(DecoratorHolder);
DecoratorHolder.prototype.interfaces.length = 0;
var DecoratorList = NativeClass({ name: "com.example.DecoratorList", android: { interfaces: decoratorList } })(class extends android.view.View {
    decoratorListDraw() { }
});
const ownDecoratedList = [android.view.View.OnClickListener];
class OwnDecorated extends android.view.View {
    ownDecoratedDraw() { }
}
Interfaces(ownDecoratedList)(OwnDecorated);
NativeClass({ name: "com.example.OwnDecorated" })(OwnDecorated);
const syntaxDecoratedList = [android.view.View.OnLongClickListener];
@NativeClass({ name: "com.example.SyntaxDecorated" })
@Interfaces(syntaxDecoratedList)
class SyntaxDecorated extends android.view.View {
    syntaxDecoratedDraw() { }
}

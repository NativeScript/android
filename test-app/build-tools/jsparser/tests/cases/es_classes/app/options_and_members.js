var NativeClass = require("ns:interop").NativeClass;
let Reassigned = class extends android.view.View {
    reassignedFirstDraw() { }
};
Reassigned = class extends android.view.View {
    reassignedSecondDraw() { }
};
NativeClass({ name: "com.example.Reassigned" })(Reassigned);
var StaticTwice = NativeClass()(class extends android.view.View {
    static interfaces = [android.view.View.OnClickListener];
    static interfaces = [android.view.View.OnLongClickListener];
    staticTwiceDraw() { }
});
class StaticOutside extends android.view.View {
    static interfaces = [android.view.View.OnClickListener];
    staticOutsideDraw() { }
}
StaticOutside.interfaces = [android.view.View.OnLongClickListener];
NativeClass(StaticOutside);
const Listener = android.view.View.OnClickListener;
class BlockScoped extends android.view.View {
    static {
        const Listener = android.view.View.OnLongClickListener;
        this.interfaces = [Listener];
    }
    blockScopedDraw() { }
}
NativeClass(BlockScoped);
var DigitName = NativeClass({ name: "com.example.1Widget" })(class extends android.view.View {
    digitNameDraw() { }
});
var KeywordName = NativeClass({ name: "com.example.class" })(class extends android.view.View {
    keywordNameDraw() { }
});
var SpaceName = NativeClass({ name: "com.example.Bad Name" })(class extends android.view.View {
    spaceNameDraw() { }
});
var DollarName = NativeClass({ name: "com.example.Dollar$Widget" })(class extends android.view.View {
    dollarNameDraw() { }
});
var LastNull = NativeClass({ android: { interfaces: [android.view.View.OnClickListener], interfaces: null } })(class extends android.view.View {
    static interfaces = [android.view.View.OnLongClickListener];
    lastNullDraw() { }
});
var LastEmpty = NativeClass({ android: { interfaces: [android.view.View.OnClickListener], interfaces: [] } })(class extends android.view.View {
    static interfaces = [android.view.View.OnLongClickListener];
    lastEmptyDraw() { }
});
var LastAndroid = NativeClass({ android: { interfaces: [android.view.View.OnClickListener] }, android: {} })(class extends android.view.View {
    lastAndroidDraw() { }
});
const mutatedList = [android.view.View.OnClickListener];
mutatedList.length = 0;
var MutatedList = NativeClass({ name: "com.example.MutatedList", android: { interfaces: mutatedList } })(class extends android.view.View {
    mutatedListDraw() { }
});
const stableList = [android.view.View.OnClickListener];
var StableList = NativeClass({ name: "com.example.StableList", android: { interfaces: stableList } })(class extends android.view.View {
    stableListDraw() { }
});
var AccessorReplaced = NativeClass()(class extends android.view.View {
    onDraw(canvas) { }
    get onDraw() { return 0; }
    accessorReplacedDraw() { }
});
var MethodRestored = NativeClass()(class extends android.view.View {
    get onAttachedToWindow() { return 0; }
    onAttachedToWindow() { }
    methodRestoredDraw() { }
});
var ListenerWithInit = NativeClass({ name: "com.example.ListenerWithInit" })(class extends android.view.View.OnClickListener {
    listenerInitDraw() { }
    init() { }
});
var NullAndroid = NativeClass({ name: "com.example.NullAndroid", android: null })(class extends android.view.View {
    nullAndroidDraw() { }
});
var NullOptions = NativeClass(null)(class extends android.view.View {
    nullOptionsDraw() { }
});
var GlobalThisNamed = globalThis.NativeClass({ name: "com.example.GlobalThisNamed" })(class extends android.view.View {
    globalThisDraw() { }
});
function shadowed(globalThis) {
    return globalThis.NativeClass()(class extends android.view.View {
        shadowedGlobalThisDraw() { }
    });
}
const interfaces = [android.view.View.OnClickListener];
var ShorthandList = NativeClass({ name: "com.example.ShorthandList", android: { interfaces } })(class extends android.view.View {
    shorthandListDraw() { }
});
var GlobalNamed = global.NativeClass({ name: "com.example.GlobalNamed" })(class extends android.view.View {
    globalNamedDraw() { }
});
var VoidAndroid = NativeClass({ name: "com.example.VoidAndroid", android: void 0 })(class extends android.view.View {
    voidAndroidDraw() { }
});
var InitAccessor = NativeClass()(class extends android.view.View {
    get init() { return 0; }
    initAccessorDraw() { }
});
var ComputedAccessor = NativeClass()(class extends android.view.View {
    get [Symbol.toStringTag]() { return "ComputedAccessor"; }
    computedAccessorDraw() { }
});
function replaceClass(_) {
    return class extends android.view.View {
        replacementDraw() { }
    };
}
let ReplacedByCall = class extends android.view.View {
    replacedByCallDraw() { }
};
ReplacedByCall = replaceClass(ReplacedByCall);
NativeClass({ name: "com.example.ReplacedByCall" })(ReplacedByCall);
let SelfApplied = class extends android.view.View {
    selfAppliedDraw() { }
};
SelfApplied = NativeClass({ name: "com.example.SelfApplied" })(SelfApplied);
var __decorate = function (decorators, target) {
    for (var i = decorators.length - 1; i >= 0; i--) target = decorators[i](target) || target;
    return target;
};
let ReplacedByDecorate = class extends android.view.View {
    replacedByDecorateDraw() { }
};
ReplacedByDecorate = __decorate([replaceClass], ReplacedByDecorate);
NativeClass({ name: "com.example.ReplacedByDecorate" })(ReplacedByDecorate);
let InterfacesDecorated = class extends android.view.View {
    interfacesDecoratedDraw() { }
};
InterfacesDecorated = __decorate([Interfaces([android.view.View.OnClickListener])], InterfacesDecorated);
NativeClass({ name: "com.example.InterfacesDecorated" })(InterfacesDecorated);

"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target) {
    for (var i = decorators.length - 1; i >= 0; i--) target = decorators[i](target) || target;
    return target;
};
const ns_interop_1 = require("ns:interop");
let AssignedStatic = class AssignedStatic extends android.view.View {
    assignedStaticDraw() { }
};
AssignedStatic.interfaces = [android.view.View.OnClickListener];
AssignedStatic = __decorate([
    (0, ns_interop_1.NativeClass)()
], AssignedStatic);
let DecoratedInterfaces = class DecoratedInterfaces extends android.view.View {
    decoratedInterfacesDraw() { }
};
DecoratedInterfaces = __decorate([
    (0, ns_interop_1.NativeClass)(),
    Interfaces([android.view.View.OnLongClickListener])
], DecoratedInterfaces);
@NativeClass()
@Interfaces([android.view.View.OnClickListener])
class SyntaxInterfaces extends android.view.View {
    syntaxInterfacesDraw() { }
}
class PrototypeAssigned extends android.view.View {
    prototypeAssignedDraw() { }
}
PrototypeAssigned.prototype.interfaces = [android.view.View.OnClickListener];
NativeClass()(PrototypeAssigned);
var Both = NativeClass({ android: { interfaces: [android.view.View.OnClickListener] } })(class extends android.view.View {
    static interfaces = [android.view.View.OnLongClickListener];
    bothDraw() { }
});
class StaticBlock extends android.view.View {
    static {
        this.interfaces = [android.view.View.OnLongClickListener];
    }
    staticBlockDraw() { }
}
NativeClass(StaticBlock);

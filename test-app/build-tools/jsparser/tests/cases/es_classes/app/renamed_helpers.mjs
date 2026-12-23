// Bundlers deconflict a helper whose name another module's helper took: Rollup and Rolldown
// append `$<n>`, esbuild a number.
var __decorate = function (decorators, target) {
    for (var i = decorators.length - 1; i >= 0; i--) target = decorators[i](target) || target;
    return target;
};
var __decorate$1 = __decorate;
var __decorate2 = __decorate;
var __decorateClass$1 = (decorators, target) => __decorate(decorators, target);
var __esDecorate$1 = function () { };
var __runInitializers$1 = function () { };
let RenamedControl = class RenamedControl extends android.view.View {
    renamedControlDraw() { }
};
RenamedControl = __decorate([NativeClass({ name: "com.example.RenamedControl" })], RenamedControl);
let RollupRenamed = class RollupRenamed extends android.view.View {
    rollupRenamedDraw() { }
};
RollupRenamed = __decorate$1([NativeClass({ name: "com.example.RollupRenamed" })], RollupRenamed);
let EsbuildRenamed = class EsbuildRenamed extends android.view.View {
    esbuildRenamedDraw() { }
};
EsbuildRenamed = __decorate2([NativeClass({ name: "com.example.EsbuildRenamed" })], EsbuildRenamed);
let RenamedDecorateClass = class RenamedDecorateClass extends android.view.View {
    renamedDecorateClassDraw() { }
};
RenamedDecorateClass = __decorateClass$1([NativeClass({ name: "com.example.RenamedDecorateClass" })], RenamedDecorateClass);
let RenamedInterfaces = class RenamedInterfaces extends android.view.View {
    renamedInterfacesDraw() { }
};
RenamedInterfaces = __decorate$1([NativeClass({ name: "com.example.RenamedInterfaces" }), Interfaces([android.view.View.OnClickListener])], RenamedInterfaces);
let RenamedEsDecorate = (() => {
    let _classDecorators = [NativeClass({ name: "com.example.RenamedEsDecorate" })];
    let _classDescriptor;
    let _classExtraInitializers = [];
    let _classThis;
    var RenamedEsDecorate = class extends android.view.View {
        static { _classThis = this; }
        static {
            __esDecorate$1(null, _classDescriptor = { value: _classThis }, _classDecorators, { kind: "class", name: _classThis.name }, null, _classExtraInitializers);
            RenamedEsDecorate = _classThis = _classDescriptor.value;
            __runInitializers$1(_classThis, _classExtraInitializers);
        }
        renamedEsDecorateDraw() { }
    };
    return RenamedEsDecorate = _classThis;
})();
export { RenamedControl, RollupRenamed, EsbuildRenamed, RenamedDecorateClass, RenamedInterfaces, RenamedEsDecorate };

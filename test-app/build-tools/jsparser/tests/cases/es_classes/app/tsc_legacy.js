"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target) {
    for (var i = decorators.length - 1; i >= 0; i--) target = decorators[i](target) || target;
    return target;
};
Object.defineProperty(exports, "__esModule", { value: true });
const ns_interop_1 = require("ns:interop");
let LegacyNamed = class LegacyNamed extends android.view.View {
    constructor(o) { super(o); }
    legacyNamedDraw() { }
};
exports.LegacyNamed = LegacyNamed;
exports.LegacyNamed = LegacyNamed = __decorate([
    (0, ns_interop_1.NativeClass)({ name: "com.example.LegacyNamed", android: { interfaces: [android.view.View.OnClickListener] } })
], LegacyNamed);
let LegacyBare = class LegacyBare extends android.view.View {
    legacyBareDraw() { }
};
LegacyBare = __decorate([
    ns_interop_1.NativeClass
], LegacyBare);

"use strict";
var __esDecorate = (this && this.__esDecorate) || function () { };
var __runInitializers = (this && this.__runInitializers) || function () { };
Object.defineProperty(exports, "__esModule", { value: true });
const ns_interop_1 = require("ns:interop");
let StandardView = (() => {
    let _classDecorators = [(0, ns_interop_1.NativeClass)()];
    let _classDescriptor;
    let _classExtraInitializers = [];
    let _classThis;
    let _classSuper = android.view.View;
    var StandardView = class extends _classSuper {
        static { _classThis = this; }
        static {
            __esDecorate(null, _classDescriptor = { value: _classThis }, _classDecorators, { kind: "class", name: _classThis.name }, null, _classExtraInitializers);
            StandardView = _classThis = _classDescriptor.value;
            __runInitializers(_classThis, _classExtraInitializers);
        }
        constructor(o) { super(o); }
        standardDraw() { }
    };
    return StandardView = _classThis;
})();
exports.StandardView = StandardView;

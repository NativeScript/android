// The shape of a webpack development build with ES module output.
import * as __WEBPACK_EXTERNAL_MODULE_ns_native_4c2ac54b__ from "ns:native";
import * as __WEBPACK_EXTERNAL_MODULE_ns_native_android_android_os_7fb947ae__ from "ns:native/android/android.os";
import * as __WEBPACK_EXTERNAL_MODULE_ns_native_android_android_text_e368d18d__ from "ns:native/android/android.text";
import * as __WEBPACK_EXTERNAL_MODULE_ns_native_android_android_view_75e81ecc__ from "ns:native/android/android.view";
var __webpack_modules__ = ({

/***/ "./src/sample.ts":
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

"use strict";
__webpack_require__.r(__webpack_exports__);
/* harmony import */ var ns_native__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__("ns:native");
/* harmony import */ var ns_native_android_android_view__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__("ns:native/android/android.view");
const ns = (0,ns_native__WEBPACK_IMPORTED_MODULE_0__.namespace)("ns:native/android/android.view");
const { Button, Button: RenamedButton } = (0,ns_native__WEBPACK_IMPORTED_MODULE_0__.namespace)("ns:native/android/android.widget");
const Handler = (0,ns_native__WEBPACK_IMPORTED_MODULE_0__.resolve)("ns:native/android/android.os/Handler");
const OCL = (0,ns_native__WEBPACK_IMPORTED_MODULE_0__.tryResolve)("ns:native/android/android.view/View.OnClickListener");
const LANG = "ns:native/android/java.lang";
const lang = ns_native__WEBPACK_IMPORTED_MODULE_0__.namespace(LANG);
var EsmDevTs = /** @class */ (function (_super) {
    __extends(EsmDevTs, _super);
    function EsmDevTs() {
        return _super !== null && _super.apply(this, arguments) || this;
    }
    EsmDevTs.prototype.esmDevTs = function () { };
    return EsmDevTs;
}(ns.View));
var EsmDevNamed = /** @class */ (function (_super) {
    __extends(EsmDevNamed, _super);
    function EsmDevNamed() {
        return _super !== null && _super.apply(this, arguments) || this;
    }
    EsmDevNamed.prototype.onClick = function (v) { };
    EsmDevNamed.prototype.run = function () { };
    EsmDevNamed = __decorate([
        JavaProxy("org.example.EsmDevNamed"),
        Interfaces([ns.View.OnClickListener, lang.Runnable])
    ], EsmDevNamed);
    return EsmDevNamed;
}(Button));
const esmDevExtend = ns.View.extend({ esmDevExtend() { } });
const esmDevDestructured = RenamedButton.extend({ esmDevDestructured() { } });
const esmDevResolved = Handler.extend({ esmDevResolved() { } });
const esmDevDefault = ns_native_android_android_view__WEBPACK_IMPORTED_MODULE_1__["default"].ViewGroup.extend({ esmDevDefault() { } });
const esmDevInterfaces = ns.View.extend({ interfaces: [OCL], esmDevInterfaces() { } });
const esmDevListener = new ns.View.OnClickListener({ esmDevListener() { } });
const esmDevNested = new ns_native_android_android_view__WEBPACK_IMPORTED_MODULE_1__["default"].View.OnLongClickListener({ esmDevNested() { return true; } });
async function lazy() {
    const m = await Promise.resolve(/* import() */).then(__webpack_require__.bind(__webpack_require__, "ns:native/android/android.text"));
    return new m.default.TextWatcher({ esmDevDynamic() { } });
}

/***/ }),

/***/ "./src/cjs.js":
/***/ ((__unused_webpack_module, exports, __webpack_require__) => {

const nsNative = __webpack_require__("ns:native");
const { namespace: nsFn } = __webpack_require__("ns:native");
const os = __webpack_require__("ns:native/android/android.os");
exports.alias = nsFn("ns:native/android/android.view").View.extend({ esmDevCjsAlias() { } });
exports.required = new os.default.Handler.Callback({ esmDevCjsRequire() { return true; } });
exports.member = nsNative.namespace("ns:native/android/android.view").ViewGroup.extend({ esmDevCjsMember() { } });

/***/ }),

/***/ "ns:native":
/***/ ((module) => {

module.exports = __WEBPACK_EXTERNAL_MODULE_ns_native_4c2ac54b__;

/***/ }),

/***/ "ns:native/android/android.os":
/***/ ((module) => {

module.exports = __WEBPACK_EXTERNAL_MODULE_ns_native_android_android_os_7fb947ae__;

/***/ }),

/***/ "ns:native/android/android.text":
/***/ ((module) => {

module.exports = __WEBPACK_EXTERNAL_MODULE_ns_native_android_android_text_e368d18d__;

/***/ }),

/***/ "ns:native/android/android.view":
/***/ ((module) => {

module.exports = __WEBPACK_EXTERNAL_MODULE_ns_native_android_android_view_75e81ecc__;

/***/ })

});

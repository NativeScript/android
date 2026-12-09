// The shape of a webpack development build with CommonJS output.
exports.id = "bundle";
exports.ids = ["bundle"];
exports.modules = {

/***/ "./src/sample.ts":
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

"use strict";
__webpack_require__.r(__webpack_exports__);
/* harmony import */ var ns_native__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__("ns:native");
/* harmony import */ var ns_native_android_android_view__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__("ns:native/android/android.view");
/* harmony import */ var ns_native_android_android_view__WEBPACK_IMPORTED_MODULE_1___default = /*#__PURE__*/__webpack_require__.n(ns_native_android_android_view__WEBPACK_IMPORTED_MODULE_1__);
const ns = (0,ns_native__WEBPACK_IMPORTED_MODULE_0__.namespace)("ns:native/android/android.view");
const cjsDevExtend = ns.View.extend({ cjsDevExtend() { } });
const cjsDevDefault = ns_native_android_android_view__WEBPACK_IMPORTED_MODULE_1___default().ViewGroup.extend({ cjsDevDefault() { } });
const cjsDevNested = new (ns_native_android_android_view__WEBPACK_IMPORTED_MODULE_1___default().View).OnLongClickListener({ cjsDevNested() { return true; } });
async function lazy() {
    const m = await Promise.resolve(/* import() */).then(__webpack_require__.t.bind(__webpack_require__, "ns:native/android/android.text", 23));
    return new m.default.TextWatcher({ cjsDevDynamic() { } });
}

/***/ }),

/***/ "ns:native":
/***/ ((module) => {

"use strict";
module.exports = require("ns:native");

/***/ }),

/***/ "ns:native/android/android.text":
/***/ ((module) => {

"use strict";
module.exports = require("ns:native/android/android.text");

/***/ }),

/***/ "ns:native/android/android.view":
/***/ ((module) => {

"use strict";
module.exports = require("ns:native/android/android.view");

/***/ })

};

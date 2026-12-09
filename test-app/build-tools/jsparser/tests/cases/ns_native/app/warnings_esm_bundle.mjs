// webpack's ES module output hands a CommonJS require() of an external the module namespace object.
import * as __WEBPACK_EXTERNAL_MODULE_ns_native_android_android_os_7fb947ae__ from "ns:native/android/android.os";
import * as __WEBPACK_EXTERNAL_MODULE_ns_native_android_android_view_75e81ecc__ from "ns:native/android/android.view";
var __webpack_modules__ = ({

/***/ "./src/cjs.js":
/***/ ((__unused_webpack_module, exports, __webpack_require__) => {

const os = __webpack_require__("ns:native/android/android.os");
const { Handler } = __webpack_require__("ns:native/android/android.os");
const view = __webpack_require__("ns:native/android/android.view");
exports.member = new os.Handler.Callback({ warnUndefinedMember() { return true; } });
exports.destructured = Handler.extend({ warnUndefinedDestructured() { } });
exports.listed = view.default.View.extend({ interfaces: [os.Handler.Callback], warnUndefinedInterface() { } });
exports.viaDefault = os.default.Handler.extend({ esmBundleViaDefault() { } });

/***/ }),

/***/ "ns:native/android/android.os":
/***/ ((module) => {

module.exports = __WEBPACK_EXTERNAL_MODULE_ns_native_android_android_os_7fb947ae__;

/***/ }),

/***/ "ns:native/android/android.view":
/***/ ((module) => {

module.exports = __WEBPACK_EXTERNAL_MODULE_ns_native_android_android_view_75e81ecc__;

/***/ })

});

// webpack's import() in CommonJS output: `.t` makes a namespace object that copies none of a namespace's members.
exports.id = "bundle";
exports.ids = ["bundle"];
exports.modules = {

/***/ "./src/lazy.js":
/***/ ((__unused_webpack_module, __webpack_exports__, __webpack_require__) => {

async function lazyMember() {
    const m = await Promise.resolve(/* import() */).then(__webpack_require__.t.bind(__webpack_require__, "ns:native/android/android.os", 23));
    return m.Handler.extend({ undefinedFakeNamespaceMember() { } });
}
async function lazyDefault() {
    const m = await Promise.resolve(/* import() */).then(__webpack_require__.t.bind(__webpack_require__, "ns:native/android/android.os", 23));
    return m.default.Handler.extend({ wrapperFakeNamespaceDefault() { } });
}

/***/ }),

/***/ "ns:native/android/android.os":
/***/ ((module) => {

"use strict";
module.exports = require("ns:native/android/android.os");

/***/ })

};

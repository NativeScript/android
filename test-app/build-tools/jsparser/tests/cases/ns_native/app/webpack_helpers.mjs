// webpack's helper for the exports of an ES module external, as development builds define it
// and production builds inline it, and a call that only looks like it.
import * as __WEBPACK_EXTERNAL_MODULE_widget__ from "ns:native/android/android.widget";
import * as __WEBPACK_EXTERNAL_MODULE_view__ from "ns:native/android/android.view";
function __webpack_require__(moduleId) { }
var x = (y) => {
	var x = {}; __webpack_require__.d(x, y); return x;
}
const devWidget = x({ ["default"]: () => (__WEBPACK_EXTERNAL_MODULE_widget__["default"]) });
export const helperDev = devWidget.default.Button.extend({ helperDevButton() { } });
export const modules = {
    "./src/prod.js": (e, t, i) => {
        const w = (e => { var t = {}; i.d(t, e); return t })({ "default": () => __WEBPACK_EXTERNAL_MODULE_widget__.default });
        t.helperProd = w.default.Button.extend({ helperProdButton() { } });
    },
};
export const lookalike = (e => ({ default: android.widget.Button }))({ default: () => __WEBPACK_EXTERNAL_MODULE_view__.default.View }).default.extend("org.example.Wrong", { lookalikeView() { } });

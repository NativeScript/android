// TypeScript's CommonJS output wraps a required module; neither wrapper copies a namespace's members.
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var osStar = __importStar(require("ns:native/android/android.os"));
var osDefault = __importDefault(require("ns:native/android/android.os"));
var nsStar = __importStar(require("ns:native"));

exports.star = osStar.Handler.extend({ undefinedImportStarMember: function () { } });
exports.starCallback = new osStar.Handler.Callback({ undefinedImportStarCallback: function () { return true; } });
exports.importDefault = osDefault.Handler.extend({ undefinedImportDefaultMember: function () { } });
exports.starDefault = osStar.default.Handler.extend({ wrapperImportStarDefault: function () { } });
exports.starNamespace = nsStar.namespace("ns:native/android/android.os").Handler.extend({ wrapperImportStarNamespace: function () { } });

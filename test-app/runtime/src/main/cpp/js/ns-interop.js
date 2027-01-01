"use strict";

// The `ns:interop` builtin module: the cross-platform interop surface
// (docs/ns-builtin-modules.md). It exists on every platform with whatever
// members that platform supports: the native-subclass contract, NativeClass
// and initializer, and the native-memory members for C libraries
// (runtime-common's ns/native/Interop.h). Java-specific helpers live in
// `ns:interop/android`.

const { initializer, markNativeClass, registerNativeClass } = binding;
const { ArrayIsArray, MathFloor, ObjectDefineProperty, ObjectFreeze, TypeError } = primordials;

function readAndroidInterfaces(android) {
  if (android === undefined || android === null) {
    return undefined;
  }
  if (typeof android !== "object") {
    throw new TypeError("NativeClass: `android` must be an object of Android options");
  }
  const { interfaces } = android;
  if (interfaces === undefined || interfaces === null) {
    return undefined;
  }
  if (!ArrayIsArray(interfaces)) {
    throw new TypeError("NativeClass: `android.interfaces` must be an array of Java interfaces");
  }
  // Copied into a fresh plain array, which nothing on the caller's array (its species,
  // say) or on Array.prototype (an index setter) can shape. The length is read and
  // coerced once.
  let length = +interfaces.length;
  length = length > 0 ? MathFloor(length < 0xffffffff ? length : 0xffffffff) : 0;
  const copy = [];
  for (let i = 0; i < length; i++) {
    ObjectDefineProperty(copy, i, {
      __proto__: null,
      value: interfaces[i],
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  return copy;
}

function applyNativeClass(target, context, options) {
  if (typeof target !== "function") {
    throw new TypeError("NativeClass decorates a class");
  }
  // Each option is read once: a getter could answer differently on a second read.
  const { id, name, eager, interfaces: misplacedInterfaces, android } = options;
  if (id !== undefined && typeof id !== "string") {
    throw new TypeError("NativeClass: `id` must be a string");
  }
  if (misplacedInterfaces !== undefined) {
    throw new TypeError(
      "NativeClass: interfaces is an Android option; pass it as { android: { interfaces } }"
    );
  }
  if (name !== undefined && (typeof name !== "string" || name === "")) {
    throw new TypeError("NativeClass: `name` must be a non-empty string");
  }
  const interfaces = readAndroidInterfaces(android);

  // Read when the class registers, as own state of this exact class: a
  // decorated base does not cover an undecorated subclass.
  markNativeClass(target, name, interfaces);

  if (eager) {
    // Standard decorators run before static field initializers; addInitializer
    // defers to after the class is fully defined. Legacy decorators and plain
    // calls already run late. The initializer's `this` is the final class, which
    // an outer decorator may have replaced: register the class marked above.
    if (context && typeof context.addInitializer === "function") {
      context.addInitializer(function () {
        registerNativeClass(target);
      });
    } else {
      registerNativeClass(target);
    }
  }

  return target;
}

// Usable three ways, and the shapes are indistinguishable at the call site:
// `@NativeClass` / `@NativeClass({...})` under either decorator proposal, and
// the plain call `NativeClass(class X {})`. A standard (TC39) decorator is
// handed (value, context); a legacy one and a plain call just the class.
function NativeClass(arg, maybeContext) {
  if (typeof arg === "function") {
    return applyNativeClass(arg, maybeContext, {});
  }
  if (arg !== undefined && arg !== null && typeof arg !== "object") {
    throw new TypeError("NativeClass takes a class or an options object");
  }
  const options = arg || {};
  return function (target, context) {
    return applyNativeClass(target, context, options);
  };
}

exports.initializer = initializer;
exports.NativeClass = NativeClass;
exports.Pointer = binding.Pointer;
exports.Reference = binding.Reference;
exports.FunctionReference = binding.FunctionReference;
exports.sizeof = binding.sizeof;
exports.alloc = binding.alloc;
exports.free = binding.free;
exports.handleof = binding.handleof;
exports.stringFromCString = binding.stringFromCString;
exports.types = binding.types;
ObjectFreeze(exports);

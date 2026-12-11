"use strict";

// The `ns:interop` builtin module: the cross-platform interop surface
// (docs/ns-builtin-modules.md). It exists on every platform with whatever
// members that platform supports; Android has none of the native-memory
// pieces iOS exports here. What every platform shares is the native-subclass
// contract: NativeClass and initializer. Java-specific helpers live in
// `ns:interop/android`.

const { initializer, markNativeClass, registerNativeClass } = binding;
const { ArrayIsArray, ArrayPrototypePush, ObjectFreeze, TypeError } = primordials;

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
  // say) can shape.
  const copy = [];
  for (let i = 0, length = interfaces.length; i < length; i++) {
    ArrayPrototypePush(copy, interfaces[i]);
  }
  return copy;
}

function applyNativeClass(target, context, options) {
  if (typeof target !== "function") {
    throw new TypeError("NativeClass decorates a class");
  }
  if (options.id !== undefined && typeof options.id !== "string") {
    throw new TypeError("NativeClass: `id` must be a string");
  }
  if (options.interfaces !== undefined) {
    throw new TypeError(
      "NativeClass: interfaces is an Android option; pass it as { android: { interfaces } }"
    );
  }
  if (options.name !== undefined && (typeof options.name !== "string" || options.name === "")) {
    throw new TypeError("NativeClass: `name` must be a non-empty string");
  }
  const interfaces = readAndroidInterfaces(options.android);

  // Read when the class registers, as own state of this exact class: a
  // decorated base does not cover an undecorated subclass.
  markNativeClass(target, options.name, interfaces);

  if (options.eager) {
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
ObjectFreeze(exports);

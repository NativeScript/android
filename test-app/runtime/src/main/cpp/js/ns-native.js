"use strict";

// The `ns:native` builtin module: namespace(), resolve() and tryResolve() over
// the `ns:native/<platform>/<namespace>` namespaces, one JVM package each. See
// docs/ns-builtin-modules.md.

const { namespace, resolve, tryResolve } = binding;
const { ObjectFreeze } = primordials;

exports.namespace = namespace;
exports.resolve = resolve;
exports.tryResolve = tryResolve;
ObjectFreeze(exports);

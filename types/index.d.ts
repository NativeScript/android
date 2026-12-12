// Type declarations for this runtime's additions to the public `ns:` builtin
// modules.
//
// The iOS runtime's package (@nativescript/ios, types/index.d.ts) is the
// source of truth for the cross-platform `ns:` modules. Two `declare module`
// blocks that both declare the same value conflict, so the files here never
// redeclare what those declare: each adds only the Android-specific names and
// merges into the iOS declarations. A program that includes only these files
// therefore sees the Android additions but not the shared surface (for
// instance `ns:worker_threads`'s `Worker`); include the iOS types as well for
// the whole module.
//
// `ns:` is not a resolvable package specifier, so these are ambient
// declarations: they apply program-wide once this file is in the TypeScript
// program. Pull it in with either
//
//   /// <reference types="@nativescript/android" />
//
// or a tsconfig entry:
//
//   { "include": ["node_modules/@nativescript/android/types/index.d.ts"] }

/// <reference path="./ns-interop-android.d.ts" />
/// <reference path="./ns-worker-threads-android.d.ts" />

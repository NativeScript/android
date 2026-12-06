// ModuleInternalCallbacks.h
#pragma once
#include <v8.h>

#include <string>

// Static import, import(), the graph walk and the registry are the shared
// core's (ns/loader/ModuleImport.h, ns/loader/GraphLoad.h,
// ns/loader/ModuleRegistry.h). What stays here is this runtime's own.
namespace tns {

// The require(esm) exports facade: a synthetic source-text module that
// re-exports everything from `target` and adds `__esModule = true`, so
// transpiled CJS consumers (`_mod.__esModule ? _mod.default : _mod`) pick up a
// real ESM default export through require(). Re-exports keep the target's live
// bindings and enumerability, which a copied object would not. Returns the
// facade instantiated and evaluated; the caller takes GetModuleNamespace().
// One facade per target module, cached until the target leaves the registry.
v8::MaybeLocal<v8::Module> GetOrCreateRequireFacade(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    v8::Local<v8::Module> target, const std::string& targetCanonicalPath);

// Host callback for import.meta initialization — Android-specific. Populates
// `import.meta` from loader::ImportMetaFor. Kept here (not on iOS) because
// Runtime.cpp installs it via SetHostInitializeImportMetaObjectCallback. No
// `import.meta.hot` — that surface is JS policy, not native.
void InitializeImportMetaObject(v8::Local<v8::Context> context,
                                v8::Local<v8::Module> module,
                                v8::Local<v8::Object> meta);

// ── The `ns:module` builtin binding ──────────────────────────
//
// Populates the native half of the `ns:module` builtin module — the one
// namespace carrying every JS-callable dev primitive that any tooling can
// depend on. Called from NsBuiltinModules::BuildBinding the first time a
// realm resolves `ns:module` (via require, static import, or import());
// ns-module.js shapes and freezes the exports.
//
// The runtime's dev surface is deliberately small: it exposes *mechanism*
// only (resolution config, registry eviction, registry introspection). All
// HMR *policy* — boot orchestration, `import.meta.hot`, full reload, CSS
// apply, WebSocket protocol, worker teardown — lives in the JS dev client
// (`@nativescript/vite`). The surface is reachable exclusively through the
// `ns:module` builtin module; there is no global.
//
// `ns:module` members:
//   - configureLoader(config)         (import map + volatile patterns +
//                                      canonicalization vocabulary)
//   - invalidateModules(urls)         (registry + cache eviction)
//   - getLoadedModuleUrls()           (registry introspection)
//   - createRequire(path)             (a CommonJS require for `path`)
//   - setHttpCacheEnabled(enabled)    (the process-wide HTTP module cache
//                                      switch; see HttpLoader.h)
//   - clearHttpCache()                (wipes the HTTP module cache)
//   - canonicalizeHttpUrlKey(url)     (debug builds only; test diagnostic)
//   - remoteUrlMatchesAllowlist(url, entries)
//                                     (debug builds only; test diagnostic)
//   - streamedCompileStats()          (debug builds only; test diagnostic:
//                                      process-wide counts of the paths large
//                                      HTTP module bodies took)
//   - httpFetchDiagnostics(url)       (debug builds only; test diagnostic:
//                                      the active transport, the fetch's
//                                      host class and cap)
//   - forcePlatformHttpTransport(force)
//                                     (debug builds only; test switch)
//
// Worker teardown across HMR cycles is userland: the dev client intercepts
// the global `Worker` constructor and terminates tracked instances
// (worker.terminate() cascades to nested workers via Runtime::DestroyRuntime).
//
// Returns false (with an exception pending or a failed Set) when the
// binding could not be populated.
bool BuildNsModuleBinding(v8::Local<v8::Context> context,
                          v8::Local<v8::Object> binding);

}  // namespace tns

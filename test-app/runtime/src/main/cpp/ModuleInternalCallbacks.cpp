// ModuleInternalCallbacks.cpp
#include "ModuleInternalCallbacks.h"

#include <v8.h>

#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "ArgConverter.h"
#include "ExactUtf8.h"
#include "HttpLoader.h"
#include "ModuleInternal.h"
#include "ModuleUrl.h"
#include "NativeScriptAssert.h"
#include "NativeScriptException.h"
#include "RuntimeState.h"
#include "TraceLog.h"
#include "ns/JsError.h"
#include "ns/loader/GraphLoad.h"
#include "ns/loader/ImportMap.h"
#include "ns/loader/LoaderState.h"
#include "ns/loader/ModuleIdentity.h"
#include "ns/loader/ModuleRegistry.h"

using namespace v8;
using namespace std;
using namespace tns;
namespace loader = nativescript::common::loader;

namespace tns {

static inline v8::Local<v8::String> ToV8String(v8::Isolate* isolate, const char* str) {
  return ArgConverter::ConvertToV8String(isolate,
                                         str ? std::string(str) : std::string());
}

static inline v8::Local<v8::String> ToV8String(v8::Isolate* isolate,
                                               const std::string& str) {
  return ArgConverter::ConvertToV8String(isolate, str);
}

namespace {

// What only this runtime's require(esm) facade needs; the rest of the loader
// state is the shared core's. Lives in a RuntimeState slot, destroyed with the
// runtime on its own thread while the isolate is alive.
struct ModuleLoaderState {
  // Holds the facade target across that facade's InstantiateModule and nothing
  // else — the facade's resolve callback is the only reader.
  v8::Global<v8::Module> pendingFacadeTarget;
};

// This isolate's loader state, or null once loader::Quiesce ran — callers
// must bail, not recreate state.
ModuleLoaderState* ModuleLoaderStateFor(v8::Isolate* isolate) {
  if (isolate == nullptr || loader::IsClosing(isolate)) return nullptr;
  return RuntimeState::For<ModuleLoaderState>(isolate);
}

// The single module request in the facade source, and the source itself. Both
// match Node's required_module_facade_source_string so the semantics (live
// bindings, enumerable re-exports, overridable __esModule) stay identical.
constexpr const char* kRequireFacadeSpecifier = "original";
constexpr const char* kRequireFacadeSource =
    "export * from 'original'; export { default } from 'original'; "
    "export const __esModule = true;";

// Resolves the facade's one request. Passed only to a facade's
// InstantiateModule, so the general resolver never sees 'original' and user
// code can never reach this slot.
v8::MaybeLocal<v8::Module> ResolveRequireFacadeTarget(
    v8::Local<v8::Context> context, v8::Local<v8::String> specifier,
    v8::Local<v8::FixedArray> /*import_assertions*/,
    v8::Local<v8::Module> /*referrer*/) {
  v8::Isolate* isolate = v8::Isolate::GetCurrent();
  auto* state = ModuleLoaderStateFor(isolate);
  v8::String::Utf8Value specUtf8(isolate, specifier);
  const std::string spec = *specUtf8 ? *specUtf8 : "";
  if (state == nullptr || state->pendingFacadeTarget.IsEmpty() ||
      spec != kRequireFacadeSpecifier) {
    DEBUG_WRITE_FORCE("FATAL: require(esm) facade resolve for '%s' with no pending target",
                      spec.c_str());
    isolate->ThrowException(v8::Exception::Error(ArgConverter::ConvertToV8String(
        isolate, "require(esm) facade could not be linked to its target module")));
    return v8::MaybeLocal<v8::Module>();
  }
  return v8::MaybeLocal<v8::Module>(state->pendingFacadeTarget.Get(isolate));
}
}  // namespace

v8::MaybeLocal<v8::Module> GetOrCreateRequireFacade(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    v8::Local<v8::Module> target, const std::string& targetCanonicalPath) {
  if (target.IsEmpty()) return v8::MaybeLocal<v8::Module>();
  auto* state = ModuleLoaderStateFor(isolate);
  if (state == nullptr) return v8::MaybeLocal<v8::Module>();

  v8::Local<v8::Module> cached = loader::FindRequireFacade(isolate, target);
  if (!cached.IsEmpty()) {
    return v8::MaybeLocal<v8::Module>(cached);
  }

  v8::EscapableHandleScope hs(isolate);
  const std::string facadeUrl = "ns:require-facade:" + targetCanonicalPath;

  v8::Local<v8::String> urlV8;
  if (!v8::String::NewFromUtf8(isolate, facadeUrl.c_str(), v8::NewStringType::kNormal)
           .ToLocal(&urlV8)) {
    return v8::MaybeLocal<v8::Module>();
  }
  v8::ScriptOrigin origin(urlV8, 0, 0, false, -1, v8::Local<v8::Value>(), false,
                          false, true /* is_module */);
  v8::ScriptCompiler::Source source(
      ArgConverter::ConvertToV8String(isolate, kRequireFacadeSource), origin);

  v8::TryCatch tc(isolate);
  v8::Local<v8::Module> facade;
  if (!v8::ScriptCompiler::CompileModule(isolate, &source).ToLocal(&facade)) {
    throw NativeScriptException(
        tc, "Cannot compile the require() facade for " + targetCanonicalPath);
  }

  bool linked = false;
  {
    // The slot must be clear again whichever way instantiation ends.
    struct PendingTargetScope {
      ModuleLoaderState* state;
      ~PendingTargetScope() { state->pendingFacadeTarget.Reset(); }
    } pendingScope{state};
    state->pendingFacadeTarget.Reset(isolate, target);
    linked = facade->InstantiateModule(context, &ResolveRequireFacadeTarget)
                 .FromMaybe(false);
  }
  if (!linked) {
    throw NativeScriptException(
        tc, "Cannot link the require() facade for " + targetCanonicalPath);
  }

  // Three re-export statements over an already-evaluated module: trivially
  // synchronous, so the strict policy's settled-promise requirement holds.
  ModuleEvaluationOptions evalOptions;
  evalOptions.policy = ModuleEvaluationPolicy::kSyncStrict;
  EvaluateModuleGraph(isolate, context, facade, facadeUrl, evalOptions);

  // The facade is deliberately absent from the registry: nothing resolves to
  // it by name, and its source has no import.meta or dynamic import, so no
  // host callback ever needs to find it.
  loader::AddRequireFacade(isolate, target, facade);

  return hs.Escape(facade);
}

// ─────────────────────────────────────────────────────────────
// InitializeImportMetaObject — populates `import.meta.url` and, for a module
// loaded from the file system, `import.meta.dirname` (and `filename` once
// origins are not legacy). `import.meta.hot` is JS policy and is deliberately
// NOT set here (matches the port spec).
void InitializeImportMetaObject(v8::Local<v8::Context> context,
                                v8::Local<v8::Module> module,
                                v8::Local<v8::Object> meta) {
  v8::Isolate* isolate = v8::Isolate::GetCurrent();
  if (ModuleLoaderStateFor(isolate) == nullptr) return;

  const std::string moduleKey = loader::FindKeyForModule(isolate, module);
  const loader::ImportMetaStrings strings =
      loader::ImportMetaFor(moduleKey, loader::ModuleFilePathForKey(isolate, moduleKey),
                            loader::LoaderConfigFor(isolate));

  auto set = [&](const char* name, const std::string& value) {
    meta->CreateDataProperty(context,
                             ArgConverter::ConvertToV8String(isolate, name),
                             ArgConverter::ConvertToV8String(isolate, value))
        .FromMaybe(false);
  };
  set("url", strings.url);
  if (strings.filename) set("filename", *strings.filename);
  if (strings.dirname) set("dirname", *strings.dirname);
}


// ─────────────────────────────────────────────────────────────
// The `ns:module` dev surface
//
// The runtime's dev surface is deliberately small: it exposes *mechanism*
// only (resolution config, registry eviction, registry introspection). All
// HMR *policy* — boot orchestration, `import.meta.hot`, full reload, CSS
// apply, WebSocket protocol, worker teardown — lives in the JS dev client
// (`@nativescript/vite`). The surface is reachable exclusively through the
// `ns:module` builtin module (require / static import / import()); there is
// no global.

namespace {

void InstallDevFunction(v8::Isolate* isolate, v8::Local<v8::Context> context,
                        v8::Local<v8::Object> target, const char* name,
                        v8::FunctionCallback callback) {
    v8::Local<v8::FunctionTemplate> fnTpl = v8::FunctionTemplate::New(isolate, callback);
    v8::Local<v8::Function> fn = fnTpl->GetFunction(context).ToLocalChecked();
    fn->SetName(ToV8String(isolate, name));
    target->CreateDataProperty(context, ToV8String(isolate, name), fn).Check();
}

// The only sections configureLoader understands. An unlisted key is a typo the
// caller hears about rather than a setting that silently does nothing.
constexpr const char* kLoaderConfigKeys[] = {"importMap", "volatilePatterns", "canonicalization"};

void ConfigureLoaderCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    v8::HandleScope scope(isolate);
    v8::Local<v8::Context> ctx = isolate->GetCurrentContext();

    try {
        auto throwTypeError = [&](const std::string& message) {
            isolate->ThrowException(v8::Exception::TypeError(ToV8String(isolate, message)));
        };

        if (info.Length() < 1 || !info[0]->IsObject()) {
            throwTypeError("configureLoader expects a config object");
            return;
        }

        v8::Local<v8::Object> config = info[0].As<v8::Object>();

        // ── Validation phase ─────────────────────────────────────────────
        // Nothing below mutates the vocabulary. The whole config is checked first
        // so a rejected call leaves every section exactly as it was — the
        // atomicity the import map alone used to have, now covering the entire
        // call.

        // Unknown top-level keys.
        v8::Local<v8::Array> configKeys;
        if (!config->GetOwnPropertyNames(ctx, v8::PropertyFilter::ONLY_ENUMERABLE,
                                         v8::KeyConversionMode::kConvertToString)
                     .ToLocal(&configKeys)) {
            return;  // pending exception
        }
        for (uint32_t i = 0; i < configKeys->Length(); i++) {
            v8::Local<v8::Value> keyVal;
            if (!configKeys->Get(ctx, i).ToLocal(&keyVal)) {
                return;
            }
            std::string key = ArgConverter::ToString(isolate, keyVal);
            bool known = false;
            for (const char* candidate : kLoaderConfigKeys) {
                if (key == candidate) {
                    known = true;
                    break;
                }
            }
            if (!known) {
                throwTypeError("configureLoader: unknown option '" + key + "'");
                return;
            }
        }

        // Reads `obj[key]` as an array of strings into `out`. `label` names the
        // section in any error. Returns false with an exception pending on a type
        // failure; `present` distinguishes "absent" from "present and valid".
        auto readStringArray = [&](v8::Local<v8::Object> obj, const char* key,
                                   const std::string& label, std::vector<std::string>& out,
                                   bool* present) -> bool {
            *present = false;
            v8::Local<v8::Value> val;
            if (!obj->Get(ctx, ToV8String(isolate, key)).ToLocal(&val)) {
                return false;
            }
            if (val->IsUndefined()) {
                return true;
            }
            if (!val->IsArray()) {
                throwTypeError("configureLoader: " + label + " must be an array of strings");
                return false;
            }
            v8::Local<v8::Array> arr = val.As<v8::Array>();
            for (uint32_t i = 0; i < arr->Length(); i++) {
                v8::Local<v8::Value> elem;
                if (!arr->Get(ctx, i).ToLocal(&elem)) {
                    return false;
                }
                if (!elem->IsString()) {
                    throwTypeError("configureLoader: " + label + "[" + std::to_string(i) +
                                   "] must be a string");
                    return false;
                }
                out.push_back(ArgConverter::ToString(isolate, elem));
            }
            *present = true;
            return true;
        };

        // importMap: an object or a JSON string. Parsed here, installed below.
        loader::ParsedImportMap parsedMap;
        bool haveImportMap = false;
        size_t importMapBytes = 0;
        v8::Local<v8::Value> importMapVal;
        if (!config->Get(ctx, ToV8String(isolate, "importMap")).ToLocal(&importMapVal)) {
            return;
        }
        if (!importMapVal->IsUndefined()) {
            std::string jsonStr;
            if (importMapVal->IsString()) {
                jsonStr = ArgConverter::ToString(isolate, importMapVal);
            } else if (importMapVal->IsObject() && !importMapVal->IsFunction()) {
                // A function is an object to V8, and JSON::Stringify hands one back
                // as the literal text "undefined" rather than failing — so it is
                // excluded here and falls through to the TypeError below.
                v8::Local<v8::String> stringified;
                if (!v8::JSON::Stringify(ctx, importMapVal).ToLocal(&stringified)) {
                    return;  // a throwing toJSON / getter propagates unchanged
                }
                std::string text = ArgConverter::ToString(isolate, stringified);
                // The same "undefined" answer reaches a plain object whose toJSON
                // returns undefined; leaving jsonStr empty routes it to the same
                // TypeError.
                if (text != "undefined") {
                    jsonStr = std::move(text);
                }
            }
            if (jsonStr.empty()) {
                throwTypeError("configureLoader: importMap must be an object or a JSON string");
                return;
            }
            std::string importMapError;
            if (!loader::ParseImportMap(isolate, jsonStr, &parsedMap, &importMapError)) {
                // The previous map is still installed: a rejected update changes
                // nothing, so a typo cannot empty a live session's vocabulary.
                throwTypeError("configureLoader: " + importMapError);
                return;
            }
            haveImportMap = true;
            importMapBytes = jsonStr.size();
        }

        // volatilePatterns: array of strings. Presence of the array decides, not
        // its contents — an empty one is explicit policy meaning "nothing is
        // volatile any more", the same rule canonicalization follows, and the only
        // reading under which a present section replaces its state wholesale.
        std::vector<std::string> patterns;
        bool havePatterns = false;
        if (!readStringArray(config, "volatilePatterns", "volatilePatterns", patterns,
                             &havePatterns)) {
            return;
        }

        // canonicalization: { stripParams, forPathPrefixes, preserveQueryFor } —
        // the URL vocabulary CanonicalizeHttpUrlKey applies (see its doc block).
        // Presence of the object marks the vocabulary as configured, replacing the
        // built-in fallback entirely (empty arrays are honored as explicit policy).
        CanonicalizationConfig canon;
        bool haveCanon = false;
        v8::Local<v8::Value> canonVal;
        if (!config->Get(ctx, ToV8String(isolate, "canonicalization")).ToLocal(&canonVal)) {
            return;
        }
        if (!canonVal->IsUndefined()) {
            if (!canonVal->IsObject()) {
                throwTypeError("configureLoader: canonicalization must be an object");
                return;
            }
            v8::Local<v8::Object> canonObj = canonVal.As<v8::Object>();
            bool ignored = false;
            if (!readStringArray(canonObj, "stripParams", "canonicalization.stripParams",
                                 canon.stripParams, &ignored) ||
                !readStringArray(canonObj, "forPathPrefixes", "canonicalization.forPathPrefixes",
                                 canon.devPathPrefixes, &ignored) ||
                !readStringArray(canonObj, "preserveQueryFor", "canonicalization.preserveQueryFor",
                                 canon.preserveQueryPrefixes, &ignored)) {
                return;
            }
            haveCanon = true;
        }

        // ── Apply phase ──────────────────────────────────────────────────
        // Everything validated; from here nothing can fail on the caller's input.

        if (haveImportMap) {
            std::string installError;
            if (!loader::InstallImportMap(isolate, std::move(parsedMap), &installError)) {
                throwTypeError("configureLoader: " + installError);
                return;
            }
            TNS_DEBUG(Esm, "[ns:module configureLoader] import map set (%zu bytes)",
                           importMapBytes);
        }

        if (havePatterns) {
            TNS_DEBUG(Esm, "[ns:module configureLoader] %zu volatile patterns set",
                           patterns.size());
            loader::SetVolatilePatterns(isolate, std::move(patterns));
        }

        if (haveCanon) {
            loader::SetCanonicalizationConfig(isolate, std::move(canon));
        }
    } catch (NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (nativescript::common::JsError& e) {
        e.ThrowToV8(isolate);
    } catch (nativescript::common::Terminated& e) {
        e.ThrowToV8(isolate);
    } catch (std::exception& e) {
        NativeScriptException nsEx(std::string("Error: c++ exception: ") + e.what() + "\n");
        nsEx.ReThrowToV8();
    } catch (...) {
        NativeScriptException nsEx(std::string("Error: c++ exception!"));
        nsEx.ReThrowToV8();
    }
}

void InvalidateModulesCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    v8::HandleScope scope(isolate);
    v8::Local<v8::Context> ctx = isolate->GetCurrentContext();

    try {
        if (info.Length() < 1 || !info[0]->IsArray()) {
            isolate->ThrowException(v8::Exception::TypeError(
                    ToV8String(isolate, "invalidateModules expects an array of URL strings")));
            return;
        }

        v8::Local<v8::Array> urlsArray = info[0].As<v8::Array>();
        std::vector<std::string> urls;
        urls.reserve(urlsArray->Length());
        for (uint32_t index = 0; index < urlsArray->Length(); index++) {
            v8::Local<v8::Value> value;
            if (!urlsArray->Get(ctx, index).ToLocal(&value)) {
                return;
            }
            if (!value->IsString()) {
                isolate->ThrowException(v8::Exception::TypeError(ToV8String(
                        isolate,
                        "invalidateModules: urls[" + std::to_string(index) +
                                "] must be a string")));
                return;
            }
            urls.push_back(ArgConverter::ToString(isolate, value));
        }

        if (tns::LogCategoryEnabled(tns::LogCategory::Registry)) {
            TNS_DEBUG(Registry, "invalidate called urls.count=%zu", urls.size());
            size_t shown = 0;
            for (const auto& u : urls) {
                if (shown >= 32) break;
                TNS_DEBUG(Registry, "invalidate url[%zu]=%s", shown, u.c_str());
                shown++;
            }
            if (urls.size() > shown) {
                TNS_DEBUG(Registry, "invalidate (hidden %zu more URL(s))", urls.size() - shown);
            }
        }

        loader::InvalidateModules(isolate, ctx, urls);
    } catch (NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (nativescript::common::JsError& e) {
        e.ThrowToV8(isolate);
    } catch (nativescript::common::Terminated& e) {
        e.ThrowToV8(isolate);
    } catch (std::exception& e) {
        NativeScriptException nsEx(std::string("Error: c++ exception: ") + e.what() + "\n");
        nsEx.ReThrowToV8();
    } catch (...) {
        NativeScriptException nsEx(std::string("Error: c++ exception!"));
        nsEx.ReThrowToV8();
    }
}

void GetLoadedModuleUrlsCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    v8::HandleScope scope(isolate);
    v8::Local<v8::Context> ctx = isolate->GetCurrentContext();

    try {
        std::vector<std::string> urls = loader::GetLoadedModuleUrls(isolate);
        v8::Local<v8::Array> result = v8::Array::New(isolate, static_cast<int>(urls.size()));

        for (uint32_t index = 0; index < urls.size(); index++) {
            result->Set(ctx, index, ToV8String(isolate, urls[index])).FromMaybe(false);
        }

        info.GetReturnValue().Set(result);
    } catch (NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (nativescript::common::JsError& e) {
        e.ThrowToV8(isolate);
    } catch (nativescript::common::Terminated& e) {
        e.ThrowToV8(isolate);
    } catch (std::exception& e) {
        NativeScriptException nsEx(std::string("Error: c++ exception: ") + e.what() + "\n");
        nsEx.ReThrowToV8();
    } catch (...) {
        NativeScriptException nsEx(std::string("Error: c++ exception!"));
        nsEx.ReThrowToV8();
    }
}

// Debug-only: how the loader would fetch `url` — the active transport, the
// URL's host class and that class's concurrency cap.
void HttpFetchDiagnosticsCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    v8::Local<v8::Context> context = isolate->GetCurrentContext();
    if (info.Length() < 1 || !info[0]->IsString()) {
        isolate->ThrowException(v8::Exception::TypeError(
                ToV8String(isolate, "httpFetchDiagnostics expects a URL string")));
        return;
    }
    const ModuleFetchHostClass hostClass =
            ModuleFetchHostClassOf(ArgConverter::ToString(isolate, info[0]));
    v8::Local<v8::Object> result = v8::Object::New(isolate);
    if (!result->CreateDataProperty(context, ToV8String(isolate, "transport"),
                                    ToV8String(isolate, nativescript::common::platform::HttpTransport().Name()))
                 .FromMaybe(false) ||
        !result->CreateDataProperty(context, ToV8String(isolate, "hostClass"),
                                    ToV8String(isolate, ModuleFetchHostClassName(hostClass)))
                 .FromMaybe(false) ||
        !result->CreateDataProperty(
                        context, ToV8String(isolate, "concurrency"),
                        v8::Number::New(isolate, (double) ModuleFetchConcurrency(hostClass)))
                 .FromMaybe(false)) {
        return;
    }
    info.GetReturnValue().Set(result);
}

// Debug-only: forcePlatformHttpTransport(force) — process-wide, for every
// isolate, from the next fetch on.
void ForcePlatformHttpTransportCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    if (info.Length() < 1 || !info[0]->IsBoolean()) {
        isolate->ThrowException(v8::Exception::TypeError(
                ToV8String(isolate, "forcePlatformHttpTransport expects a boolean")));
        return;
    }
    SetForcePlatformModuleTransport(info[0]->BooleanValue(isolate));
}

void SetHttpCacheEnabledCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    if (info.Length() < 1 || !info[0]->IsBoolean()) {
        isolate->ThrowException(v8::Exception::TypeError(
                ToV8String(isolate, "setHttpCacheEnabled expects a boolean")));
        return;
    }
    SetModuleHttpCacheEnabled(info[0]->BooleanValue(isolate));
}

void ClearHttpCacheCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    const CacheOpResult cleared = ClearModuleHttpCache();
    if (!cleared.ok) {
        v8::Isolate* isolate = info.GetIsolate();
        isolate->ThrowException(v8::Exception::Error(ToV8String(
                isolate, cleared.error.empty() ? "Could not clear the HTTP module cache"
                                               : cleared.error)));
    }
}

}  // namespace

bool BuildNsModuleBinding(v8::Local<v8::Context> context, v8::Local<v8::Object> binding) {
    v8::Isolate* isolate = v8::Isolate::GetCurrent();

    InstallDevFunction(isolate, context, binding, "configureLoader", ConfigureLoaderCallback);
    InstallDevFunction(isolate, context, binding, "invalidateModules", InvalidateModulesCallback);
    InstallDevFunction(isolate, context, binding, "getLoadedModuleUrls",
                       GetLoadedModuleUrlsCallback);
    InstallDevFunction(isolate, context, binding, "setHttpCacheEnabled",
                       SetHttpCacheEnabledCallback);
    InstallDevFunction(isolate, context, binding, "clearHttpCache", ClearHttpCacheCallback);

    if (!ModuleInternal::InstallCreateRequireBinding(context, binding)) {
        return false;
    }

    if (IsDebuggable()) {
        InstallDevFunction(isolate, context, binding, "httpFetchDiagnostics",
                           HttpFetchDiagnosticsCallback);
        InstallDevFunction(isolate, context, binding, "forcePlatformHttpTransport",
                           ForcePlatformHttpTransportCallback);

        auto canonicalizeCb = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
            v8::Isolate* iso = info.GetIsolate();
            try {
                if (info.Length() < 1 || !info[0]->IsString()) {
                    iso->ThrowException(v8::Exception::TypeError(
                            ToV8String(iso, "canonicalizeHttpUrlKey expects a URL string")));
                    return;
                }
                std::string key = CanonicalizeHttpUrlKey(ArgConverter::ToString(iso, info[0]));
                info.GetReturnValue().Set(ToV8String(iso, key));
            } catch (NativeScriptException& e) {
                e.ReThrowToV8();
            } catch (nativescript::common::JsError& e) {
                e.ThrowToV8(iso);
            } catch (nativescript::common::Terminated& e) {
                e.ThrowToV8(iso);
            } catch (std::exception& e) {
                NativeScriptException nsEx(std::string("Error: c++ exception: ") + e.what() +
                                           "\n");
                nsEx.ReThrowToV8();
            } catch (...) {
                NativeScriptException nsEx(std::string("Error: c++ exception!"));
                nsEx.ReThrowToV8();
            }
        };
        v8::Local<v8::Function> fn;
        if (!v8::Function::New(context, canonicalizeCb).ToLocal(&fn)) {
            // The member is absent-by-design in release, but a debug build
            // must not report the binding built with a pending exception.
            return false;
        }
        {
            fn->SetName(ToV8String(isolate, "canonicalizeHttpUrlKey"));
            if (!binding
                         ->CreateDataProperty(context, ToV8String(isolate, "canonicalizeHttpUrlKey"),
                                              fn)
                         .FromMaybe(false)) {
                return false;
            }
        }

        // The release allowlist rule, which debug builds never apply to
        // fetches. `url` is spelled as the loader spells the URL it fetches,
        // and `entries` goes through the same loading as the
        // `security.remoteModuleAllowlist` config array.
        auto allowlistCb = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
            v8::Isolate* iso = info.GetIsolate();
            v8::Local<v8::Context> ctx = iso->GetCurrentContext();
            std::vector<std::optional<std::string>> entries;
            bool valid = info.Length() >= 2 && info[0]->IsString() && info[1]->IsArray();
            if (valid) {
                v8::Local<v8::Array> list = info[1].As<v8::Array>();
                for (uint32_t i = 0; valid && i < list->Length(); i++) {
                    v8::Local<v8::Value> item;
                    if (!list->Get(ctx, i).ToLocal(&item)) {
                        return;  // the element getter threw
                    }
                    valid = item->IsString();
                    if (valid) {
                        entries.push_back(ToExactUtf8(iso, item.As<v8::String>()));
                    }
                }
            }
            if (!valid) {
                iso->ThrowException(v8::Exception::TypeError(ToV8String(
                        iso,
                        "remoteUrlMatchesAllowlist expects a URL string and an array of strings")));
                return;
            }
            const std::string raw = ArgConverter::ToString(iso, info[0]);
            const std::string url = NormalizeHttpModuleUrl(raw);
            info.GetReturnValue().Set(RemoteUrlAllowedByAllowlist(
                    url.empty() ? raw : url, RemoteModuleAllowlistFromConfig(entries)));
        };
        v8::Local<v8::Function> allowlistFn;
        if (!v8::Function::New(context, allowlistCb).ToLocal(&allowlistFn)) {
            return false;
        }
        allowlistFn->SetName(ToV8String(isolate, "remoteUrlMatchesAllowlist"));
        if (!binding
                     ->CreateDataProperty(context,
                                          ToV8String(isolate, "remoteUrlMatchesAllowlist"),
                                          allowlistFn)
                     .FromMaybe(false)) {
            return false;
        }

        auto statsCb = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
            v8::Isolate* iso = info.GetIsolate();
            v8::Local<v8::Context> ctx = iso->GetCurrentContext();
            const loader::StreamedCompileStats counters = loader::GetStreamedCompileStats();
            const std::pair<const char*, double> fields[] = {
                    {"finalized", (double) counters.finalized},
                    {"discarded", (double) counters.discarded},
                    {"fellBack", (double) counters.fellBack},
                    {"running", (double) counters.running},
                    {"teardownWaits", (double) counters.teardownWaits},
            };
            v8::Local<v8::Object> stats = v8::Object::New(iso);
            for (const auto& field : fields) {
                if (!stats->CreateDataProperty(ctx, ToV8String(iso, field.first),
                                               v8::Number::New(iso, field.second))
                             .FromMaybe(false)) {
                    return;
                }
            }
            info.GetReturnValue().Set(stats);
        };
        v8::Local<v8::Function> statsFn;
        if (!v8::Function::New(context, statsCb).ToLocal(&statsFn)) {
            return false;
        }
        statsFn->SetName(ToV8String(isolate, "streamedCompileStats"));
        if (!binding
                     ->CreateDataProperty(context, ToV8String(isolate, "streamedCompileStats"),
                                          statsFn)
                     .FromMaybe(false)) {
            return false;
        }
    }

    return true;
}

}  // namespace tns

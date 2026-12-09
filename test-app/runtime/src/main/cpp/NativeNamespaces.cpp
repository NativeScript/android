#include "NativeNamespaces.h"

#include <memory>
#include <string_view>
#include <unordered_map>
#include <vector>

#include "ArgConverter.h"
#include "MetadataNode.h"
#include "NativeScriptException.h"
#include "RuntimeState.h"
#include "ns/JsError.h"

using namespace v8;

namespace tns {

namespace {

using Lookup = MetadataNode::PackageMemberLookup;

constexpr std::string_view kPrefix = "ns:native/";
constexpr std::string_view kPlatform = "android";
constexpr std::string_view kSharedPlatform = "shared";

enum class NamespaceKind {
    // A JVM package of this platform's metadata.
    kPlatform,
    /*
     * `ns:native/shared/<library>`: a cross-platform native library a plugin
     * declares. Android's metadata describes JVM types only, so every name in
     * one is absent.
     */
    kShared,
    // Another platform's namespace, where every name is absent.
    kOtherPlatform,
};

struct Namespace {
    std::string specifier;
    std::string package;
    NamespaceKind kind;
    // Filled once per runtime; null when the static metadata has no such
    // package, and then nothing resolves in it.
    MetadataNode* node = nullptr;
};

struct ParsedSpecifier {
    Namespace ns;
    std::string symbol;
};

std::vector<std::string_view> SplitOn(std::string_view text, char separator) {
    std::vector<std::string_view> parts;
    size_t start = 0;
    while (true) {
        size_t at = text.find(separator, start);
        parts.push_back(text.substr(start, at == std::string_view::npos ? at : at - start));
        if (at == std::string_view::npos) {
            return parts;
        }
        start = at + 1;
    }
}

/*
 * Parses `ns:native/<platform>/<namespace>`, or with `withSymbol` the resolve()
 * form `ns:native/<platform>/<namespace>/<Name>`. On failure returns false with
 * `error` set.
 */
bool ParseSpecifier(const std::string& specifier, bool withSymbol, ParsedSpecifier& out,
                    std::string& error) {
    std::string_view view(specifier);
    if (view.substr(0, kPrefix.size()) != kPrefix) {
        error = "'" + specifier + "' is not an ns:native specifier";
        return false;
    }
    std::vector<std::string_view> segments = SplitOn(view.substr(kPrefix.size()), '/');
    bool anyEmpty = false;
    for (std::string_view segment : segments) {
        anyEmpty = anyEmpty || segment.empty();
    }

    size_t expected = withSymbol ? 3 : 2;
    if (!anyEmpty && segments.size() == 3 && !withSymbol) {
        error = "'" + specifier + "' names a single symbol: import its namespace 'ns:native/" +
                std::string(segments[0]) + "/" + std::string(segments[1]) +
                "', or call resolve('" + specifier + "') from 'ns:native'";
        return false;
    }
    if (anyEmpty || segments.size() != expected) {
        error = withSymbol ? "resolve() expects 'ns:native/<platform>/<namespace>/<Name>', got '" +
                             specifier + "'"
                           : "'" + specifier +
                             "' is not a native namespace: name one, as in "
                             "'ns:native/<platform>/<namespace>' (for example "
                             "'ns:native/android/android.view')";
        return false;
    }

    std::string_view platform = segments[0];
    out.ns.kind = platform == kPlatform         ? NamespaceKind::kPlatform
                  : platform == kSharedPlatform ? NamespaceKind::kShared
                                                : NamespaceKind::kOtherPlatform;
    out.ns.package = std::string(segments[1]);
    out.ns.specifier = specifier.substr(0, kPrefix.size() + platform.size() + 1 + segments[1].size());
    out.symbol = withSymbol ? std::string(segments[2]) : std::string();
    return true;
}

std::string AbsentMessage(const Namespace& ns, const std::string& name, Lookup lookup) {
    if (ns.kind != NamespaceKind::kPlatform) {
        return "'" + name + "' from '" + ns.specifier + "' is not available on " +
               std::string(kPlatform);
    }
    if (ns.node == nullptr) {
        return "'" + ns.specifier + "' is not a package in this app's metadata";
    }
    if (lookup == Lookup::kMissingAtRuntime) {
        return "'" + name + "' from '" + ns.specifier +
               "' is in this app's metadata but missing at runtime (added in a later API level, "
               "or removed from the build)";
    }
    return "'" + name + "' from '" + ns.specifier +
           "' is not in this app's metadata (excluded, or not a class this package declares)";
}

// The value `path` names in `ns`; kAbsent too when `ns` resolves nothing.
Lookup Materialize(Isolate* isolate, const Namespace& ns, const std::vector<std::string>& path,
                   Local<Value>& out) {
    if (ns.node == nullptr) {
        return Lookup::kAbsent;
    }
    return MetadataNode::ResolvePackageMember(isolate, ns.node, path, out);
}

/*
 * Runs `body` at a V8 entry point, where no C++ exception may escape. False
 * when it threw, with the exception pending in JS.
 */
template <typename Body>
bool RunGuarded(Isolate* isolate, Body&& body) {
    TryCatch tc(isolate);
    try {
        body();
    } catch (NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (nativescript::common::JsError& e) {
        e.ThrowToV8(isolate);
    } catch (nativescript::common::Terminated& e) {
        e.ThrowToV8(isolate);
    } catch (std::exception& e) {
        NativeScriptException nsEx(std::string("Error: c++ exception: ") + e.what());
        nsEx.ReThrowToV8();
    } catch (...) {
        NativeScriptException nsEx(std::string("Error: c++ exception!"));
        nsEx.ReThrowToV8();
    }
    if (tc.HasCaught()) {
        tc.ReThrow();
        return false;
    }
    return true;
}

struct NativeNamespaceState {
    Global<ObjectTemplate> namespaceTemplate;
    /*
     * Keyed by canonical specifier. Namespace objects point at their
     * description through internal field 0, so descriptions live as long as
     * the state.
     */
    std::unordered_map<std::string, std::unique_ptr<Namespace>> namespaces;
    std::unordered_map<std::string, Global<Object>> objects;
    std::unordered_map<std::string, Global<Module>> modules;
    // The (namespace, name) being memoized as an own property of its namespace
    // object: defining it re-enters the interceptors before the property exists.
    const Namespace* memoizing = nullptr;
    std::string memoizingName;
};

NativeNamespaceState* GetState(Isolate* isolate) {
    return RuntimeState::For<NativeNamespaceState>(isolate);
}

const Namespace* GetNamespace(NativeNamespaceState* state, const Namespace& parsed) {
    auto it = state->namespaces.find(parsed.specifier);
    if (it != state->namespaces.end()) {
        return it->second.get();
    }
    auto description = std::make_unique<Namespace>(parsed);
    if (description->kind == NamespaceKind::kPlatform) {
        description->node = MetadataNode::FindStaticPackage(description->package);
    }
    const Namespace* result = description.get();
    state->namespaces.emplace(parsed.specifier, std::move(description));
    return result;
}

const Namespace* NamespaceOf(Local<Object> holder) {
    return static_cast<const Namespace*>(
            holder->GetAlignedPointerFromInternalField(0, v8::kEmbedderDataTypeTagDefault));
}

bool IsMemoizing(NativeNamespaceState* state, const Namespace* ns, Local<v8::Name> property) {
    if (state == nullptr || state->memoizing != ns || !property->IsString()) {
        return false;
    }
    return ArgConverter::ConvertToString(property.As<v8::String>()) == state->memoizingName;
}

Intercepted NamespaceGetter(Local<v8::Name> property, const PropertyCallbackInfo<Value>& info) {
    if (!property->IsString()) {
        return Intercepted::kNo;
    }
    Isolate* isolate = info.GetIsolate();
    Local<Object> holder = info.Holder();
    const Namespace* ns = NamespaceOf(holder);
    NativeNamespaceState* state = GetState(isolate);
    if (ns == nullptr || state == nullptr || IsMemoizing(state, ns, property)) {
        return Intercepted::kNo;
    }

    std::string name = ArgConverter::ConvertToString(property.As<v8::String>());
    Local<Value> value;
    Lookup lookup = Lookup::kAbsent;
    if (!RunGuarded(isolate, [&] { lookup = Materialize(isolate, *ns, {name}, value); })) {
        return Intercepted::kYes;
    }
    if (lookup != Lookup::kFound) {
        return Intercepted::kNo;
    }

    // A real own property, which the kNonMasking interceptor never sees again.
    {
        TryCatch tc(isolate);
        state->memoizing = ns;
        state->memoizingName = name;
        (void) holder->DefineOwnProperty(
                isolate->GetCurrentContext(), property, value,
                static_cast<PropertyAttribute>(ReadOnly | DontEnum | DontDelete));
        state->memoizing = nullptr;
        state->memoizingName.clear();
    }
    info.GetReturnValue().Set(value);
    return Intercepted::kYes;
}

Intercepted Reject(const std::string& name, const char* verb,
                   const PropertyCallbackInfo<v8::Boolean>& info) {
    Isolate* isolate = info.GetIsolate();
    info.GetReturnValue().Set(false);
    if (info.ShouldThrowOnError()) {
        const Namespace* ns = NamespaceOf(info.Holder());
        std::string specifier = ns != nullptr ? ns->specifier : "ns:native";
        isolate->ThrowException(Exception::TypeError(ArgConverter::ConvertToV8String(
                isolate, std::string("Cannot ") + verb + " '" + name + "' on '" + specifier +
                                 "': ns:native namespaces are read-only")));
    }
    return Intercepted::kYes;
}

// Both the setter and the definer: V8 routes a define of a new property
// through the setter interceptor too, so the memoizing define passes both.
Intercepted RejectWrite(Local<v8::Name> property, const PropertyCallbackInfo<v8::Boolean>& info) {
    Isolate* isolate = info.GetIsolate();
    if (IsMemoizing(GetState(isolate), NamespaceOf(info.Holder()), property)) {
        return Intercepted::kNo;
    }
    return Reject(property->IsString() ? ArgConverter::ConvertToString(property.As<v8::String>())
                                       : "a symbol",
                  "define", info);
}

Intercepted NamespaceSetter(Local<v8::Name> property, Local<Value> value,
                            const PropertyCallbackInfo<v8::Boolean>& info) {
    return RejectWrite(property, info);
}

Intercepted NamespaceDefiner(Local<v8::Name> property, const PropertyDescriptor& desc,
                             const PropertyCallbackInfo<v8::Boolean>& info) {
    return RejectWrite(property, info);
}

// A member nothing has read yet is no own property, so V8 would report its
// deletion as done.
Intercepted NamespaceDeleter(Local<v8::Name> property,
                             const PropertyCallbackInfo<v8::Boolean>& info) {
    if (!property->IsString()) {
        return Intercepted::kNo;
    }
    Isolate* isolate = info.GetIsolate();
    const Namespace* ns = NamespaceOf(info.Holder());
    if (ns == nullptr) {
        return Intercepted::kNo;
    }
    std::string name = ArgConverter::ConvertToString(property.As<v8::String>());
    Local<Value> value;
    Lookup lookup = Lookup::kAbsent;
    if (!RunGuarded(isolate, [&] { lookup = Materialize(isolate, *ns, {name}, value); })) {
        return Intercepted::kYes;
    }
    if (lookup != Lookup::kFound) {
        return Intercepted::kNo;
    }
    return Reject(name, "delete", info);
}

Intercepted IndexedSetter(uint32_t index, Local<Value> value,
                          const PropertyCallbackInfo<v8::Boolean>& info) {
    return Reject(std::to_string(index), "define", info);
}

Intercepted IndexedDefiner(uint32_t index, const PropertyDescriptor& desc,
                           const PropertyCallbackInfo<v8::Boolean>& info) {
    return Reject(std::to_string(index), "define", info);
}

// `in` and hasOwnProperty: present exactly when a read finds a value.
Intercepted NamespaceQuery(Local<v8::Name> property, const PropertyCallbackInfo<Integer>& info) {
    if (!property->IsString()) {
        return Intercepted::kNo;
    }
    Isolate* isolate = info.GetIsolate();
    const Namespace* ns = NamespaceOf(info.Holder());
    if (ns == nullptr || IsMemoizing(GetState(isolate), ns, property)) {
        return Intercepted::kNo;
    }
    std::string name = ArgConverter::ConvertToString(property.As<v8::String>());
    Local<Value> value;
    Lookup lookup = Lookup::kAbsent;
    if (!RunGuarded(isolate, [&] { lookup = Materialize(isolate, *ns, {name}, value); })) {
        return Intercepted::kYes;
    }
    if (lookup != Lookup::kFound) {
        return Intercepted::kNo;
    }
    info.GetReturnValue().Set(static_cast<int32_t>(ReadOnly | DontEnum | DontDelete));
    return Intercepted::kYes;
}

MaybeLocal<Object> GetOrCreateNamespace(Local<Context> context, const Namespace& parsed) {
    Isolate* isolate = v8::Isolate::GetCurrent();
    NativeNamespaceState* state = GetState(isolate);
    if (state == nullptr) {
        return MaybeLocal<Object>();
    }
    auto it = state->objects.find(parsed.specifier);
    if (it != state->objects.end()) {
        return it->second.Get(isolate);
    }

    if (state->namespaceTemplate.IsEmpty()) {
        Local<FunctionTemplate> constructor = FunctionTemplate::New(isolate);
        Local<ObjectTemplate> tmpl = constructor->InstanceTemplate();
        tmpl->SetInternalFieldCount(1);
        tmpl->SetHandler(NamedPropertyHandlerConfiguration(
                NamespaceGetter, NamespaceSetter, NamespaceQuery, NamespaceDeleter, nullptr,
                NamespaceDefiner, nullptr, Local<Value>(), PropertyHandlerFlags::kNonMasking));
        tmpl->SetHandler(IndexedPropertyHandlerConfiguration(
                nullptr, IndexedSetter, static_cast<IndexedPropertyQueryCallback>(nullptr),
                nullptr, nullptr, IndexedDefiner,
                static_cast<IndexedPropertyDescriptorCallback>(nullptr)));
        // kNonMasking: the interceptor only answers for names the prototype
        // chain lacks, so the chain must stay Object.prototype.
        tmpl->SetImmutableProto();
        // Instances inherit the constructor's `prototype`. V8 makes that a
        // fresh extensible object, and anything written to it would shadow
        // every member nothing has read yet, so point it at
        // Object.prototype before the first instance exists.
        Local<Function> function;
        Local<Value> objectPrototype = Object::New(isolate)->GetPrototypeV2();
        if (!constructor->GetFunction(context).ToLocal(&function) ||
            function->Set(context, ArgConverter::ConvertToV8String(isolate, "prototype"),
                          objectPrototype).IsNothing()) {
            return MaybeLocal<Object>();
        }
        state->namespaceTemplate.Reset(isolate, tmpl);
    }

    Local<Object> object;
    if (!state->namespaceTemplate.Get(isolate)->NewInstance(context).ToLocal(&object)) {
        return MaybeLocal<Object>();
    }
    const Namespace* description = GetNamespace(state, parsed);
    object->SetAlignedPointerInInternalField(0, const_cast<Namespace*>(description),
                                             v8::kEmbedderDataTypeTagDefault);
    state->objects.emplace(parsed.specifier, Global<Object>(isolate, object));
    return object;
}

bool ArgumentSpecifier(const FunctionCallbackInfo<Value>& info, const char* function,
                       std::string& specifier) {
    Isolate* isolate = info.GetIsolate();
    if (info.Length() < 1 || !info[0]->IsString()) {
        isolate->ThrowException(Exception::TypeError(ArgConverter::ConvertToV8String(
                isolate, std::string(function) + "() expects an ns:native specifier string")));
        return false;
    }
    specifier = ArgConverter::ConvertToString(info[0].As<v8::String>());
    return true;
}

void NamespaceCallback(const FunctionCallbackInfo<Value>& info) {
    Isolate* isolate = info.GetIsolate();
    std::string specifier;
    if (!ArgumentSpecifier(info, "namespace", specifier)) {
        return;
    }
    ParsedSpecifier parsed;
    std::string error;
    if (!ParseSpecifier(specifier, false, parsed, error)) {
        isolate->ThrowException(
                Exception::TypeError(ArgConverter::ConvertToV8String(isolate, error)));
        return;
    }
    RunGuarded(isolate, [&] {
        Local<Object> object;
        if (GetOrCreateNamespace(isolate->GetCurrentContext(), parsed.ns).ToLocal(&object)) {
            info.GetReturnValue().Set(object);
        }
    });
}

void Resolve(const FunctionCallbackInfo<Value>& info, bool throwIfAbsent) {
    Isolate* isolate = info.GetIsolate();
    std::string specifier;
    if (!ArgumentSpecifier(info, throwIfAbsent ? "resolve" : "tryResolve", specifier)) {
        return;
    }
    ParsedSpecifier parsed;
    std::string error;
    if (!ParseSpecifier(specifier, true, parsed, error)) {
        isolate->ThrowException(
                Exception::TypeError(ArgConverter::ConvertToV8String(isolate, error)));
        return;
    }
    NativeNamespaceState* state = GetState(isolate);
    if (state == nullptr) {
        return;
    }

    // Nested types are `Outer.Inner`.
    std::vector<std::string> path;
    for (std::string_view part : SplitOn(parsed.symbol, '.')) {
        path.emplace_back(part);
    }
    RunGuarded(isolate, [&] {
        const Namespace& ns = *GetNamespace(state, parsed.ns);
        Local<Value> value;
        Lookup lookup;
        {
            // A nested type's property read can throw; that error is the answer.
            TryCatch tc(isolate);
            lookup = Materialize(isolate, ns, path, value);
            if (tc.HasCaught()) {
                tc.ReThrow();
                return;
            }
        }
        if (lookup == Lookup::kFound) {
            info.GetReturnValue().Set(value);
        } else if (throwIfAbsent) {
            isolate->ThrowException(Exception::Error(ArgConverter::ConvertToV8String(
                    isolate, AbsentMessage(ns, parsed.symbol, lookup))));
        }
    });
}

void ResolveCallback(const FunctionCallbackInfo<Value>& info) {
    Resolve(info, true);
}

void TryResolveCallback(const FunctionCallbackInfo<Value>& info) {
    Resolve(info, false);
}

MaybeLocal<Module> NoDependencies(Local<Context> context, Local<v8::String> specifier,
                                  Local<FixedArray> import_attributes, Local<Module> referrer) {
    return MaybeLocal<Module>();
}

MaybeLocal<Value> EvaluateNamespaceModule(Local<Context> context, Local<Module> module) {
    Isolate* isolate = v8::Isolate::GetCurrent();
    std::string specifier =
            ArgConverter::ConvertToString(module->GetResourceName().As<v8::String>());
    ParsedSpecifier parsed;
    std::string error;
    if (!ParseSpecifier(specifier, false, parsed, error)) {
        isolate->ThrowException(Exception::Error(ArgConverter::ConvertToV8String(isolate, error)));
        return MaybeLocal<Value>();
    }
    Local<Object> object;
    bool exported = false;
    if (!RunGuarded(isolate, [&] {
            exported = GetOrCreateNamespace(context, parsed.ns).ToLocal(&object) &&
                       module->SetSyntheticModuleExport(
                                     isolate, ArgConverter::ConvertToV8String(isolate, "default"),
                                     object)
                               .IsJust();
        }) ||
        !exported) {
        return MaybeLocal<Value>();
    }
    Local<Promise::Resolver> resolver;
    if (!Promise::Resolver::New(context).ToLocal(&resolver) ||
        !resolver->Resolve(context, v8::Undefined(isolate)).FromMaybe(false)) {
        return MaybeLocal<Value>();
    }
    return resolver->GetPromise();
}

}  // namespace

bool NativeNamespaces::IsNamespaceSpecifier(const std::string& specifier) {
    return std::string_view(specifier).substr(0, kPrefix.size()) == kPrefix;
}

MaybeLocal<Module> NativeNamespaces::GetModule(Local<Context> context,
                                               const std::string& specifier) {
    Isolate* isolate = v8::Isolate::GetCurrent();
    ParsedSpecifier parsed;
    std::string error;
    if (!ParseSpecifier(specifier, false, parsed, error)) {
        isolate->ThrowException(Exception::Error(ArgConverter::ConvertToV8String(isolate, error)));
        return MaybeLocal<Module>();
    }
    NativeNamespaceState* state = GetState(isolate);
    if (state == nullptr) {
        return MaybeLocal<Module>();
    }
    const std::string& canonical = parsed.ns.specifier;
    auto it = state->modules.find(canonical);
    if (it != state->modules.end()) {
        Local<Module> cached = it->second.Get(isolate);
        if (cached->GetStatus() != Module::kErrored) {
            return cached;
        }
        state->modules.erase(it);
    }

    Local<v8::String> exportNames[] = {ArgConverter::ConvertToV8String(isolate, "default")};
    Local<Module> module = Module::CreateSyntheticModule(
            isolate, ArgConverter::ConvertToV8String(isolate, canonical),
            MemorySpan<const Local<v8::String>>(exportNames, 1), EvaluateNamespaceModule);
    // No dependencies and no user code: importers only ever see it evaluated.
    if (!module->InstantiateModule(context, &NoDependencies).FromMaybe(false) ||
        module->Evaluate(context).IsEmpty()) {
        return MaybeLocal<Module>();
    }
    state->modules.emplace(canonical, Global<Module>(isolate, module));
    return module;
}

MaybeLocal<Object> NativeNamespaces::Binding(Local<Context> context) {
    Isolate* isolate = v8::Isolate::GetCurrent();
    Local<Object> binding = Object::New(isolate);
    struct Entry {
        const char* name;
        FunctionCallback callback;
    };
    constexpr Entry kEntries[] = {
            {"namespace", NamespaceCallback},
            {"resolve", ResolveCallback},
            {"tryResolve", TryResolveCallback},
    };
    for (const Entry& entry : kEntries) {
        Local<v8::Function> function;
        Local<v8::String> name = ArgConverter::ConvertToV8String(isolate, entry.name);
        if (!v8::Function::New(context, entry.callback, Local<Value>(), 1,
                               ConstructorBehavior::kThrow)
                     .ToLocal(&function)) {
            return MaybeLocal<Object>();
        }
        function->SetName(name);
        if (!binding->CreateDataProperty(context, name, function).FromMaybe(false)) {
            return MaybeLocal<Object>();
        }
    }
    return binding;
}

}  // namespace tns

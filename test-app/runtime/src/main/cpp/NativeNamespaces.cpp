#include "NativeNamespaces.h"

#include <memory>
#include <string_view>
#include <unordered_map>
#include <vector>

#include "ArgConverter.h"
#include "Constants.h"
#include "MetadataNode.h"
#include "NativeScriptException.h"
#include "RuntimeState.h"
#include "ns/JsError.h"
#include "ns/native/Library.h"

using namespace v8;

namespace tns {

namespace {

namespace native = nativescript::common::native;

using Lookup = MetadataNode::PackageMemberLookup;

constexpr std::string_view kPrefix = "ns:native/";
constexpr std::string_view kPlatform = "android";
constexpr std::string_view kSharedPlatform = "shared";

enum class NamespaceKind {
    // A JVM package of this platform's metadata, or one of the app's C libraries.
    kPlatform,
    // `ns:native/shared/<library>`: the C library this platform has under that
    // name, never a package.
    kShared,
    // Another platform's namespace, where every name is absent.
    kOtherPlatform,
};

struct Namespace {
    std::string specifier;
    std::string package;
    NamespaceKind kind;
    // Filled once per runtime. A namespace has one of the two at most; without
    // either, nothing resolves in it.
    MetadataNode* node = nullptr;
    native::Library* library = nullptr;
};

// What a name in a namespace turned out to be.
struct Resolution {
    Lookup lookup = Lookup::kAbsent;
    Local<Value> value;
    // False for a C variable, which every read reads again.
    bool isConstant = true;
    // Why a C declaration the metadata has is absent, completing "'name' ".
    std::string reason;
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

std::string AbsentMessage(const Namespace& ns, const std::string& name,
                          const Resolution& resolution) {
    if (ns.library != nullptr) {
        return "'" + name + "' from '" + ns.specifier + "' " +
               (resolution.reason.empty() ? "is not declared in its headers"
                                          : resolution.reason);
    }
    if (ns.kind == NamespaceKind::kShared) {
        return "'" + name + "' from '" + ns.specifier +
               "' is not available on android: this app has no metadata for the library";
    }
    if (ns.kind == NamespaceKind::kOtherPlatform) {
        return "'" + name + "' from '" + ns.specifier + "' is not available on " +
               std::string(kPlatform);
    }
    if (ns.node == nullptr) {
        return "'" + ns.specifier + "' is not a package or a C library in this app's metadata";
    }
    if (resolution.lookup == Lookup::kMissingAtRuntime) {
        return "'" + name + "' from '" + ns.specifier +
               "' is in this app's metadata but missing at runtime (added in a later API level, "
               "or removed from the build)";
    }
    return "'" + name + "' from '" + ns.specifier +
           "' is not in this app's metadata (excluded, or not a class this package declares)";
}

Resolution ReadLibrary(Isolate* isolate, native::Library* library, const std::string& name) {
    native::Member member = native::GetMember(isolate->GetCurrentContext(), library, name);
    Resolution result;
    result.value = member.value;
    result.isConstant = member.isConstant;
    result.reason = std::move(member.reason);
    switch (member.status) {
        case native::MemberStatus::kFound:
            result.lookup = Lookup::kFound;
            break;
        case native::MemberStatus::kNoSymbol:
            result.lookup = Lookup::kMissingAtRuntime;
            break;
        case native::MemberStatus::kAbsent:
        case native::MemberStatus::kUnsupported:
            break;
    }
    return result;
}

// What `path` names in `ns`.
Resolution Materialize(Isolate* isolate, const Namespace& ns,
                       const std::vector<std::string>& path) {
    Resolution result;
    if (ns.node != nullptr) {
        result.lookup = MetadataNode::ResolvePackageMember(isolate, ns.node, path, result.value);
    } else if (ns.library != nullptr && path.size() == 1) {
        // Nothing in C is nested.
        result = ReadLibrary(isolate, ns.library, path[0]);
    }
    return result;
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

/*
 * A library's `shared` specifier gives its `android` namespace, so both have one
 * object. Throws JsError when the namespace is a C library whose metadata is
 * unusable.
 */
const Namespace* GetNamespace(Isolate* isolate, NativeNamespaceState* state,
                              const Namespace& parsed) {
    if (parsed.kind == NamespaceKind::kShared) {
        Namespace platform;
        platform.kind = NamespaceKind::kPlatform;
        platform.package = parsed.package;
        platform.specifier =
                std::string(kPrefix) + std::string(kPlatform) + "/" + parsed.package;
        const Namespace* own = GetNamespace(isolate, state, platform);
        if (own->library != nullptr) {
            return own;
        }
    }
    auto it = state->namespaces.find(parsed.specifier);
    if (it != state->namespaces.end()) {
        return it->second.get();
    }
    auto description = std::make_unique<Namespace>(parsed);
    if (description->kind == NamespaceKind::kPlatform) {
        description->node = MetadataNode::FindStaticPackage(description->package);
        if (description->node == nullptr) {
            description->library = native::OpenLibrary(
                    isolate, Constants::NATIVE_METADATA_PATH + description->package + ".bin",
                    description->specifier.substr(kPrefix.size()));
        }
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
    Resolution member;
    if (!RunGuarded(isolate, [&] { member = Materialize(isolate, *ns, {name}); })) {
        return Intercepted::kYes;
    }
    if (member.lookup != Lookup::kFound) {
        return Intercepted::kNo;
    }

    // A real own property, which the kNonMasking interceptor never sees again.
    if (member.isConstant) {
        TryCatch tc(isolate);
        state->memoizing = ns;
        state->memoizingName = name;
        (void) holder->DefineOwnProperty(
                isolate->GetCurrentContext(), property, member.value,
                static_cast<PropertyAttribute>(ReadOnly | DontEnum | DontDelete));
        state->memoizing = nullptr;
        state->memoizingName.clear();
    }
    info.GetReturnValue().Set(member.value);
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
    Resolution member;
    if (!RunGuarded(isolate, [&] { member = Materialize(isolate, *ns, {name}); })) {
        return Intercepted::kYes;
    }
    if (member.lookup != Lookup::kFound) {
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
    Resolution member;
    if (!RunGuarded(isolate, [&] { member = Materialize(isolate, *ns, {name}); })) {
        return Intercepted::kYes;
    }
    if (member.lookup != Lookup::kFound) {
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
    const Namespace* description = GetNamespace(isolate, state, parsed);
    auto it = state->objects.find(description->specifier);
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
        Local<Value> objectPrototype = Object::New(isolate)->GetPrototype();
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
    object->SetAlignedPointerInInternalField(0, const_cast<Namespace*>(description),
                                             v8::kEmbedderDataTypeTagDefault);
    state->objects.emplace(description->specifier, Global<Object>(isolate, object));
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
        const Namespace& ns = *GetNamespace(isolate, state, parsed.ns);
        Resolution member;
        {
            // A nested type's property read can throw; that error is the answer.
            TryCatch tc(isolate);
            member = Materialize(isolate, ns, path);
            if (tc.HasCaught()) {
                tc.ReThrow();
                return;
            }
        }
        if (member.lookup == Lookup::kFound) {
            // A C enum is a new object each time it is read: answer with the one
            // the namespace object keeps.
            Local<Context> context = isolate->GetCurrentContext();
            Local<Object> object;
            if (ns.library != nullptr && member.isConstant && member.value->IsObject() &&
                !member.value->IsFunction() &&
                (!GetOrCreateNamespace(context, ns).ToLocal(&object) ||
                 !object->Get(context, ArgConverter::ConvertToV8String(isolate, parsed.symbol))
                          .ToLocal(&member.value))) {
                return;
            }
            info.GetReturnValue().Set(member.value);
        } else if (throwIfAbsent) {
            isolate->ThrowException(Exception::Error(ArgConverter::ConvertToV8String(
                    isolate, AbsentMessage(ns, parsed.symbol, member))));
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

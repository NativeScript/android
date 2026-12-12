/*
 * Native ES classes: `class X extends android.view.View {}` (NativeScript/rfcs#56).
 *
 * A class registers with Java the first time it is constructed, its `class` is read, or
 * NativeClass({ eager: true }) asks for it. Its Java class extends the Java class of its
 * parent: a Java class or interface, an extend()ed class, or another ES class, so the
 * Java hierarchy mirrors the JS one. The JS constructor runs for every instance:
 *
 * - `new X(options)`: super(options) reaches the Java base's constructor callback with
 *   new.target X (TryConstructESInstance), which creates the Java object with the
 *   positional arguments in options[initializer.args].
 * - Java creates the object (a manifest component, an inflated view, a restored
 *   fragment): the generated constructor has already run the Java super constructor by
 *   the time it reaches the runtime, which then runs `new X({ [initializer.native] })`
 *   (TryConstructESInstanceFromJava); super() links the instance to the Java object.
 */
#include "MetadataNode.h"

#include <android/log.h>

#include <algorithm>
#include <sstream>

#include "ArgConverter.h"
#include "CallbackHandlers.h"
#include "DispatchOverrides.h"
#include "NativeScriptException.h"
#include "NumericCasts.h"
#include "Runtime.h"
#include "Util.h"
#include "V8GlobalHelpers.h"
#include "V8StringConstants.h"
#include "WrapperLifetimeCanary.h"

using namespace v8;
using namespace std;

void ValidateDottedExtendName(const string& name);

namespace tns {

namespace {

Local<String> V8String(Isolate* isolate, const string& value) {
    return ArgConverter::ConvertToV8String(isolate, value);
}

// "<file>_<line>_<column>_" of where the class is defined, the shape of extend()'s
// call-site part of a class name.
string DefinitionLocation(Isolate* isolate, Local<Function> ctor) {
    auto resourceName = ctor->GetScriptOrigin().ResourceName();
    if (resourceName.IsEmpty() || !resourceName->IsString()) {
        return "unknown_location_";
    }
    stringstream location;
    location << MetadataNode::ExtendLocationFile(ArgConverter::ConvertToString(resourceName.As<String>())) << "_"
             << ctor->GetScriptLineNumber() + 1 << "_" << ctor->GetScriptColumnNumber() + 1 << "_";
    return location.str();
}

NativeScriptException TypeError(Isolate* isolate, const string& message) {
    return NativeScriptException(isolate, Exception::TypeError(V8String(isolate, message)), message);
}

string DottedName(string className) {
    std::replace(className.begin(), className.end(), '/', '.');
    return className;
}

string ClassDisplayName(Isolate* isolate, Local<Function> ctor) {
    string name = ArgConverter::ConvertToString(ctor->GetName().As<String>());
    return name.empty() ? "<anonymous>" : name;
}

Local<Value> GetOwnPrivate(Local<Context> context, Local<Object> object, Local<Private> key) {
    Local<Value> value;
    if (!object->GetPrivate(context, key).ToLocal(&value)) {
        return Local<Value>();
    }
    return value;
}

/*
 * NativeClass is required on every native subclass, but a missing one only warns: the
 * class still registers. Goes to the realm's console.warn, else to the native log.
 */
void WarnClass(Isolate* isolate, Local<Context> context, const string& message) {
    TryCatch tc(isolate);
    bool logged = false;
    Local<Value> console;
    if (context->Global()->Get(context, V8String(isolate, "console")).ToLocal(&console) && console->IsObject()) {
        Local<Value> warn;
        if (console.As<Object>()->Get(context, V8String(isolate, "warn")).ToLocal(&warn) && warn->IsFunction()) {
            Local<Value> argument = V8String(isolate, message);
            logged = !warn.As<Function>()->Call(context, console, 1, &argument).IsEmpty();
        }
    }
    if (!logged) {
        __android_log_print(ANDROID_LOG_WARN, "JS", "%s", message.c_str());
    }
}

// A NativeClass `name`: on Android, a Java class's fully qualified name.
void ValidateJavaClassName(Isolate* isolate, const string& name, const string& className) {
    if (name.find('.') == string::npos) {
        throw TypeError(isolate, "NativeClass: on Android, `name` must be a fully qualified Java class name, e.g. "
                                 "\"org.example.MainActivity\" (class \"" + className + "\" is named \"" + name + "\")");
    }
    ValidateDottedExtendName(name);
}

/*
 * Marks a class while it registers. Registration runs JS (static getters, accessors on the
 * prototype); a use of the class from there would otherwise register it a second time,
 * under another Java class.
 */
class RegistrationInProgress {
public:
    RegistrationInProgress(Isolate* isolate, Local<Context> context, Local<Function> ctor, Local<Private> key)
        : m_context(context), m_ctor(ctor), m_key(key) {
        auto marked = GetOwnPrivate(context, ctor, key);
        if (!marked.IsEmpty() && marked->IsTrue()) {
            throw TypeError(isolate, "NativeClass: class \"" + ClassDisplayName(isolate, ctor) +
                                     "\" was used by code that runs while it is being registered (a static "
                                     "getter, or an accessor on its prototype)");
        }
        (void) ctor->SetPrivate(context, key, True(isolate));
    }
    ~RegistrationInProgress() {
        (void) m_ctor->DeletePrivate(m_context, m_key);
    }
    RegistrationInProgress(const RegistrationInProgress&) = delete;
    RegistrationInProgress& operator=(const RegistrationInProgress&) = delete;

private:
    Local<Context> m_context;
    Local<Function> m_ctor;
    Local<Private> m_key;
};

}  // namespace

MetadataNode::ESClassState* MetadataNode::GetESClassState(Isolate* isolate) {
    auto cache = GetMetadataNodeCache(isolate);
    if (cache->ESClasses) {
        return cache->ESClasses.get();
    }

    auto context = isolate->GetCurrentContext();
    auto state = std::make_unique<ESClassState>();
    state->classData.Reset(isolate, Private::New(isolate, V8String(isolate, "nsESClass")));
    state->decorated.Reset(isolate, Private::New(isolate, V8String(isolate, "nsNativeClass")));
    state->javaName.Reset(isolate, Private::New(isolate, V8String(isolate, "nsNativeClassName")));
    state->interfaces.Reset(isolate, Private::New(isolate, V8String(isolate, "nsNativeClassInterfaces")));
    state->nativeInitSerial.Reset(isolate, Private::New(isolate, V8String(isolate, "nsNativeInit")));
    state->registering.Reset(isolate, Private::New(isolate, V8String(isolate, "nsNativeClassRegistering")));

    auto args = Symbol::New(isolate, V8String(isolate, "interop.initializer.args"));
    auto native = Symbol::New(isolate, V8String(isolate, "interop.initializer.native"));
    state->argsSymbol.Reset(isolate, args);
    state->nativeSymbol.Reset(isolate, native);

    auto initializer = Object::New(isolate);
    initializer->CreateDataProperty(context, V8String(isolate, "args"), args).Check();
    initializer->CreateDataProperty(context, V8String(isolate, "native"), native).Check();
    initializer->SetIntegrityLevel(context, IntegrityLevel::kFrozen).Check();
    state->initializer.Reset(isolate, initializer);
    state->objectPrototype.Reset(isolate, Object::New(isolate)->GetPrototype().As<Object>());

    auto registerInstance = FunctionTemplate::New(isolate, ESRegisterInstanceCallback, Local<Value>(),
                                                  Local<Signature>(), 0, ConstructorBehavior::kThrow)
                                    ->GetFunction(context)
                                    .ToLocalChecked();
    state->registerInstance.Reset(isolate, registerInstance);

    cache->ESClasses = std::move(state);
    return cache->ESClasses.get();
}

bool MetadataNode::AddESClassBindings(Local<Context> context, Local<Object> binding) {
    auto isolate = Isolate::GetCurrent();
    auto state = GetESClassState(isolate);

    Local<Function> mark;
    Local<Function> registerClass;
    if (!FunctionTemplate::New(isolate, MarkNativeClassCallback, Local<Value>(), Local<Signature>(), 0,
                               ConstructorBehavior::kThrow)
                 ->GetFunction(context)
                 .ToLocal(&mark) ||
        !FunctionTemplate::New(isolate, RegisterNativeClassCallback, Local<Value>(), Local<Signature>(), 0,
                               ConstructorBehavior::kThrow)
                 ->GetFunction(context)
                 .ToLocal(&registerClass)) {
        return false;
    }

    return binding->Set(context, V8String(isolate, "initializer"), state->initializer.Get(isolate)).FromMaybe(false) &&
           binding->Set(context, V8String(isolate, "markNativeClass"), mark).FromMaybe(false) &&
           binding->Set(context, V8String(isolate, "registerNativeClass"), registerClass).FromMaybe(false);
}

// markNativeClass(cls, name, interfaces): NativeClass ran on cls, after validating its options.
void MetadataNode::MarkNativeClassCallback(const FunctionCallbackInfo<Value>& info) {
    auto isolate = info.GetIsolate();
    auto context = isolate->GetCurrentContext();
    if (info.Length() < 1 || !info[0]->IsFunction()) {
        isolate->ThrowException(Exception::TypeError(V8String(isolate, "NativeClass decorates a class")));
        return;
    }

    auto state = GetESClassState(isolate);
    auto cls = info[0].As<Function>();
    if (cls->SetPrivate(context, state->decorated.Get(isolate), True(isolate)).IsNothing()) {
        return;
    }
    if (info.Length() > 1 && info[1]->IsString()) {
        if (cls->SetPrivate(context, state->javaName.Get(isolate), info[1]).IsNothing()) {
            return;
        }
        // Android creates some classes before any JS uses them, e.g. a manifest's activities.
        auto jniName = Util::ConvertFromCanonicalToJniName(ArgConverter::ConvertToString(info[1].As<String>()));
        auto& named = state->namedClasses[jniName];
        if (!named.IsEmpty() && !named.Get(isolate)->StrictEquals(cls)) {
            GetMetadataNodeCache(isolate)->SharedExtendedClasses.emplace(jniName, false);
        }
        named.Reset(isolate, cls);
    }
    if (info.Length() > 2 && info[2]->IsArray()) {
        (void) cls->SetPrivate(context, state->interfaces.Get(isolate), info[2]);
    }
}

// registerNativeClass(cls): NativeClass({ eager: true }).
void MetadataNode::RegisterNativeClassCallback(const FunctionCallbackInfo<Value>& info) {
    auto isolate = info.GetIsolate();
    try {
        if (info.Length() < 1 || !info[0]->IsFunction()) {
            throw TypeError(isolate, "NativeClass decorates a class");
        }
        auto cls = info[0].As<Function>();
        if (GetOrRegisterESClass(isolate, cls) == nullptr) {
            throw TypeError(isolate, "NativeClass: class \"" + ClassDisplayName(isolate, cls) +
                                     "\" does not extend a Java class or interface");
        }
    } catch (NativeScriptException& e) {
        e.ReThrowToV8();
    }
}

MetadataNode::ESClassData* MetadataNode::GetOrRegisterESClass(Isolate* isolate, Local<Function> ctor) {
    auto state = GetESClassState(isolate);
    auto context = isolate->GetCurrentContext();
    auto data = GetOwnPrivate(context, ctor, state->classData.Get(isolate));
    if (!data.IsEmpty() && data->IsExternal()) {
        return static_cast<ESClassData*>(data.As<External>()->Value(v8::kExternalPointerTypeTagDefault));
    }
    return RegisterESClass(isolate, ctor);
}

MetadataNode::ESClassData* MetadataNode::RegisterESClass(Isolate* isolate, Local<Function> ctor) {
    auto context = isolate->GetCurrentContext();
    auto state = GetESClassState(isolate);
    auto cache = GetMetadataNodeCache(isolate);

    auto parentValue = ctor->GetPrototype();
    if (!parentValue->IsFunction()) {
        return nullptr;
    }
    auto parent = parentValue.As<Function>();
    // Before the base registers: its warnings run JS, which can read this class.
    RegistrationInProgress registering(isolate, context, ctor, state->registering.Get(isolate));

    // The Java class this one extends, and the metadata node of the Java type at the root
    // of the hierarchy, which its instances are described by.
    string baseClassName;
    MetadataNode* node = nullptr;
    bool isInterface = false;

    auto parentData = GetOwnPrivate(context, parent, state->classData.Get(isolate));
    if (!parentData.IsEmpty() && parentData->IsExternal()) {
        auto parentES = static_cast<ESClassData*>(parentData.As<External>()->Value(v8::kExternalPointerTypeTagDefault));
        if (parentES->isInterface) {
            throw TypeError(isolate, "Class \"" + ClassDisplayName(isolate, ctor) +
                                     "\" extends an implementation of an interface, which cannot be extended");
        }
        baseClassName = parentES->ext->fullClassName;
        node = parentES->ext->node;
    } else if (auto typeMetadata = GetTypeMetadata(isolate, parent)) {
        auto extended = GetCachedExtendedClassData(isolate, typeMetadata->name);
        if (extended.extendedCtorFunction != nullptr) {
            // An extend()ed class.
            if (extended.node->IsNodeTypeInterface()) {
                throw TypeError(isolate, "Class \"" + ClassDisplayName(isolate, ctor) +
                                         "\" extends an implementation of an interface, which cannot be extended");
            }
            baseClassName = typeMetadata->name;
            node = extended.node;
        } else {
            node = GetOrCreate(typeMetadata->name);
            isInterface = node->IsNodeTypeInterface();
            baseClassName = node->m_name;
        }
    } else {
        // An ES class between this one and the Java type, or no Java type at all.
        auto parentES = GetOrRegisterESClass(isolate, parent);
        if (parentES == nullptr) {
            return nullptr;
        }
        if (parentES->isInterface) {
            throw TypeError(isolate, "Class \"" + ClassDisplayName(isolate, ctor) +
                                     "\" extends an implementation of an interface, which cannot be extended");
        }
        baseClassName = parentES->ext->fullClassName;
        node = parentES->ext->node;
    }

    string displayName = ClassDisplayName(isolate, ctor);
    // Emitted once the class is registered, so a console.warn that uses it gets the class.
    vector<string> warnings;

    Local<Value> prototypeValue;
    if (!ctor->Get(context, V8StringConstants::GetPrototype(isolate)).ToLocal(&prototypeValue) ||
        !prototypeValue->IsObject()) {
        throw TypeError(isolate, "Class \"" + displayName + "\" has no prototype object");
    }
    auto prototype = prototypeValue.As<Object>();

    // The generated Java class calls `init` with the constructor's arguments, a hook
    // extend() classes use for what the constructor does here.
    if (!isInterface && prototype->HasOwnProperty(context, V8String(isolate, "init")).FromMaybe(false)) {
        throw TypeError(isolate, "Class \"" + displayName + "\" defines init(), which the runtime calls as a "
                                 "constructor hook; put that code in the class's constructor, which runs for "
                                 "every instance");
    }

    if (GetOwnPrivate(context, ctor, state->decorated.Get(isolate)).IsEmpty() ||
        !GetOwnPrivate(context, ctor, state->decorated.Get(isolate))->IsTrue()) {
        warnings.push_back("NativeClass: class \"" + displayName +
                           "\" extends a native class but is not decorated with NativeClass. Every native "
                           "subclass must be: add @NativeClass, imported from \"ns:interop\", to its "
                           "declaration.");
    }
    string explicitName;
    auto javaName = GetOwnPrivate(context, ctor, state->javaName.Get(isolate));
    if (!javaName.IsEmpty() && javaName->IsString()) {
        explicitName = ArgConverter::ConvertToString(javaName.As<String>());
        ValidateJavaClassName(isolate, explicitName, displayName);
    }

    // `android.interfaces` wins. Without it, an interfaces array declared the legacy way
    // is still read, with a warning, until classes move to the option: a static
    // `interfaces`, or a prototype `interfaces`, which is what @Interfaces sets.
    auto interfaces = GetOwnPrivate(context, ctor, state->interfaces.Get(isolate));
    bool fromOptions = !interfaces.IsEmpty() && interfaces->IsArray();
    auto interfacesKey = V8String(isolate, "interfaces");
    const char* legacyForm = nullptr;
    Local<Value> legacyInterfaces;
    for (auto holder : {ctor.As<Object>(), prototype}) {
        if (!holder->HasOwnProperty(context, interfacesKey).FromMaybe(false)) {
            continue;
        }
        bool isLegacy;
        if (fromOptions) {
            // Ignored, so never read: an accessor counts without being called.
            Local<Value> descriptor;
            Local<Value> value;
            if (!holder->GetOwnPropertyDescriptor(context, interfacesKey).ToLocal(&descriptor) ||
                !descriptor->IsObject()) {
                throw NativeScriptException("Cannot read the interfaces of \"" + displayName + "\"");
            }
            auto descriptorObject = descriptor.As<Object>();
            auto valueKey = V8String(isolate, "value");
            isLegacy = !descriptorObject->HasOwnProperty(context, valueKey).FromMaybe(false) ||
                       (descriptorObject->Get(context, valueKey).ToLocal(&value) && value->IsArray());
        } else {
            if (!holder->Get(context, interfacesKey).ToLocal(&legacyInterfaces)) {
                throw NativeScriptException("Cannot read the interfaces of \"" + displayName + "\"");
            }
            isLegacy = legacyInterfaces->IsArray();
        }
        if (isLegacy) {
            legacyForm = holder == prototype ? "an interfaces on its prototype (what @Interfaces sets)"
                                             : "a static interfaces";
            break;
        }
    }
    if (legacyForm != nullptr) {
        if (fromOptions) {
            warnings.push_back("NativeClass: class \"" + displayName + "\" has " + legacyForm +
                               ", which is ignored because NativeClass({ android: { interfaces } }) sets "
                               "its interfaces. Remove it.");
        } else {
            warnings.push_back("NativeClass: class \"" + displayName + "\" declares its interfaces as " +
                               legacyForm + ", which is deprecated. Pass them as NativeClass({ android: { "
                               "interfaces: [...] } }) instead.");
            interfaces = legacyInterfaces;
        }
    }
    string interfacesSource = fromOptions ? "`android.interfaces`" : "the interfaces";

    vector<string> interfaceNames;
    if (!interfaces.IsEmpty() && interfaces->IsArray()) {
        auto array = interfaces.As<Array>();
        // Element getters can append; the list is what it held when reading began.
        uint32_t length = array->Length();
        for (uint32_t i = 0; i < length; i++) {
            Local<Value> element;
            if (!array->Get(context, i).ToLocal(&element)) {
                throw NativeScriptException("Cannot read the NativeClass interfaces of \"" + displayName + "\"");
            }
            auto typeMetadata = element->IsFunction() ? GetTypeMetadata(isolate, element.As<Function>()) : nullptr;
            if (typeMetadata == nullptr || !GetOrCreate(typeMetadata->name)->IsNodeTypeInterface()) {
                throw TypeError(isolate, "NativeClass: " + interfacesSource + " of \"" + displayName +
                                         "\" must list Java interfaces");
            }
            interfaceNames.push_back(DottedName(typeMetadata->name));
        }
    }

    vector<string> methodNames = CallbackHandlers::CollectESClassMethodNames(isolate, prototype);

    bool hasExplicitName = !explicitName.empty();
    string fullClassName;
    if (hasExplicitName) {
        fullClassName = explicitName;
    } else {
        auto jsName = ctor->GetName().As<String>();
        string nameSuffix = jsName->Length() > 0 && IsValidExtendName(jsName) ? ArgConverter::ConvertToString(jsName) : "";
        // A prebuilt binding class keeps the binding package in its name, which the
        // name of a class extending it must not repeat.
        string baseForName = baseClassName.compare(0, TNS_PREFIX.size(), TNS_PREFIX) == 0
                                     ? baseClassName.substr(TNS_PREFIX.size())
                                     : baseClassName;
        // Named after the class's definition site, as extend() names its class after the
        // call site: Java constructs a class by name, and must get this class's constructor.
        string siteClassName = TNS_PREFIX + CreateFullClassName(baseForName, DefinitionLocation(isolate, ctor) + nameSuffix);
        fullClassName = siteClassName;

        auto contentKeyedBindings = s_contentKeyedBindings.load(std::memory_order_acquire);
        if (contentKeyedBindings != nullptr && !isInterface) {
            string contentKey = CreateContentKey(baseClassName, interfaceNames, methodNames);
            string contentClassName = TNS_PREFIX + CreateFullClassName(
                    baseForName, nameSuffix.empty() ? contentKey : nameSuffix + "_" + contentKey);
            // Same members do not make the same class: the constructor differs. A content
            // name belongs to the first definition site that takes it.
            auto owner = cache->ContentNameOwners.find(contentClassName);
            bool taken = (owner != cache->ContentNameOwners.end() && owner->second != siteClassName) ||
                         contentKeyedBindings->collisions.count(DottedName(contentClassName)) > 0;
            if (!taken) {
                fullClassName = contentClassName;
                cache->ContentNameOwners.emplace(contentClassName, siteClassName);
            }
        }
    }

    // An anonymous interface implementation answers to the interface's one class, as an
    // extend() of it does; one with default methods to its default-overriding class.
    uint64_t defaultOverrides = 0;
    if (isInterface && !hasExplicitName && interfaceNames.empty()) {
        defaultOverrides = node->GetDefaultOverrides(isolate, prototype);
    }
    jclass clazz = defaultOverrides != 0
                   ? CallbackHandlers::ResolveClass(isolate, string(), node->m_implType + DEFAULT_OVERRIDING_SUFFIX,
                                                    Local<Object>(), true)
                   : CallbackHandlers::ResolveClass(isolate, baseClassName, fullClassName, Local<Object>(), isInterface,
                                                    &methodNames, hasExplicitName, &interfaceNames);
    if (clazz == nullptr) {
        throw NativeScriptException("Cannot create the Java class of \"" + displayName + "\"");
    }
    string fullExtendedName = CallbackHandlers::ResolveClassName(isolate, clazz);

    auto functionTemplate = FunctionTemplate::New(isolate);
    auto instanceTemplate = functionTemplate->InstanceTemplate();
    instanceTemplate->SetInternalFieldCount(static_cast<int>(ObjectManager::MetadataNodeKeys::END));
    WrapperLifetimeCanary::ConfigureInstanceTemplate(instanceTemplate, WrapperLifetimeCanary::TemplateKind::kExtended,
                                                     Runtime::GetObjectManager(isolate));

    auto ext = cache->Own<ExtendedClassCallbackData>(node, displayName, prototype, fullExtendedName);
    ext->instanceTemplate.Reset(isolate, instanceTemplate);
    ext->defaultOverrides = defaultOverrides;
    ext->contentMemberNames = methodNames;
    ext->resolvedClass = clazz;
#ifdef APPLICATION_IN_DEBUG
    ext->dispatchOverrides = cache->Own<DispatchOverrides>(isolate, prototype, DottedName(fullExtendedName));
#endif

    auto data = cache->Own<ESClassData>(ESClassData{ext, isInterface});
    ctor->SetPrivate(context, state->classData.Get(isolate),
                     External::New(isolate, data, v8::kExternalPointerTypeTagDefault))
            .Check();
    SetTypeMetadata(isolate, ctor, cache->Own<TypeMetadata>(fullExtendedName));

    {
        std::lock_guard<std::mutex> lock(s_nodeCacheMutex);
        s_name2NodeCache.emplace(fullExtendedName, node);
    }

    // Java creates instances of a class by its name; the first class registered under a
    // name keeps serving those.
    if (cache->ExtendedCtorFuncCache.find(fullExtendedName) == cache->ExtendedCtorFuncCache.end()) {
        ExtendedClassCacheData classData(ctor, instanceTemplate, fullExtendedName, node);
        classData.dispatchOverrides = ext->dispatchOverrides;
        classData.isESClass = true;
        cache->ExtendedCtorFuncCache.emplace(fullExtendedName, classData);
        PublishESClassAsPackageMember(isolate, fullExtendedName, ctor);
    } else if (!isInterface) {
        cache->SharedExtendedClasses.emplace(fullExtendedName, false);
    }
    // A named class whose prebuilt class does not match gets a generated class of another
    // name, but Android still creates instances of the prebuilt class by `name`. Those take
    // this class only when they are receivers of every method it calls on its base.
    if (hasExplicitName) {
        string requestedName = Util::ConvertFromCanonicalToJniName(explicitName);
        if (requestedName != fullExtendedName &&
            cache->ExtendedCtorFuncCache.find(requestedName) == cache->ExtendedCtorFuncCache.end() &&
            CallbackHandlers::HasCompatiblePrebuiltClass(clazz)) {
            ExtendedClassCacheData requestedData(ctor, instanceTemplate, fullExtendedName, node);
            requestedData.dispatchOverrides = ext->dispatchOverrides;
            requestedData.isESClass = true;
            cache->ExtendedCtorFuncCache.emplace(requestedName, requestedData);
            PublishESClassAsPackageMember(isolate, requestedName, ctor);
        }
    }

    for (const auto& warning : warnings) {
        WarnClass(isolate, context, warning);
    }

    return data;
}

namespace {

// The instance super() returns: `this` in the ES constructor. Empty if it cannot be made.
Local<Object> NewESInstance(Isolate* isolate, Local<Context> context, const Local<ObjectTemplate>& instanceTemplate,
                           Local<Object> prototype) {
    Local<Object> instance;
    if (!instanceTemplate->NewInstance(context).ToLocal(&instance) ||
        !instance->SetPrototype(context, prototype).FromMaybe(false)) {
        return Local<Object>();
    }
    instance->SetInternalField(static_cast<int>(ObjectManager::MetadataNodeKeys::CallSuper), True(isolate));
    return instance;
}

// An object literal (or one with a null prototype): the options object. Any other value
// passed to a native class's constructor is a Java constructor argument, including the
// plain objects long(), short() etc. and typed nulls mark.
bool IsOptionsObject(Isolate* isolate, Local<Object> objectPrototype, Local<Value> value) {
    if (!value->IsObject() || value->IsArray() || value->IsFunction() || value->IsProxy()) {
        return false;
    }
    auto object = value.As<Object>();
    auto prototype = object->GetPrototype();
    if (!prototype->IsNull() && !prototype->StrictEquals(objectPrototype)) {
        return false;
    }
    Local<Value> nullNode;
    return !V8GetPrivateValue(isolate, object, V8StringConstants::GetNullNodePrivate(isolate), nullNode) &&
           NumericCasts::GetCastType(isolate, object) == CastType::None;
}

// The Java constructor arguments an options object's [initializer.args] lists.
vector<Local<Value>> SelectionArguments(Isolate* isolate, Local<Context> context, Local<Value> selection) {
    if (!selection->IsArray()) {
        throw TypeError(isolate, "[interop.initializer.args] must be an array of the Java constructor's "
                                 "arguments, e.g. { [interop.initializer.args]: [context] }");
    }
    auto array = selection.As<Array>();
    vector<Local<Value>> arguments;
    // Element getters can append; the arguments are what the array held when reading began.
    uint32_t length = array->Length();
    for (uint32_t i = 0; i < length; i++) {
        Local<Value> element;
        if (!array->Get(context, i).ToLocal(&element)) {
            throw NativeScriptException("Cannot read [interop.initializer.args]");
        }
        arguments.push_back(element);
    }
    return arguments;
}

// Whether a super(...) selection lists the arguments Java constructed with.
bool SameArguments(Isolate* isolate, Local<Context> context, Local<Value> selection, Local<Value> javaArgs) {
    if (selection->StrictEquals(javaArgs)) {
        return true;
    }
    if (!selection->IsArray() || !javaArgs->IsArray()) {
        return false;
    }
    TryCatch tc(isolate);
    auto left = selection.As<Array>();
    auto right = javaArgs.As<Array>();
    // javaArgs is frozen; the selection's getters can change its length.
    uint32_t length = right->Length();
    if (left->Length() != length) {
        return false;
    }
    for (uint32_t i = 0; i < length; i++) {
        Local<Value> a;
        Local<Value> b;
        if (!left->Get(context, i).ToLocal(&a) || !right->Get(context, i).ToLocal(&b) || !a->SameValue(b)) {
            return false;
        }
    }
    return left->Length() == length;
}

// The construction ESRegisterInstanceCallback performs, which takes the Java
// constructor's arguments as its own.
struct ESConstruction {
    Local<Object> instance;
};

}  // namespace

bool MetadataNode::TryConstructESInstance(const FunctionCallbackInfo<Value>& info) {
    if (!info.IsConstructCall() || !info.NewTarget()->IsFunction()) {
        return false;
    }

    auto isolate = info.GetIsolate();
    auto context = isolate->GetCurrentContext();
    auto newTarget = info.NewTarget().As<Function>();
    auto state = GetESClassState(isolate);

    ESClassData* data;
    auto registered = GetOwnPrivate(context, newTarget, state->classData.Get(isolate));
    if (!registered.IsEmpty() && registered->IsExternal()) {
        data = static_cast<ESClassData*>(registered.As<External>()->Value(v8::kExternalPointerTypeTagDefault));
    } else {
        // The constructor itself, or a Java or extend()ed class constructed directly.
        if (GetTypeMetadata(isolate, newTarget) != nullptr) {
            return false;
        }
        data = RegisterESClass(isolate, newTarget);
        if (data == nullptr) {
            return false;
        }
    }

    string displayName = ClassDisplayName(isolate, newTarget);

    // One options object, or the Java constructor's arguments themselves: `super(context)`
    // means `super({ [initializer.args]: [context] })`.
    Local<Object> options;
    Local<Value> selection = Undefined(isolate);
    Local<Value> nativeInit = Undefined(isolate);
    if (info.Length() == 1 && IsOptionsObject(isolate, state->objectPrototype.Get(isolate), info[0])) {
        options = info[0].As<Object>();
    } else if (info.Length() > 0 && !(info.Length() == 1 && info[0]->IsUndefined())) {
        // Own elements, made without Set: Set would reach setters on Array.prototype.
        vector<Local<Value>> positional;
        positional.reserve(info.Length());
        for (int i = 0; i < info.Length(); i++) {
            positional.push_back(info[i]);
        }
        selection = Array::New(isolate, positional.data(), positional.size());
    }

    if (!options.IsEmpty()) {
        TryCatch tc(isolate);
        if (!options->Get(context, state->argsSymbol.Get(isolate)).ToLocal(&selection) ||
            !options->Get(context, state->nativeSymbol.Get(isolate)).ToLocal(&nativeInit)) {
            throw NativeScriptException(tc, "Cannot read the super(...) options");
        }
    }
    bool hasSelection = !selection->IsUndefined();
    bool hasNativeInit = !nativeInit->IsUndefined();

    // The construction Java started for this class, which super() binds to unless it was
    // handed some other construction's [initializer.native].
    PendingNativeInit* pending = nullptr;
    if (!state->pending.empty()) {
        auto top = state->pending.back();
        if (!top->consumed && top->newTarget.Get(isolate)->StrictEquals(newTarget)) {
            if (!hasNativeInit) {
                pending = top;
            } else if (nativeInit->IsObject()) {
                auto serial = GetOwnPrivate(context, nativeInit.As<Object>(), state->nativeInitSerial.Get(isolate));
                if (!serial.IsEmpty() && serial->IsUint32() && serial.As<Uint32>()->Value() == top->serial) {
                    pending = top;
                }
            }
        }
    }
    if (pending == nullptr && hasNativeInit) {
        throw TypeError(isolate, "[interop.initializer.native] belongs to the construction Java started; it "
                                 "cannot be passed on to another one.");
    }

    auto instanceTemplate = Local<ObjectTemplate>::New(isolate, data->ext->instanceTemplate);
    Local<Value> prototypeValue;
    if (!newTarget->Get(context, V8StringConstants::GetPrototype(isolate)).ToLocal(&prototypeValue)) {
        return true;
    }
    // As GetPrototypeFromConstructor: a new.target whose prototype is not an object gets the
    // class's own prototype.
    auto prototype = prototypeValue->IsObject() ? prototypeValue.As<Object>()
                                                : Local<Object>::New(isolate, *data->ext->implementationObject);

    if (pending != nullptr) {
        // Linked before any JS runs (the warning below), which could otherwise construct
        // this class again and claim the pending construction first.
        auto instance = NewESInstance(isolate, context, instanceTemplate, prototype);
        if (instance.IsEmpty()) {
            throw TypeError(isolate, "Cannot create the instance of \"" + displayName + "\"");
        }
        SetInstanceMetadata(isolate, instance, data->ext->node);
        V8SetPrivateValue(isolate, instance, V8StringConstants::GetImplementationObjectPrivate(isolate),
                          Local<Object>::New(isolate, *data->ext->implementationObject));
        Runtime::GetObjectManager(isolate)->Link(instance, pending->javaObjectID, pending->clazz,
                                                 ObjectManager::LinkKind::kExtended, &data->ext->instanceTemplate,
                                                 data->ext->dispatchOverrides);
        pending->consumed = true;
        info.GetReturnValue().Set(instance);

        // Java already ran the constructor it chose, with its own arguments: any others are ignored.
        if (hasSelection && !data->warnedIgnoredArguments &&
            !SameArguments(isolate, context, selection, pending->prefilledArgs.Get(isolate))) {
            data->warnedIgnoredArguments = true;
            WarnClass(isolate, context, "NativeClass: super(...) in " + displayName +
                                                " received constructor arguments, which are ignored: Java created "
                                                "this instance and has already run its constructor. When the "
                                                "options carry [interop.initializer.native], pass them on to super().");
        }
        return true;
    }

    vector<Local<Value>> arguments;
    if (hasSelection) {
        if (data->isInterface) {
            throw TypeError(isolate, "super(...) in " + displayName + " takes no constructor arguments: an "
                                     "interface has no constructor");
        }
        arguments = SelectionArguments(isolate, context, selection);
    }

    auto instance = NewESInstance(isolate, context, instanceTemplate, prototype);
    if (instance.IsEmpty()) {
        throw TypeError(isolate, "Cannot create the instance of \"" + displayName + "\"");
    }
    SetInstanceMetadata(isolate, instance, data->ext->node);
    V8SetPrivateValue(isolate, instance, V8StringConstants::GetImplementationObjectPrivate(isolate),
                      Local<Object>::New(isolate, *data->ext->implementationObject));

    // RegisterInstance resolves the Java constructor from a call's arguments: hand them
    // over as the arguments of a call.
    ESConstruction construction{instance};
    state->currentConstruction = &construction;
    state->currentData = data;
    Local<Value> result;
    bool constructed = state->registerInstance.Get(isolate)
                               ->Call(context, Undefined(isolate), static_cast<int>(arguments.size()),
                                      arguments.empty() ? nullptr : arguments.data())
                               .ToLocal(&result);
    state->currentConstruction = nullptr;
    state->currentData = nullptr;
    if (!constructed) {
        return true;
    }

    info.GetReturnValue().Set(instance);
    return true;
}

bool MetadataNode::TryConstructFromOptions(const FunctionCallbackInfo<Value>& info) {
    if (info.Length() != 1 || !info[0]->IsObject() || !info.IsConstructCall() || !info.NewTarget()->IsFunction()) {
        return false;
    }
    auto isolate = info.GetIsolate();
    auto context = isolate->GetCurrentContext();
    auto state = GetESClassState(isolate);
    if (!IsOptionsObject(isolate, state->objectPrototype.Get(isolate), info[0])) {
        return false;
    }
    auto options = info[0].As<Object>();
    Local<Value> selection;
    Local<Value> nativeInit;
    {
        TryCatch tc(isolate);
        if (!options->Get(context, state->argsSymbol.Get(isolate)).ToLocal(&selection) ||
            !options->Get(context, state->nativeSymbol.Get(isolate)).ToLocal(&nativeInit)) {
            throw NativeScriptException(tc, "Cannot read the constructor options");
        }
    }
    if (!nativeInit->IsUndefined()) {
        throw TypeError(isolate, "[interop.initializer.native] belongs to the construction Java started; it "
                                 "cannot be passed on to another one.");
    }
    // Without [initializer.args] the object is left to the Java call, which rejects a
    // JS object as an argument.
    if (selection->IsUndefined()) {
        return false;
    }
    auto arguments = SelectionArguments(isolate, context, selection);
    Local<Object> instance;
    if (info.NewTarget().As<Function>()
                ->NewInstance(context, static_cast<int>(arguments.size()), arguments.empty() ? nullptr : arguments.data())
                .ToLocal(&instance)) {
        info.GetReturnValue().Set(instance);
    }
    return true;
}

void MetadataNode::ESRegisterInstanceCallback(const FunctionCallbackInfo<Value>& info) {
    auto isolate = info.GetIsolate();
    try {
        auto state = GetESClassState(isolate);
        auto construction = static_cast<ESConstruction*>(state->currentConstruction);
        auto data = state->currentData;
        state->currentConstruction = nullptr;
        state->currentData = nullptr;
        if (construction == nullptr || data == nullptr) {
            throw NativeScriptException("No ES class construction is in progress");
        }

        auto ext = data->ext;
        ArgsWrapper argWrapper(info, data->isInterface ? ArgType::Interface : ArgType::Class);
        auto implementationObject = Local<Object>::New(isolate, *ext->implementationObject);
        bool success = CallbackHandlers::RegisterInstance(
                isolate, construction->instance, ext->fullClassName, argWrapper, implementationObject,
                data->isInterface, data->isInterface ? string() : ext->node->m_name, ext->defaultOverrides,
                ext->contentMemberNames ? &*ext->contentMemberNames : nullptr, &ext->resolvedClass,
                &ext->instanceTemplate, ext->dispatchOverrides);
        if (!success) {
            throw NativeScriptException("Failed to create the Java instance of " + DottedName(ext->fullClassName));
        }
    } catch (NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (std::exception& e) {
        NativeScriptException nsEx(string("Error: c++ exception: ") + e.what());
        nsEx.ReThrowToV8();
    } catch (...) {
        NativeScriptException nsEx(std::string("Error: c++ exception!"));
        nsEx.ReThrowToV8();
    }
}

bool MetadataNode::IsESClassForJava(Isolate* isolate, const string& jniName) {
    auto cache = GetMetadataNodeCache(isolate);
    // Every JS `new` of a Java class asks: free until the app marks an ES class.
    if (cache->ESClasses == nullptr) {
        return false;
    }
    auto found = cache->ExtendedCtorFuncCache.find(jniName);
    if (found != cache->ExtendedCtorFuncCache.end()) {
        return found->second.isESClass;
    }
    return cache->ESClasses->namedClasses.count(jniName) > 0;
}

bool MetadataNode::TryConstructESInstanceFromJava(Isolate* isolate, JNIEnv* env, const string& jniName,
                                                  jint javaObjectID, jclass clazz, jstring constructorSignature,
                                                  const JavaCallArgs& constructorArgs) {
    auto context = isolate->GetCurrentContext();
    auto state = GetESClassState(isolate);
    auto objectManager = Runtime::GetObjectManager(isolate);
    // From before a lazy class registers, which runs its static getters.
    ObjectManager::NativeConstructionScope constructing(objectManager, javaObjectID);
    auto cacheData = GetCachedExtendedClassData(isolate, jniName);
    if (cacheData.node == nullptr) {
        auto named = state->namedClasses.find(jniName);
        if (named == state->namedClasses.end()) {
            return false;
        }
        GetOrRegisterESClass(isolate, named->second.Get(isolate));
        cacheData = GetCachedExtendedClassData(isolate, jniName);
    }
    if (cacheData.node == nullptr || !cacheData.isESClass) {
        return false;
    }
    WarnIfSharedExtendedClass(isolate, jniName, cacheData);
    auto ctor = Local<Function>::New(isolate, *cacheData.extendedCtorFunction);
    auto registered = GetOwnPrivate(context, ctor, state->classData.Get(isolate));
    if (registered.IsEmpty() || !registered->IsExternal()) {
        return false;
    }
    auto data = static_cast<ESClassData*>(registered.As<External>()->Value(v8::kExternalPointerTypeTagDefault));

    PendingNativeInit pending{state->nextSerial++, javaObjectID, clazz, data};
    pending.newTarget.Reset(isolate, ctor);

    vector<Local<Value>> javaArgs(constructorArgs.count);
    ArgConverter::ConvertJavaArgsToJsArgs(isolate, env, constructorArgs, constructorArgs.count, javaArgs.data());
    auto args = javaArgs.empty() ? Array::New(isolate, 0) : Array::New(isolate, javaArgs.data(), javaArgs.size());
    args->SetIntegrityLevel(context, IntegrityLevel::kFrozen).Check();
    pending.prefilledArgs.Reset(isolate, args);
    Local<Value> signature = constructorSignature != nullptr
                                     ? ArgConverter::jstringToV8String(isolate, constructorSignature)
                                     : Null(isolate).As<Value>();

    auto nativeInit = Object::New(isolate);
    nativeInit->CreateDataProperty(context, V8String(isolate, "signature"), signature).Check();
    nativeInit->CreateDataProperty(context, V8String(isolate, "args"), args).Check();
    nativeInit->SetPrivate(context, state->nativeInitSerial.Get(isolate), Integer::NewFromUnsigned(isolate, pending.serial))
            .Check();
    nativeInit->SetIntegrityLevel(context, IntegrityLevel::kFrozen).Check();

    auto options = Object::New(isolate);
    options->CreateDataProperty(context, state->nativeSymbol.Get(isolate), nativeInit).Check();
    options->CreateDataProperty(context, state->argsSymbol.Get(isolate), args).Check();

    Local<Value> argument = options;
    TryCatch tc(isolate);
    state->pending.push_back(&pending);
    Local<Object> instance;
    bool constructed = ctor->NewInstance(context, 1, &argument).ToLocal(&instance);
    state->pending.pop_back();
    constructing.End();

    // Linked before the error is reported, so a listener that reaches the instance gets it.
    Local<Object> unconstructed;
    if (!pending.consumed) {
        // The constructor threw before super(), or never reached it: the instance still
        // takes the class's methods, so Java's calls into it are not lost.
        __android_log_print(ANDROID_LOG_ERROR, "JS",
                            "The constructor of %s did not complete for an instance Java created; its "
                            "methods are bound without it.",
                            DottedName(jniName).c_str());
        const Persistent<ObjectTemplate>* instanceTemplate = nullptr;
        DispatchOverrides* dispatchOverrides = nullptr;
        unconstructed = CreateExtendedJSWrapper(isolate, objectManager, jniName, &instanceTemplate, &dispatchOverrides);
        if (unconstructed.IsEmpty()) {
            throw NativeScriptException("Failed to create JavaScript extend wrapper for class '" + jniName + "'");
        }
        V8SetPrivateValue(isolate, unconstructed, V8StringConstants::GetImplementationObjectPrivate(isolate),
                          Local<Object>::New(isolate, *data->ext->implementationObject));
        objectManager->Link(unconstructed, javaObjectID, clazz, ObjectManager::LinkKind::kExtended,
                            instanceTemplate, dispatchOverrides);
    }
    // An error that reaches Java leaves nothing linked, as when no JS ran: Java's
    // initInstance then constructs the instance again rather than find it initialized.
    auto releaseUnconstructed = [&]() {
        if (!unconstructed.IsEmpty()) {
            objectManager->ReleaseLink(unconstructed);
        }
    };

    if (!constructed && tc.HasCaught()) {
        if (!NativeScriptException::ContainUncaughtCallbackException(isolate, tc)) {
            releaseUnconstructed();
            throw NativeScriptException(tc, "The constructor of " + DottedName(jniName) +
                                            " failed for an instance Java created");
        }
    } else if (constructed && !pending.consumed) {
        // Reported as an error the constructor threw, under the same policy.
        string message = "The constructor of " + DottedName(jniName) +
                         " finished without calling super(...) for an instance Java created";
        TryCatch reportTc(isolate);
        isolate->ThrowException(Exception::Error(V8String(isolate, message)));
        if (!NativeScriptException::ContainUncaughtCallbackException(isolate, reportTc)) {
            releaseUnconstructed();
            throw NativeScriptException(reportTc, message);
        }
    }

    return true;
}

}  // namespace tns

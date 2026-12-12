#ifndef CALLBACKHANDLERS_H_
#define CALLBACKHANDLERS_H_

#include <string>
#include <map>
#include <mutex>
#include <vector>
#include "JEnv.h"
#include "ArgsWrapper.h"
#include "MetadataEntry.h"
#include "FieldCallbackData.h"
#include "MetadataTreeNode.h"
#include "NumericCasts.h"
#include "FieldAccessor.h"
#include "ArrayElementAccessor.h"
#include "ObjectManager.h"
#include "include/v8.h"
#include "robin_hood.h"
#include <errno.h>
#include "NativeScriptAssert.h"
#include "NativeScriptException.h"
#include "Runtime.h"
#include <memory>

namespace tns {
    struct IsolateGate;
}

namespace tns {
    class CallbackHandlers {
    public:

        static void Init(v8::Isolate *isolate);

        static v8::Local<v8::Object>
        CreateJSWrapper(v8::Isolate *isolate, jint javaObjectID, const std::string &typeName);

        static bool RegisterInstance(v8::Isolate *isolate, const v8::Local<v8::Object> &jsObject,
                                     const std::string &fullClassName,
                                     const ArgsWrapper &argWrapper,
                                     const v8::Local<v8::Object> &implementationObject,
                                     bool isInterface,
                                     const std::string &baseClassName = std::string(),
                                     uint64_t defaultOverrides = 0,
                                     const std::vector<std::string> *contentMemberNames = nullptr,
                                     jclass *resolvedClass = nullptr,
                                     const v8::Persistent<v8::ObjectTemplate> *instanceTemplate = nullptr,
                                     DispatchOverrides *dispatchOverrides = nullptr);

        /*
         * JS constructing the Java class of an ES class by its Java name: Java creates the
         * instance as it would without JS, so the ES constructor runs with
         * [initializer.native] for the Java constructor chosen. Returns the ES instance.
         */
        static v8::Local<v8::Object> ConstructESClassByJavaName(v8::Isolate *isolate, const std::string &className,
                                                                const ArgsWrapper &argWrapper);

        // Whether GetImplementedInterfaces would list any interface, without calling Java.
        static bool HasImplementedInterfaces(v8::Isolate *isolate, const v8::Local<v8::Object> &implementationObject);

        // com.tns.Runtime.getDefaultMethodNames of the interface.
        static std::vector<std::string> GetDefaultMethodNames(const std::string &interfaceName);

        /*
         * contentMemberNames, when given, are the method overrides of a class generated
         * at runtime, instead of the implementation object's function-valued members.
         * hasExplicitName: fullClassName is the name the script passed to extend().
         */
        static jclass ResolveClass(v8::Isolate *isolate, const std::string &baseClassName,
                                   const std::string &fullClassName,
                                   const v8::Local<v8::Object> &implementationObject,
                                   bool isInterface,
                                   const std::vector<std::string> *contentMemberNames = nullptr,
                                   bool hasExplicitName = false,
                                   const std::vector<std::string> *interfaceNames = nullptr);

        /*
         * The interface names the implementation object's `interfaces` array lists,
         * dot-separated, as GetImplementedInterfaces passes them to Java.
         */
        static std::vector<std::string>
        CollectImplementedInterfaceNames(v8::Isolate *isolate, const v8::Local<v8::Object> &implementationObject);

        /*
         * The member set a content-keyed class name is derived from: the names of the
         * object's own enumerable data properties that can name a Java method, except
         * the ones extend() and __extends add, sorted by bytes and without duplicates.
         */
        static std::vector<std::string>
        CollectContentMemberNames(v8::Isolate *isolate, const v8::Local<v8::Object> &implementationObject);

        /*
         * The methods an ES class's prototype declares, sorted: its own function-valued
         * data properties, which class syntax makes non-enumerable, under the names
         * CollectContentMemberNames accepts.
         */
        static std::vector<std::string>
        CollectESClassMethodNames(v8::Isolate *isolate, const v8::Local<v8::Object> &prototype);

        static std::string ResolveClassName(v8::Isolate *isolate, jclass &clazz);

        // Whether clazz was generated in place of a named prebuilt class whose instances
        // can take its JavaScript implementation.
        static bool HasCompatiblePrebuiltClass(jclass clazz);

        static v8::Local<v8::Value>
        GetArrayElement(v8::Isolate *isolate, v8::Local<v8::Context> context, const v8::Local<v8::Object> &array, uint32_t index,
                        const std::string &arraySignature);

        static void
        SetArrayElement(v8::Isolate *isolate, v8::Local<v8::Context> context, const v8::Local<v8::Object> &array, uint32_t index,
                        const std::string &arraySignature, v8::Local<v8::Value> &value);

        static int GetArrayLength(v8::Isolate *isolate, const v8::Local<v8::Object> &arr);

        static void
        CallJavaMethod(const v8::Local<v8::Object> &caller, const std::string &className,
                       const std::string &methodName, MetadataEntry *entry, bool isFromInterface,
                       bool isStatic, bool isSuper,
                       const v8::FunctionCallbackInfo<v8::Value> &args);

        static v8::Local<v8::Value>
        CallJSMethod(v8::Isolate *isolate, JNIEnv *_env, const v8::Local<v8::Object> &jsObject,
                     const v8::Local<v8::String> &methodName, const JavaCallArgs &args,
                     DispatchOverrides *dispatchOverrides = nullptr, int methodNameId = -1);

        static v8::Local<v8::Value>
        GetJavaField(v8::Isolate *isolate, const v8::Local<v8::Object> &caller,
                     FieldCallbackData *fieldData);

        static void SetJavaField(v8::Isolate *isolate, const v8::Local<v8::Object> &target,
                                 const v8::Local<v8::Value> &value, FieldCallbackData *fieldData);


        static void RunOnMainThreadCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        // runs one cached __runOnMainThread callback on the main thread,
        // entering the CALLER's isolate (posted as a bare event-loop entry)
        static void RunMainThreadEntry(uint64_t key);

        static void LogMethodCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        static void TimeCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        static void
        DumpReferenceTablesMethodCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        static void DrainMicrotaskCallback(const v8::FunctionCallbackInfo<v8::Value>& args);

        static void QueueMacrotaskCallback(const v8::FunctionCallbackInfo<v8::Value>& args);

        static void DumpReferenceTablesMethod();

        static void ExitMethodCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        static bool AddCastFunctions(v8::Local<v8::Context> context, v8::Local<v8::Object> target);

        static std::vector<std::string> GetTypeMetadata(const std::string &name, int index);

        /*
         * Gets all methods in the implementation object, and packs them in a jobjectArray
         * to pass them to Java Land, so that their corresponding Java callbacks are written when
         * the dexFactory generates the class
         */
        static jobjectArray
        GetMethodOverrides(JEnv &env, const v8::Local<v8::Object> &implementationObject,
                           std::vector<std::string> *valueMembers = nullptr);

        /*
         * Gets all interfaces declared in the 'interfaces' array inside the implementation object,
         * and packs them in a jobjectArray to pass them to Java Land, so that they may be
         * implemented when the dexFactory generates the corresponding class
         */
        static jobjectArray
        GetImplementedInterfaces(JEnv &env, const v8::Local<v8::Object> &implementationObject);

        static void
        EnableVerboseLoggingMethodCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        static void
        DisableVerboseLoggingMethodCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        static void ReleaseNativeCounterpartCallback(const v8::FunctionCallbackInfo<v8::Value> &info);

        static v8::Local<v8::Object> FindClass(v8::Isolate *isolate, const std::string &className);

        static void NewThreadCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        /*
         * Installs the `Worker` constructor on `globalTemplate` and keeps its
         * template for WorkerConstructor.
         */
        static void InitWorkerConstructor(v8::Isolate *isolate,
                                          v8::Local<v8::ObjectTemplate> globalTemplate);

        /*
         * The Worker constructor of `context`: the function the template
         * InitWorkerConstructor installed produces for it, which is the object
         * the global of that name was created with, whatever
         * `globalThis.Worker` names by now. Empty, with an exception pending,
         * when the runtime is tearing down.
         */
        static v8::MaybeLocal<v8::Function> WorkerConstructor(v8::Local<v8::Context> context);

        /*
         * parent -> worker messaging
         * Fired when a Worker instance's postMessage is called.
         * Serializes the payload (structured clone) and queues it on the
         * worker's C++ inbox.
         */
        static void
        WorkerObjectPostMessageCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        /*
         * worker -> parent messaging
         * Fired when a Worker script's "postMessage" is called.
         * Serializes the payload and posts it to the parent runtime's task queue.
         */
        static void
        WorkerGlobalPostMessageCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        /*
         * Fired when a Worker instance's terminate is called (immediately stops execution of the thread)
         */
        static void WorkerObjectTerminateCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        /*
         * Fired when a Worker script's close is called
         */
        static void WorkerGlobalCloseCallback(const v8::FunctionCallbackInfo<v8::Value> &args);

        /*
         * Is called when an unhandled exception is thrown inside the worker
         * Will execute 'onerror' if one is provided inside the Worker Scope
         * Will make the exception "bubble up" through to main, to be handled by the Worker Object
         * if 'onerror' isn't implemented or returns false
         */
        static void CallWorkerScopeOnErrorHandle(v8::Isolate *isolate, v8::TryCatch &tc);

        static void RemoveIsolateEntries(v8::Isolate *isolate);


    private:
        CallbackHandlers() {
        }

        static void AdjustAmountOfExternalAllocatedMemory(v8::Isolate *isolate, int64_t usedJavaMemory);

        /*
         * Helper method that creates a java string array for sending strings over JNI
         */
        static jobjectArray GetJavaStringArray(JEnv &env, int length);

        static jobjectArray ToJavaStringArray(JEnv &env, const std::vector<std::string> &values);

        static void validateProvidedArgumentsLength(const v8::FunctionCallbackInfo<v8::Value> &args, int expectedSize);

        static short MAX_JAVA_STRING_ARRAY_LENGTH;

        static jclass RUNTIME_CLASS;

        static jclass JAVA_LANG_STRING;

        static jmethodID RESOLVE_CLASS_METHOD_ID;

        static jmethodID HAS_COMPATIBLE_PREBUILT_CLASS_METHOD_ID;

        static jfieldID CURRENT_OBJECTID_FIELD_ID;

        static jfieldID CURRENT_OBJECTCLASS_FIELD_ID;

        class ConstructionScope;

        static jmethodID REGISTER_CONSTRUCTED_INSTANCE_ID;

        static jmethodID NEW_INTERFACE_PROXY_ID;

        static jmethodID INIT_INSTANCE_METHOD_ID;

        static jmethodID GET_TYPE_METADATA;

        static jmethodID GET_DEFAULT_METHOD_NAMES;

        static jmethodID ENABLE_VERBOSE_LOGGING_METHOD_ID;

        static jmethodID DISABLE_VERBOSE_LOGGING_METHOD_ID;

        static NumericCasts castFunctions;

        static ArrayElementAccessor arrayElementAccessor;

        static FieldAccessor fieldAccessor;


        static std::atomic_int64_t count_;


        struct Callback {
            Callback(){}
            Callback(uint64_t id)
                    : id_(id){
            }
            uint64_t id_;
        };


        struct CacheEntry {
            CacheEntry(v8::Isolate* isolate, v8::Local<v8::Function> callback,
                       std::shared_ptr<IsolateGate> gate)
                    : isolate_(isolate),
                      callback_(isolate, callback),
                      gate_(std::move(gate)) {
            }

            ~CacheEntry() {
                callback_.Reset();
            }

            v8::Isolate* isolate_;
            v8::Global<v8::Function> callback_;
            // null for the main isolate, which is never disposed
            std::shared_ptr<IsolateGate> gate_;
        };

        static robin_hood::unordered_map<uint64_t, CacheEntry> cache_;
        // guards cache_: __runOnMainThread is callable from any runtime's
        // thread (multithreaded JS, workers), each under a different
        // isolate's Locker, so the Lockers provide no mutual exclusion
        static std::mutex cacheMutex_;


    };
}

#endif /* CALLBACKHANDLERS_H_ */

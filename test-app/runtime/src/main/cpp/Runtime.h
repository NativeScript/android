#ifndef RUNTIME_H_
#define RUNTIME_H_

#include "v8.h"
#include <thread>
#include "JniLocalRef.h"
#include "ObjectManager.h"
#include "SimpleAllocator.h"
#include "WeakRef.h"
#include "ArrayBufferHelper.h"
#include "Profiler.h"
#include "ModuleInternal.h"
#include "Timers.h"
#include "EventLoop.h"
#include "AdmissionGate.h"
#include "ns/IsolateStateBag.h"
#include "ns/LoaderConfig.h"
#include <atomic>
#include <condition_variable>
#include <optional>
#include <memory>
#include <mutex>
#include <android/looper.h>
#include <fcntl.h>

// Declared rather than included: js_native_api_types.h pins NAPI_VERSION for
// the whole translation unit, and Runtime.h reaches nearly all of them.
typedef struct napi_env__* napi_env;

namespace tns {
struct JavaCallArgs;
class PromiseRejectionTracker;
class RuntimeState;

// Per-isolate caps handed to Isolate::New. Every entry is optional; an absent
// one leaves V8's own default in place. Values are bytes.
struct IsolateLimits {
    std::optional<size_t> maxOldGenerationSizeBytes;
    std::optional<size_t> maxYoungGenerationSizeBytes;
    // Only honored by a V8 build that defines
    // V8_HAS_JS_DISPATCH_TABLE_RESERVATION_PARAM; ignored otherwise.
    std::optional<size_t> jsDispatchTableReservationBytes;
};

/*
 * What a worker's isolate needs at creation time. The isolate is created on
 * the worker thread deep inside the Java initWorkerRuntime call, with no
 * parameter to carry any of this, so WorkerWrapper leaves it in a thread-local
 * slot immediately before that call and PrepareV8Runtime takes it. The main
 * isolate never sets one and gets an empty setup.
 */
struct PendingIsolateSetup {
    IsolateLimits limits;
    // Armed before anything runs in the isolate: without it a worker that
    // exhausts its heap aborts the whole process.
    v8::NearHeapLimitCallback nearHeapLimitCallback = nullptr;
    void* nearHeapLimitData = nullptr;
    // The parent's loader configuration, captured on the parent's thread. Null
    // for the main runtime, which loads with platform::LoaderSnapshot().
    std::shared_ptr<const nativescript::common::LoaderConfig> loaderConfig;
};

class Runtime {
    public:
        enum IsolateData {
            RUNTIME = 0,
            CONSTANTS = 1,
            WORKER_WRAPPER = 2,
            // The isolate's ObjectManager, for the canary write handlers.
            OBJECT_MANAGER = 3
        };

        /*
         * What happens to an unprevented uncaught JS error (sync throw in a
         * native-initiated callback, or an unhandled promise rejection):
         * Report (default) - report and continue, never crash; Throw - hand
         * it to the native layer as a real Java exception (pre-9.1 behavior).
         * Configured via `uncaughtErrorPolicy` in the app's package.json.
         */
        enum class UncaughtErrorPolicy {
            Report,
            Throw
        };

        ~Runtime();

        /*
         * Arms the setup the next isolate created on THIS thread is given.
         * Consumed by PrepareV8Runtime, so it has to be set on the thread that
         * will create the isolate and immediately before creation.
         */
        static void SetPendingIsolateSetup(PendingIsolateSetup setup);

        /*
         * Tears down the native runtime of a bootstrap that failed on the
         * Java side after initNativeScript returned, such as a throwing
         * ts_helpers.js. No-op when no native runtime is registered under the
         * id, which is the case for a bootstrap that failed inside Init.
         */
        static void UnwindFailedBootstrap(int runtimeId);

        static Runtime* GetRuntime(int runtimeId) {
            // A runtime is only destroyed on its own thread, which is busy in
            // this call, so the calling thread's own runtime needs neither the
            // lock nor the map.
            auto& current = s_current;
            if (runtimeId == current.id) [[likely]] {
                return current.runtime;
            }
            return GetRuntimeSlow(runtimeId);
        }

        /*
         * Hot path, called from V8 callbacks on the isolate's own thread. The
         * slot is written once in PrepareV8Runtime before the isolate runs any
         * JS, so reading it requires no lock.
         */
        static Runtime* GetRuntime(v8::Isolate* isolate) {
            if (auto* runtime = TryGetRuntime(isolate)) [[likely]] {
                return runtime;
            }
            return GetRuntimeSlow(isolate);
        }

        /*
         * The runtime for this isolate, or null. Unlike the accessors above it
         * neither throws nor locks -- it only reads the isolate's own data
         * slot -- which is what makes it usable from the places that must not
         * throw: GC weak callbacks, teardown paths, and the error handlers
         * that run while a runtime is going away.
         */
        static Runtime* TryGetRuntime(v8::Isolate* isolate) {
            return static_cast<Runtime*>(
                isolate->GetData((uint32_t)IsolateData::RUNTIME));
        }

        /*
         * The runtime whose home thread is the calling thread, or null. Set at
         * the end of PrepareV8Runtime and cleared when it is torn down; a
         * thread hosts at most one runtime and only that thread may destroy it.
         */
        static Runtime* GetCurrentRuntime() {
            return s_current.runtime;
        }

        /*
         * The Node-API environment for this runtime's context. Null before
         * PrepareV8Runtime creates it and after DestroyRuntime destroys it.
         */
        napi_env GetNapiEnv() const {
            return m_napiEnv;
        }

        /*
         * Resolves the env while holding the registry lock, so a possibly-
         * stale pointer (e.g. the thread-local left behind when a Runtime was
         * destroyed on another thread) is never dereferenced outside it. The
         * returned env's validity is governed by the Node-API threading
         * contract: it is only safe to use on the runtime's own thread, where
         * teardown cannot race it.
         */
        static napi_env GetNapiEnvIfAlive(const Runtime* runtime);

        static ObjectManager* GetObjectManager(v8::Isolate* isolate);

        /*
         * Gives every uncaught exception a stack trace, which the runtime's
         * error reporting relies on. The inspector turns this off when its
         * last Runtime agent is disabled, so it is turned on again then.
         */
        static void CaptureUncaughtExceptionStackTraces(v8::Isolate* isolate);

        static void Init(JavaVM* vm, void* reserved);

        // The com.tns.AppConfig values initNativeScript passes by name.
        struct StartupOptions {
            std::string v8Flags;
            bool codeCache;
            // Absolute; empty leaves code caches off.
            std::string codeCacheDir;
            std::string profilerOutputDir;
            bool discardUncaughtJsExceptions;
            std::string uncaughtErrorPolicy;
            std::string wrapperLifetimeMode;
            std::string wrapperLifetimeScope;
            bool multithreadedJavascript;
            bool enforceImportAttributes;
            bool appSchemeOrigins;
            // LoaderConfig::appRootAliases.
            std::vector<std::pair<std::string, std::string>> appRootAliases;
        };

        static void Init(JNIEnv* _env, jobject obj, int runtimeId, jstring filesPath, jstring nativeLibsDir, jboolean verboseLoggingEnabled, jboolean isDebuggable, jstring packageName, const StartupOptions& options, int maxLogcatObjectSize,
                         bool forceLog);

        static void SetManualInstrumentationMode(jstring mode);

        void Init(JNIEnv* env, jstring filesPath, jstring nativeLibsDir, bool verboseLoggingEnabled, bool isDebuggable, jstring packageName, const StartupOptions& options, int maxLogcatObjectSize, bool forceLog);

        v8::Isolate* GetIsolate() const;

        /*
         * Per-runtime storage for subsystem state bound to this isolate; see
         * RuntimeState.h. Released in DestroyRuntime while the isolate is
         * still alive, so state holding v8::Persistents can be torn down.
         */
        RuntimeState* GetState() const {
            return m_state.get();
        }

        /*
         * The shared core's per-isolate state (ns/IsolateState.h). Closed in
         * DestroyRuntime after RuntimeState, while the isolate is still alive.
         */
        nativescript::common::IsolateStateBag* GetStateBag() const {
            return m_stateBag.get();
        }

        bool IsMainThread() const {
            return m_isMainThread;
        }

        jobject GetJavaRuntime() const;

        ObjectManager* GetObjectManager() const;

        /*
         * Scratch for MethodCache's signature keys, so a cache hit allocates
         * nothing. Only for the thread holding the isolate, and not across a
         * call that can re-enter JS.
         */
        std::string& GetSignatureKeyScratch() {
            return m_signatureKeyScratch;
        }

        // Each default-overriding class's defaultOverrides__ns field, or null
        // when the class has none. Only for the thread holding the isolate.
        robin_hood::unordered_map<jclass, jfieldID>& GetDefaultOverridesFields() {
            return m_defaultOverridesFields;
        }

        AdmissionGate& GetAdmissionGate() {
            return m_admissionGate;
        }

        // The instance JS is constructing, as last published to the Java runtime's
        // currentObjectId and currentObjectClass.
        struct Construction {
            int id = -1;
            jclass clazz = nullptr;
        };

        Construction& CurrentConstruction() {
            return m_construction;
        }

        // What the Java runtime's currentObjectClass holds; only native code writes it.
        jclass& PublishedConstructionClass() {
            return m_publishedConstructionClass;
        }

        /*
         * The app's main entry. Returns once it settled, or throws
         * NativeScriptException, nativescript::common::JsError or
         * nativescript::common::Terminated; the JNI boundary makes each fatal.
         */
        void RunMainModule(const std::string& filePath);
        void RunModule(JNIEnv* _env, jobject obj, jstring scriptFile);
        // An ES module entry's evaluation promise while its top-level await runs.
        v8::MaybeLocal<v8::Promise> RunWorker(const std::string& filePath);
        jobject RunScript(JNIEnv* _env, jobject obj, jstring scriptFile);
        jobject CallJSMethodNative(JNIEnv* _env, jobject obj, jobject javaObject, jint javaObjectID, jstring methodName, jint methodNameId, jint retType, jboolean isConstructor, const JavaCallArgs& args, jlongArray primitiveResult);
        /*
         * A constructorArgs.count below zero means Java has not packaged the constructor's
         * arguments: returns true, with nothing done, when the class is one that takes them.
         */
        bool CreateJSInstanceNative(JNIEnv* _env, jobject obj, jobject javaObject, jint javaObjectID, jstring className,
                                    jstring constructorSignature, const JavaCallArgs& constructorArgs);
        jint GenerateNewObjectId(JNIEnv* env, jobject obj);
        void AdjustAmountOfExternalAllocatedMemory(int64_t usedJavaMemory);
        bool NotifyGC(JNIEnv* env, jobject obj);
        bool TryCallGC();
        /*
         * Reports a Java-side exception to JS: dispatches the WHATWG `error`
         * event first and, unless a listener called preventDefault(), calls
         * the __onUncaughtError/__onDiscardedError shim. Returns JNI_TRUE
         * when a listener prevented the default, so the Java caller can treat
         * the exception as fully handled (e.g. skip crashing the process).
         */
        jboolean PassExceptionToJsNative(JNIEnv* env, jobject obj, jthrowable exception, jstring message, jstring fullStackTrace, jstring jsStackTrace, jboolean isDiscarded);
        void DestroyRuntime();

        // Read under the isolate's Locker, which DestroyRuntime holds when it
        // sets it.
        bool IsDestroyed() const { return m_destroyed; }

        int GetId();

        v8::Local<v8::Context> GetContext();

        // Whether the main context exists: from late in PrepareV8Runtime until
        // DestroyRuntime.
        bool HasContext() const {
            return m_context != nullptr;
        }

        static v8::Platform* platform;

        std::string ReadFileText(const std::string& filePath);
        /*
         * `ok` distinguishes an unreadable file from an empty one — callers that
         * compile what they read must not treat the first as valid empty source.
         */
        std::string ReadFileText(const std::string& filePath, bool& ok);

        /*
         * The main runtime's event loop, set once when the main runtime
         * initializes. __runOnMainThread posts its (own-isolate) closures
         * here from any runtime's thread.
         */
        static std::shared_ptr<EventLoop> GetMainEventLoop() {
            return s_mainEventLoop;
        }

        /*
         * The main runtime, or null while there is none: before it finishes
         * initializing and after it is destroyed. Its id is whatever its
         * bootstrap attempt was handed, which is 0 only when the first attempt
         * succeeded.
         */
        static Runtime* GetMainRuntime() {
            return s_mainRuntime.load(std::memory_order_acquire);
        }
        static JavaVM* GetJVM() {
            return s_jvm;
        }

        /*
         * Scheduler bound to this runtime's looper. Child workers hold a
         * weak_ptr to their parent runtime's loop for worker -> parent
         * delivery (messages, errors, cleanup notifications).
         */
        std::shared_ptr<EventLoop> GetEventLoop() const {
            return m_eventLoop;
        }

        /*
         * This runtime's CommonJS loader. `ns:module`'s createRequire mints its
         * requires through it, so the require it hands out is the very one the
         * loader builds for every module.
         */
        /*
         * Milliseconds since this runtime's time origin, on the monotonic
         * clock. Not inline: v8::Platform is only forward-declared through
         * v8.h here.
         */
        double PerformanceNowMillis();

        /*
         * Wall-clock milliseconds since the Unix epoch at the moment the time
         * origin was captured, on the same base as Date.now(); this is
         * performance.timeOrigin.
         */
        double TimeOriginMillis() const {
            return m_timeOriginRealtimeMs;
        }

        /*
         * The time origin as a CLOCK_MONOTONIC reading in milliseconds -- the
         * same clock and epoch Choreographer stamps frames with. Subtracting
         * it from such a timestamp maps it onto this isolate's performance
         * timeline.
         */
        double TimeOriginMonotonicMillis() const {
            return m_timeOriginMonotonic * 1000.0;
        }

        /*
         * WHATWG events state, the Android analogue of the iOS runtime's
         * Caches members of the same names. The backing event target is set
         * by Events::Init, the three dispatch closures by ErrorEvents::Init,
         * and the rejection tracker is created in PrepareV8Runtime. All are
         * released in DestroyRuntime before the isolate is disposed.
         *
         * Internal EventTarget instance backing the global. Holds the real
         * listener store, so native layers dispatch through it without going
         * through overwritable globals (future native consumers like
         * AbortSignal dispatch through it too).
         */
        v8::Global<v8::Object>& GlobalEventTarget() {
            return m_globalEventTarget;
        }
        /*
         * Error-events dispatch closures returned by the bootstrap IIFE
         * (ErrorEvents::Init). They close over the internal listener store,
         * so native dispatch keeps working even if app code overwrites
         * globalThis.dispatchEvent.
         */
        v8::Global<v8::Function>& DispatchErrorEventFunc() {
            return m_dispatchErrorEventFunc;
        }
        v8::Global<v8::Function>& DispatchUnhandledRejectionFunc() {
            return m_dispatchUnhandledRejectionFunc;
        }
        v8::Global<v8::Function>& DispatchRejectionHandledFunc() {
            return m_dispatchRejectionHandledFunc;
        }
        v8::Global<v8::Function>& DispatchNativeUncaughtErrorFunc() {
            return m_dispatchNativeUncaughtErrorFunc;
        }
        PromiseRejectionTracker* PromiseRejections() const {
            return m_promiseRejections.get();
        }

        UncaughtErrorPolicy GetUncaughtErrorPolicy() const {
            return m_uncaughtErrorPolicy;
        }
        bool GetDiscardUncaughtJsExceptions() const {
            return m_discardUncaughtJsExceptions;
        }

        /*
         * Depth of in-flight JS->Java calls on this runtime's thread. When a
         * JS callback invoked from Java throws while the depth is non-zero,
         * the whole chain is JS-initiated (JS -> Java -> JS), so the throw
         * must propagate back to the outer JS catch instead of being
         * contained at the boundary. Maintained by CallbackHandlers around
         * the JS->Java invocation sites.
         */
        int JavaCallDepth() const {
            return m_javaCallDepth;
        }
        void EnterJavaCall() {
            ++m_javaCallDepth;
        }
        void LeaveJavaCall() {
            --m_javaCallDepth;
        }

    private:
        // Another thread's runtime, looked up under the lock; throws when the
        // id names no live runtime.
        static Runtime* GetRuntimeSlow(int runtimeId);

        // Covers the window during isolate setup before the data slot is set;
        // throws when the isolate has no runtime.
        static Runtime* GetRuntimeSlow(v8::Isolate* isolate);

        Runtime(JNIEnv* env, jobject runtime, int id);

        int m_id;

        std::thread::id m_ownerThread;
        jobject m_runtime;
        v8::Isolate* m_isolate;

        ObjectManager* m_objectManager;

        AdmissionGate m_admissionGate;

        Construction m_construction;

        jclass m_publishedConstructionClass = nullptr;

        ModuleInternal m_module;

        ArrayBufferHelper m_arrayBufferHelper;

        WeakRef m_weakRef;

        Profiler m_profiler;

        std::shared_ptr<EventLoop> m_eventLoop;

        std::unique_ptr<RuntimeState> m_state;

        std::unique_ptr<nativescript::common::IsolateStateBag> m_stateBag;

        napi_env m_napiEnv = nullptr;

        v8::Global<v8::Object> m_globalEventTarget;
        v8::Global<v8::Function> m_dispatchErrorEventFunc;
        v8::Global<v8::Function> m_dispatchUnhandledRejectionFunc;
        v8::Global<v8::Function> m_dispatchRejectionHandledFunc;
        v8::Global<v8::Function> m_dispatchNativeUncaughtErrorFunc;
        std::unique_ptr<PromiseRejectionTracker> m_promiseRejections;

        UncaughtErrorPolicy m_uncaughtErrorPolicy = UncaughtErrorPolicy::Report;
        bool m_discardUncaughtJsExceptions = false;
        int m_javaCallDepth = 0;

        int64_t m_lastUsedMemory;

        v8::Persistent<v8::Function>* m_gcFunc;
        volatile bool m_runGC;

        v8::Persistent<v8::Context>* m_context = nullptr;

        // Decided by ElectMainRuntime, before anything can read it.
        bool m_isMainThread = false;
        bool m_destroyed = false;

        std::string m_signatureKeyScratch;

        robin_hood::unordered_map<jclass, jfieldID> m_defaultOverridesFields;

        // This isolate's performance time origin, captured at isolate
        // creation: the monotonic clock reading now() is relative to, and the
        // wall-clock milliseconds that reading corresponds to.
        double m_timeOriginMonotonic {0};
        double m_timeOriginRealtimeMs {0};

        v8::Isolate* PrepareV8Runtime(const std::string& filesPath, const std::string& nativeLibsDir, const std::string& packageName, bool isDebuggable, const std::string& profilerOutputDir, const int maxLogcatObjectSize, const bool forceLog);

        /*
         * Decides whether this runtime is the main one and, if so, performs the
         * once-per-process V8 initialization -- both inside one critical
         * section, so two concurrent bootstraps cannot each elect themselves
         * and overwrite Runtime::platform and s_mainEventLoop.
         *
         * A runtime that loses the election blocks here until the main runtime
         * is ready, because everything after this point depends on state only
         * the main runtime publishes -- most of all the metadata tree, which it
         * alone builds and every other runtime reads. Throws if the main
         * runtime failed to initialize.
         */
        void ElectMainRuntime();

        // Publishes (or, on failure, withdraws) the main runtime's readiness
        // and wakes anything blocked in ElectMainRuntime.
        static void SignalMainRuntimeReady(bool failed);

        /*
         * Unwinds an initialization that threw after the isolate existed, or
         * one that finished and then failed on the Java side. The Java-side
         * rollback only unwinds Java state, which would otherwise leave the
         * isolate in the runtime caches and the Runtime holding everything it
         * had allocated.
         */
        void UnwindFailedInit();
        jobject ConvertJsValueToJavaObject(JEnv& env, const v8::Local<v8::Value>& value, int classReturnType);
        static int GetAndroidVersion();
        static int m_androidVersion;

        static robin_hood::unordered_map<int, Runtime*> s_id2RuntimeCache;

        static robin_hood::unordered_map<v8::Isolate*, Runtime*> s_isolate2RuntimesCache;

        /*
         * Guards the two caches above: runtimes are now constructed and
         * destroyed concurrently on native-spawned worker threads.
         */
        static std::mutex s_runtimeCacheMutex;

        static JavaVM* s_jvm;


        /*
         * The main runtime has finished initializing. Distinct from the
         * election below: the elected runtime is not usable by others until it
         * has built the metadata they all read.
         */
        static std::atomic<bool> s_mainThreadInitialized;

        // Guards main-runtime election and the V8 initialization that goes
        // with it; s_mainInitReady signals the flags above and below.
        static std::mutex s_mainInitMutex;
        static std::condition_variable s_mainInitReady;
        static bool s_mainRuntimeElected;
        static bool s_mainRuntimeFailed;

        static std::shared_ptr<EventLoop> s_mainEventLoop;
        static std::atomic<Runtime*> s_mainRuntime;

        // One struct because without ELF TLS (minSdk < 29) every thread_local costs a lookup.
        struct CurrentRuntime {
            Runtime* runtime = nullptr;
            int id = -1;
        };
        // constinit lets other translation units read it without first
        // calling its thread-local initialization hook.
        static constinit thread_local CurrentRuntime s_current;
        static thread_local PendingIsolateSetup s_pendingIsolateSetup;
};

inline v8::Isolate* Runtime::GetIsolate() const {
    return m_isolate;
}

inline jobject Runtime::GetJavaRuntime() const {
    return m_runtime;
}

inline ObjectManager* Runtime::GetObjectManager() const {
    return m_objectManager;
}

inline int Runtime::GetId() {
    return m_id;
}

inline v8::Local<v8::Context> Runtime::GetContext() {
    return m_context->Get(m_isolate);
}
}

#endif /*#ifndef RUNTIME_H_*/

#ifndef WORKERWRAPPER_H_
#define WORKERWRAPPER_H_

#include <jni.h>

#include <atomic>
#include <map>
#include <memory>
#include <mutex>
#include <string>

#ifdef APPLICATION_IN_DEBUG
#include <vector>

#include <src/inspector/v8-console-message.h>
#endif

#include "ConcurrentQueue.h"
#include "ns/LoaderConfig.h"
#include "ns/loader/ImportMap.h"
#include "Runtime.h"
#include "WorkerMessage.h"
#include "v8.h"

namespace tns {

class EventLoop;
class Runtime;
#ifdef APPLICATION_IN_DEBUG
class WorkerInspectorClient;
class WorkerInspectorInbox;
#endif

/*
 * Lets a thread other than the worker's own take the worker's Locker without
 * racing its disposal. A caller holds `mutex`, gives up if `open` is false,
 * and releases `mutex` only once it owns the Locker. The worker's shutdown
 * closes the gate before it takes its teardown Locker, so a closed gate means
 * the isolate may already be gone.
 *
 * Never take `mutex` while holding the worker's Locker: a gated caller waits
 * for that Locker with `mutex` held.
 */
struct IsolateGate {
    std::mutex mutex;
    bool open = true;
};

/*
 * Owns a worker's native thread and its lifecycle, mirroring the iOS
 * runtime's WorkerWrapper. The thread is a std::thread that attaches to the
 * JVM, prepares a Java Looper (so worker/plugin code can keep using Android
 * Handlers) and then drives that single looper, which pumps both Java
 * messages and the worker's C++ inbox (ConcurrentQueue + eventfd).
 *
 * Messaging is done entirely in C++ with V8 ValueSerializer payloads:
 *  - parent -> worker: queue_ + eventfd wakeup on the worker looper
 *  - worker -> parent: the parent runtime's event loop (internal lane)
 *
 * The parent may be the main thread or another worker (nested workers); a
 * worker's children are terminated when the worker itself shuts down.
 */
class WorkerWrapper : public std::enable_shared_from_this<WorkerWrapper> {
public:
    WorkerWrapper(v8::Isolate* parentIsolate, int workerId, std::string workerPath,
                  int priority, IsolateLimits limits,
                  v8::Local<v8::Object> workerObject);

    int WorkerId() const { return workerId_; }
    bool IsTerminating() const { return isTerminating_; }
    bool IsClosing() const { return isClosing_; }
    bool IsDisposed() const { return isDisposed_; }
    const std::shared_ptr<IsolateGate>& Gate() const { return gate_; }

    /*
     * Spawns the (detached) worker thread. The thread holds a shared_ptr to
     * this wrapper, keeping it alive until the thread fully shuts down.
     */
    void Start();

    /*
     * parent -> worker. Queues a serialized message and wakes the worker
     * looper. Messages posted before the worker finishes bootstrapping stay
     * buffered until the entry has finished evaluating - for a module entry
     * that is when its evaluation promise settles, not when the script returns.
     */
    void PostMessage(std::shared_ptr<worker::Message> message);

    /*
     * worker -> parent. Posts a task that fires the Worker object's
     * `onmessage` on the parent runtime's thread.
     */
    void PostMessageToParent(std::shared_ptr<worker::Message> message);

    /*
     * Called on the parent's thread. Interrupts running JS (TerminateExecution
     * is the one v8 call that is legal cross-thread) and quits the worker
     * looper.
     */
    void Terminate();

    /*
     * Called on the worker thread (self.close()). Lets the current callback
     * unwind, then the looper quits and the thread shuts down gracefully.
     */
    void Close();

    /*
     * Posts the worker object's `onerror` invocation to the parent's thread.
     * `thrown` is the value the worker threw, when there is one: its name and
     * message are read here, on the worker's isolate, for the parent to
     * rebuild the error from. Without it the parent's error is an Error
     * carrying `message`. Strings only cross to the parent's thread.
     */
    void PassUncaughtExceptionFromWorkerToParent(
            const std::string& message, const std::string& filename,
            const std::string& stackTrace, int lineno,
            v8::Local<v8::Value> thrown = v8::Local<v8::Value>());

    /*
     * WHATWG parity: the worker's implicit port message queue starts disabled;
     * the worker thread calls this once the entry script has finished
     * evaluating (including after a pending top-level await settles). From then
     * on every buffered and future message dispatches whether or not a handler
     * exists — a handler installed later (e.g. from a timer) misses earlier
     * messages, exactly as on the web.
     */
    void EnableMessageQueue();

    /*
     * Whether the worker's heap cap was hit. The bootstrap checks it to stop
     * before running anything else in an isolate v8 is terminating.
     */
    bool HeapLimitExceeded() const {
        return heapLimitExceeded_.load(std::memory_order_acquire);
    }

    /*
     * Registry of live workers, keyed by workerId. Replaces the old
     * CallbackHandlers::id2WorkerMap. Guarded by a mutex because the worker
     * shutdown path posts cleanup from the worker thread.
     */
    static int NextWorkerId();
    static std::shared_ptr<WorkerWrapper> GetById(int workerId);
    static void Insert(int workerId, std::shared_ptr<WorkerWrapper> wrapper);

    /*
     * Parent thread only: resets the Worker object's persistent handle and
     * removes the wrapper from the registry. Idempotent.
     */
    static void ClearWorkerOnParent(int workerId);

    /*
     * Parent thread only, from the worker thread's last act: dispatches
     * `nsworkerended` on the Worker object and only then releases it. The
     * Worker object stays rooted from construction until this runs, so a
     * terminate() that is still draining can never lose its wrapper. A parent
     * that is itself tearing down clears its children directly and never gets
     * here, so the notification is best effort.
     */
    static void NotifyThreadEndedOnParent(int workerId);

    /*
     * Terminates and clears all workers whose parent is the given isolate.
     * Must run on the parent's thread, before the parent isolate is disposed
     * (the children's Worker object persistents live in that isolate).
     * Cascades: each child terminates its own children during shutdown.
     */
    static void TerminateChildren(v8::Isolate* parentIsolate);

    /*
     * Resolves the wrapper of a worker isolate via its isolate data slot.
     * Returns nullptr on the main isolate.
     */
    static WorkerWrapper* FromIsolate(v8::Isolate* isolate);

    /*
     * Resolves the jclass/jmethodID handles used by the worker thread
     * bootstrap, before the first worker starts. The first call is always on
     * the main thread (nested workers require a main-thread worker first),
     * where class loading is safe.
     */
    static void EnsureJniCached();

#ifdef APPLICATION_IN_DEBUG
    /*
     * Any thread holding the worker isolate's Locker: the worker thread, or
     * the main thread while it runs a worker callback through
     * __runOnMainThread. Forwards to the worker's inspector so the log
     * reaches DevTools' worker target.
     */
    void ConsoleLog(v8::Isolate* isolate, v8_inspector::ConsoleAPIType method,
                    const std::vector<v8::Local<v8::Value>>& args);
#endif

private:
    void BackgroundLooper(std::shared_ptr<WorkerWrapper> self);
    // returns the number of inbox messages dispatched, for the event loop's
    // pump drain hook to count as progress
    int DrainPendingTasks();
    void QuitLooper();
    static int DrainCallback(int fd, int events, void* data);
    static void FireMessageOnParentWorkerObject(int workerId,
                                              std::shared_ptr<worker::Message> message);
    static void FireErrorOnParentWorkerObject(int workerId, const std::string& message,
                                            const std::string& stackTrace,
                                            const std::string& filename, int lineno,
                                            const std::string& threadName,
                                            v8::Local<v8::String> errorName,
                                            v8::Local<v8::String> errorMessage);

    v8::Isolate* parentIsolate_;
    // The parent runtime's task queue; weak so a child outliving its parent
    // just drops its posts instead of touching a dead runtime.
    std::weak_ptr<EventLoop> parentTasks_;
    // Written by the worker thread only: published once the runtime is up,
    // withdrawn before the isolate is disposed. Any other thread reads and uses
    // it under workerIsolateMutex_.
    std::atomic<v8::Isolate*> workerIsolate_;
    std::mutex workerIsolateMutex_;
    Runtime* runtime_;

    const int workerId_;
    // The entry's canonical resolved path, produced by the module resolver on
    // the parent's thread: the worker has its own module registry and working
    // directory, so nothing on this side can redo a relative resolution.
    const std::string workerPath_;
    const std::string threadName_;
    const int priority_;
    const IsolateLimits limits_;

    // The parent's loader vocabulary, copied on the parent's thread when this
    // wrapper is constructed and installed on the worker's own isolate before
    // it loads anything. Nothing is shared, so nothing needs synchronizing —
    // and a live worker deliberately does not observe a later configureLoader
    // on the parent (the dev client restarts workers on vocabulary updates).
    const nativescript::common::loader::LoaderVocabulary inheritedVocabulary_;
    // The parent's loader configuration, captured with the vocabulary and
    // handed to the worker isolate when it is created.
    std::shared_ptr<const nativescript::common::LoaderConfig> inheritedLoaderConfig_;

    v8::Persistent<v8::Object>* poWorker_;

    std::atomic_bool isClosing_;
    std::atomic_bool isTerminating_;
    std::atomic_bool isDisposed_;
    const std::shared_ptr<IsolateGate> gate_ = std::make_shared<IsolateGate>();
    // False until the entry script has finished evaluating
    // (EnableMessageQueue); DrainPendingTasks leaves the queue untouched while
    // disabled. Written and read on the worker thread only - the atomic is
    // belt-and-braces, not a cross-thread channel.
    std::atomic_bool messagesEnabled_;

    // Reporting material for OnNearHeapLimit, built on the parent's thread:
    // the callback runs inside a GC, where nothing may be allocated on the
    // worker isolate and no handle may be created.
    std::string heapLimitMessage_;
    std::atomic_bool heapLimitExceeded_;

    /*
     * Runs on the worker thread from inside a GC. Reports the exhausted heap
     * to the parent, asks v8 to terminate this isolate and hands back a raised
     * limit so the in-progress GC can finish.
     */
    static size_t OnNearHeapLimit(void* data, size_t currentHeapLimit,
                                  size_t initialHeapLimit);

    ConcurrentQueue queue_;

    std::mutex looperMutex_;
    jobject javaLooperRef_;

#ifdef APPLICATION_IN_DEBUG
    /*
     * Expose this worker to an attached Chrome DevTools frontend as a child
     * target. Created on the worker thread before the script runs, destroyed
     * on the worker thread before the isolate is disposed.
     */
    void CreateInspector(v8::Isolate* isolate);
    void DestroyInspector();

    WorkerInspectorClient* inspector_ = nullptr;
    // Held across consoleLog, which allocates and runs user JS while it
    // stringifies the arguments; releasing it there would let the worker
    // thread delete the client under a __runOnMainThread caller. Recursive
    // because a console call from a getter re-enters on the same thread.
    // Terminate() must never take it: a breakpoint hit in that user JS pauses
    // with it held, until the debugger resumes.
    std::recursive_mutex inspectorMutex_;
    // Terminate()'s only way into the inspector.
    const std::shared_ptr<WorkerInspectorInbox> inspectorInbox_;
#endif

    static std::mutex registryMutex_;
    static std::map<int, std::shared_ptr<WorkerWrapper>> registry_;
    static std::atomic_int nextWorkerId_;

    static jclass RUNTIME_CLASS;
    static jclass LOOPER_CLASS;
    static jclass PROCESS_CLASS;
    static jmethodID INIT_WORKER_RUNTIME_METHOD_ID;
    static jmethodID RUN_WORKER_LOOP_METHOD_ID;
    static jmethodID DETACH_WORKER_RUNTIME_METHOD_ID;
    static jmethodID MY_LOOPER_METHOD_ID;
    static jmethodID LOOPER_QUIT_METHOD_ID;
    static jmethodID SET_THREAD_PRIORITY_METHOD_ID;
};

}  // namespace tns

#endif /* WORKERWRAPPER_H_ */

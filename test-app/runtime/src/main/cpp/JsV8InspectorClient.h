#ifndef JSV8INSPECTORCLIENT_H_
#define JSV8INSPECTORCLIENT_H_

#include <atomic>
#include <chrono>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>
#include <src/inspector/v8-console-message.h>
#include "v8.h"
#include "JEnv.h"
#include "InspectorQueue.h"
#include "InspectorSessions.h"
#include "ns/LoaderConfig.h"
#include "third_party/json.hpp"
#include "v8-inspector.h"
#include "v8_inspector/ns-v8-tracing-agent-impl.h"

using namespace v8_inspector;

namespace tns {
class EventLoop;
class WorkerInspectorClient;

// Debugs the main isolate and routes worker sessions. Any number of frontends
// may be connected; each gets its own V8 session on the main isolate and on
// every worker, and only sees replies to its own commands. Pauses are shared,
// as in Chrome: every frontend with the debugger enabled sees them, and any of
// them can resume. Isolate-wide V8 state is shared too: heap object tracking
// and sampling (any frontend's HeapProfiler.disable, or its disconnect, stops
// them for all) and the pause-on-exceptions setting (last writer wins).
//
// Frontends are the websockets of AndroidJsV8Inspector, each known by the
// process-unique connection id the Java side gives it.
class JsV8InspectorClient : V8InspectorClient {
    public:
        // Creates the client; the main thread, once the main runtime exists.
        static JsV8InspectorClient* GetInstance();

        // The client, or nullptr until GetInstance created it.
        static JsV8InspectorClient* GetInstanceIfCreated();

        // Any thread. Whether any frontend is connected, without creating the
        // client.
        static bool IsConnected();

        // Main thread, before the server accepts frontends.
        void init();

        // A frontend's websocket thread. For one connection, connected comes
        // before its first message and disconnected after its last.
        void onFrontendConnected(uint64_t connectionId, jobject socket);
        void onFrontendDisconnected(uint64_t connectionId);
        void onFrontendMessageReceived(uint64_t connectionId, const std::string& message);

        // Main thread, before the app's code runs. With shouldBreak
        // (--debug-brk), holds the app until every connected frontend is ready
        // or the wait times out, then stops before any app code runs.
        void waitForDebugger(bool shouldBreak);

        // Any thread. Writes to one frontend; dropped once it disconnected.
        void SendToConnection(uint64_t connectionId, const std::string& message);

        // As SendToConnection, but skips the source map rewrite (and the
        // full-message scan and copy it costs) for payloads that cannot
        // contain a sourceMapURL.
        void SendRawToConnection(uint64_t connectionId, const std::string& message);

        // Worker targets (Chrome DevTools Target domain, flat-session mode).
        // Register/Unregister are called on the worker's own thread.
        void RegisterWorkerTarget(int workerId, WorkerInspectorClient* client);
        void UnregisterWorkerTarget(int workerId);
        // Called by the interrupt WorkerInspectorClient requests, on the thread
        // running the worker's JS.
        void DispatchInterruptingInWorker(int workerId);

        void registerModules();

        // For ns:inspector (InspectorModule.cpp). All need the isolate's
        // Locker.
        // The client debugging `isolate`, which only the main isolate has,
        // once init() has created the inspector.
        static JsV8InspectorClient* ForIsolate(v8::Isolate* isolate);
        // Receives every command V8 does not implement, and the departures of
        // frontends: dispatch(connectionId, id, domain, command, params,
        // message) returns whether JS answers the command; closed(connectionId).
        // Returns the frontends that enabled a domain before, which the router
        // keeps from then.
        std::vector<std::pair<std::string, uint64_t>> SetJsDomainRouter(v8::Local<v8::Object> router);
        // Continues a command the router passed on after it returned: to a
        // __registerDomainDispatcher handler, the runtime's own answer, or V8.
        void PassOnFromJsDomain(uint64_t connectionId, const std::string& message);
        std::vector<uint64_t> Connections();
        // Null once the frontend is gone or leaving.
        V8InspectorSession* SessionFor(uint64_t connectionId);
        V8Inspector* Inspector() { return inspector_.get(); }
        // Instances of `prototype` (it on their prototype chain, or on their
        // target's for a Proxy) are mirrored with `subtype`, described by
        // `describe(instance)` when it returns a string.
        uint64_t AddSubtype(v8::Local<v8::Object> prototype, const std::string& subtype,
                            v8::Local<v8::Value> describe);
        void RemoveSubtype(uint64_t id);

        static void consoleLogCallback(v8::Isolate* isolate, ConsoleAPIType method, const std::vector<v8::Local<v8::Value>>& args);
        static void inspectorSendEventCallback(const v8::FunctionCallbackInfo<v8::Value>& args);
        static void registerDomainDispatcherCallback(const v8::FunctionCallbackInfo<v8::Value>& args);
        static void inspectorTimestampCallback(const v8::FunctionCallbackInfo<v8::Value>& args);

        // Overrides of V8InspectorClient
        void runMessageLoopOnPause(int context_group_id) override;
        void quitMessageLoopOnPause() override;
        double currentTimeMS() override;
        void installAdditionalCommandLineAPI(v8::Local<v8::Context> context,
                                             v8::Local<v8::Object> commandLineAPI) override;

        // Gives `commandLineAPI` a `require` from the app root, what
        // createRequire("app:///") returns. V8 only exposes it to evaluations
        // that include the Command Line API, and only while the global object
        // has no `require` of its own. Left out when it cannot be made.
        static void InstallConsoleRequire(v8::Local<v8::Context> context,
                                          v8::Local<v8::Object> commandLineAPI);

        static std::map<std::string, v8::Persistent<v8::Object>*> Domains;

    private:
        explicit JsV8InspectorClient(v8::Isolate* isolate);

        // Override of V8InspectorClient
        v8::Local<v8::Context> ensureDefaultContextInGroup(int contextGroupId) override;

        void Enqueue(InspectorQueue::Item item);
        void ScheduleMessageDrain();
        void DrainMessages();
        // Handles the queued items while no pause loop does. Runtime thread.
        void DrainQueued();
        void HandleQueued(const InspectorQueue::Item& item);
        void DispatchInterrupting();
        void DispatchFrontendMessage(uint64_t connectionId, const std::string& message);
        // Whether the JS domain router answers the command.
        bool DispatchToJsDomain(uint64_t connectionId, v8::Local<v8::Context> context,
                                v8::Local<v8::Object> message, const std::string& domain,
                                const std::string& command, const std::string& raw);
        // Everything after the router: __registerDomainDispatcher handlers, the
        // runtime's own answers, and V8.
        void DispatchPastJsDomains(uint64_t connectionId, const std::string& message,
                                   const nlohmann::json& jsonMessage, v8::Local<v8::Value> arg,
                                   v8::Local<v8::Context> context, bool checkpoint);
        // A legacy enable succeeded; the router may have attached while it ran.
        void NotifyJsDomainEnabled(v8::Local<v8::Context> context, uint64_t connectionId,
                                   const std::string& domain);
        void NotifyJsDomainsClosed(uint64_t connectionId);
        void SendToAll(const std::string& message);

        void StartDebuggerWait();
        bool IsWaitingForDebugger();
        // The frontend holds the app until it sends
        // Runtime.runIfWaitingForDebugger, leaves, or runs out of time.
        void HoldForDebuggerLocked(uint64_t connectionId);
        void StopHolding(uint64_t connectionId, bool ready);
        void StopHoldingLocked(uint64_t connectionId, bool ready);
        // Applies the debug-brk wait's timeouts that are due.
        void ExpireDebuggerWaitLocked();
        void PauseBeforeApp();

        // Routes a frontend message carrying a sessionId to its worker session
        // (socket thread). msgId is -1 when the message has no id.
        void RouteToWorker(uint64_t connectionId, const std::string& sessionId,
                           const std::string& method, long long msgId,
                           const std::string& message);
        // Whether RouteToWorker would deliver a message from this frontend to
        // `sessionId` rather than answer "Session not found".
        bool HasWorkerSession(uint64_t connectionId, const std::string& sessionId);

        // The runtime's effect of Network.clearBrowserCache on the HTTP module
        // cache (HttpLoader.h): the error message when it failed.
        std::optional<std::string> ClearModuleHttpCacheFromInspector();

        // Source map delivery to Chrome DevTools (Network.loadNetworkResource
        // + IO domain). V8's inspector doesn't implement these embedder
        // domains. The handlers are filesystem-only and thread-safe; they
        // serve any session (sessionId is echoed in the reply when non-empty).
        std::string HandleLoadNetworkResource(uint64_t connectionId, long long msgId, const std::string& url,
                                              const std::string& sessionId);
        std::string HandleIORead(uint64_t connectionId, long long msgId, const std::string& handle,
                                 std::optional<long long> offset, std::optional<long long> size,
                                 const std::string& sessionId);
        std::string HandleIOClose(uint64_t connectionId, long long msgId, const std::string& handle,
                                  const std::string& sessionId);

        // {N} specific helpers
        bool CallDomainHandlerFunction(v8::Local<v8::Context> context,
                                       v8::Local<v8::Function> domainMethodFunc,
                                       const v8::Local<v8::Object>& arg,
                                       v8::Local<v8::Object>& domainDebugger,
                                       v8::Local<v8::Value>& result,
                                       std::optional<std::string>& thrownMessage);
        std::string GetReturnMessageFromDomainHandlerResult(const v8::Local<v8::Value>& result,
                                                            const nlohmann::json& requestId);

        static std::atomic<JsV8InspectorClient*> instance;
        static constexpr int contextGroupId = 1;

        v8::Isolate* isolate_;
        // Read from the socket thread too, so not LoaderConfigFor(isolate_).
        std::shared_ptr<const nativescript::common::LoaderConfig> loaderConfig_;
        std::unique_ptr<V8Inspector> inspector_;
        v8::Persistent<v8::Context> context_;
        // Main isolate sessions, one per frontend; needs the isolate's Locker.
        std::unique_ptr<InspectorSessions> sessions_;
        // The runtime's loop. Outlives the runtime, after which it drops posts.
        std::shared_ptr<EventLoop> eventLoop_;
        // Work for the main isolate. Connect and disconnect go through the
        // same queue as messages so a frontend's session exists before its
        // first message and outlives its last. Taken from only under the
        // isolate's Locker.
        InspectorQueue messages_;
        // Written by the pause loop's thread. Read elsewhere only as a hint
        // unless the Locker is held, which that thread keeps for the whole
        // pause.
        std::atomic<bool> runningPauseLoop_{false};
        bool pauseTerminated_ = false;  // needs the Locker
        bool draining_ = false;         // runtime thread only
        std::atomic<bool> drainScheduled_{false};

        jclass inspectorClass_;
        jmethodID sendMethod_;

        // Connected frontends' websockets (global refs); guarded by
        // frontendsMutex_, which is never held while taking another lock or
        // writing to a socket.
        std::map<uint64_t, jobject> frontends_;
        std::mutex frontendsMutex_;

        // --debug-brk: the app's start, held for frontends to get ready. The
        // wait's thread applies the timeouts.
        using Clock = std::chrono::steady_clock;
        struct DebuggerWait {
            bool waiting = false;
            std::set<uint64_t> connected;
            // Frontends that may still be setting up, and when each stops
            // holding for not sending Runtime.runIfWaitingForDebugger.
            std::map<uint64_t, Clock::time_point> holders;
            // One was ready, so the last holder starts the app. Without it, a
            // frontend that came and went (a probe, a reload) leaves the app
            // waiting.
            bool anyReady = false;
            Clock::time_point deadline;
            // Past it, the app starts once no frontend holds it, ready or not.
            bool deadlinePassed = false;
            bool pauseBeforeApp = false;
        };
        DebuggerWait debuggerWait_;  // guarded by debuggerWaitMutex_
        std::mutex debuggerWaitMutex_;

        // Frontends that sent <Domain>.enable to a JS domain handler (DOM,
        // CSS, Network, ... from @nativescript/core). Those handlers are
        // global, so a <Domain>.disable only reaches them once no other
        // frontend wants the domain. A frontend wants it while one of its
        // enables succeeded or is still unanswered, until its disable or
        // disconnect. Needs the isolate's Locker.
        struct JsDomainEnabler {
            // Unique per entry: an enable answered after its frontend's
            // disable, or a later re-enable, leaves the new entry alone.
            uint64_t generation;
            int unanswered = 0;
            bool succeeded = false;
        };
        std::map<std::string, std::map<uint64_t, JsDomainEnabler>> jsDomainEnablers_;
        uint64_t lastEnablerGeneration_ = 0;
        // False when a disable or re-enable replaced the entry meanwhile.
        bool SettleJsDomainEnable(const std::string& domain, uint64_t connectionId,
                                  uint64_t generation, bool succeeded);

        // Requests a JS domain handler answers later, through
        // __inspectorSendEvent, by the id it was given: one unique across
        // frontends, standing for the frontend's own. Needs the isolate's
        // Locker.
        struct PendingJsReply {
            uint64_t connectionId;
            nlohmann::json id;
            // For an enable: its domain, and the entry generation it counts in.
            std::string enableDomain;
            uint64_t enableGeneration = 0;
        };
        std::map<int64_t, PendingJsReply> pendingJsReplies_;
        int64_t lastJsRequestId_ = 0;

        // ns:inspector state; needs the isolate's Locker.
        v8::Global<v8::Object> jsDomainRouter_;
        // Until the router is attached: frontends that sent <Domain>.enable
        // for a domain V8 does not implement.
        std::map<std::string, std::set<uint64_t>> rememberedEnables_;
        // Per domain V8 does not implement and frontend: a mark unique to the
        // last enable or disable it sent.
        std::map<std::string, std::map<uint64_t, uint64_t>> jsDomainLastCommands_;

        struct Subtype {
            uint64_t id;
            v8::Global<v8::Object> prototype;
            std::string name;
            v8::Global<v8::Function> describe;
        };
        // Newest last; the newest registration wins among those on the same
        // prototype. Needs the isolate's Locker.
        std::vector<Subtype> subtypes_;
        uint64_t lastSubtypeId_ = 0;
        // Set while a describe function runs: a value it logs is described by
        // its constructor's name instead of calling describe again.
        bool describing_ = false;
        // The registration `value` belongs to, or null. `instance` receives
        // the object it was matched on: the target of a Proxy. Runs no JS.
        const Subtype* MatchSubtype(v8::Local<v8::Value> value, v8::Local<v8::Object>* instance);
        // V8 calls valueSubtype for every object it mirrors, preview
        // properties included, so it runs no JS; only the description calls
        // `describe`. V8 drops a subtype that has no description.
        std::unique_ptr<StringBuffer> valueSubtype(v8::Local<v8::Value> value) override;
        std::unique_ptr<StringBuffer> descriptionForValueSubtype(v8::Local<v8::Context> context,
                                                                 v8::Local<v8::Value> value) override;

        // The process-global trace controller serves one frontend at a time.
        std::unique_ptr<tns::inspector::TracingAgentImpl> tracing_agent_;
        uint64_t tracingOwner_ = 0;  // guarded by tracingMutex_
        std::mutex tracingMutex_;

        // Streams backing Network.loadNetworkResource responses, read by the
        // frontend that opened them through IO.read/IO.close (how Chrome
        // DevTools fetches source maps from the target). Served on the socket
        // thread for any session. Like Chromium's DevToolsIOContext, a stream
        // lives until IO.close or until its frontend goes away.
        struct ResourceStream {
            uint64_t connectionId;
            std::string data;
            // Chromium sends valid UTF-8 as text and everything else as base64.
            bool binary = false;
            size_t lastReadPos = 0;
        };
        std::map<std::string, ResourceStream> resourceStreams_;
        int lastStreamId_ = 0;
        std::mutex resourceStreamsMutex_;

        // Worker targets, keyed by their flat-protocol sessionId. A registered
        // client pointer stays valid until UnregisterWorkerTarget (which runs
        // on the worker's own thread, before the client is deleted).
        struct WorkerTarget {
            int workerId;
            WorkerInspectorClient* client;
        };
        // Target domain state of one connected frontend.
        struct TargetState {
            bool autoAttach = false;
            // sessionIds of the workers announced to this frontend.
            std::set<std::string> announced;
        };
        // Both guarded by workerTargetsMutex_, which is taken before
        // frontendsMutex_. Worker attach and detach events are sent under it,
        // so a frontend never sees a worker's detach before its attach; a
        // frontend that stopped reading can hold it for up to the writer's
        // stall timeout. A frontend has a TargetState exactly while it is
        // connected, so nothing
        // reaches a worker on its behalf after the worker was told it
        // disconnected.
        std::map<std::string, WorkerTarget> workerTargets_;
        std::map<uint64_t, TargetState> targetStates_;
        std::mutex workerTargetsMutex_;
};
}

#endif /* JSV8INSPECTORCLIENT_H_ */

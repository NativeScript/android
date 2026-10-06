#ifndef WORKERINSPECTORCLIENT_H_
#define WORKERINSPECTORCLIENT_H_

#include <android/looper.h>

#include <atomic>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#include <src/inspector/v8-console-message.h>
#include "v8.h"
#include "v8-inspector.h"
#include "InspectorQueue.h"
#include "InspectorSessions.h"

namespace tns {

/*
 * V8 inspector for a single worker isolate, exposed to Chrome DevTools as a
 * child target ("Target.attachedToTarget") and addressed with flat-session
 * CDP messages (a top-level "sessionId" field). One instance per worker, with
 * one V8 session per frontend that talks to it, mirroring the iOS runtime's
 * WorkerInspectorClient.
 *
 * Threading: constructed and destroyed on the worker's own thread, and fed
 * under the worker isolate's Locker. Other threads interact only through
 * PushMessage/PushDisconnect/NotifyTerminating. Incoming messages are queued
 * and drained via an eventfd registered on the worker's ALooper (the same
 * mechanism as the worker's message inbox); while paused, a nested loop on
 * the paused thread pumps the same queue (the looper is NOT re-entered, so
 * postMessage deliveries stay queued during a pause, matching Chrome's
 * semantics). Commands that run no JS also interrupt the worker's JS, so a
 * busy worker can be paused.
 */
class WorkerInspectorClient final : public v8_inspector::V8InspectorClient {
    public:
        // Worker thread, with the worker isolate locked and its context created.
        // `workerTerminating` is the worker's own termination flag; the
        // worker outlives this client.
        WorkerInspectorClient(int workerId, v8::Isolate* isolate, ALooper* workerLooper,
                              const std::string& url, const std::atomic_bool& workerTerminating);
        ~WorkerInspectorClient() override;

        int WorkerId() const {
            return workerId_;
        }
        const std::string& SessionId() const {
            return sessionId_;
        }
        const std::string& TargetId() const {
            return targetId_;
        }
        const std::string& Url() const {
            return url_;
        }

        // Any thread, with the worker isolate guaranteed alive. Queues a CDP
        // message from a frontend and wakes the worker looper / a nested pause
        // loop. The frontend's first message creates its session, so callers
        // must stop pushing once they pushed its disconnect.
        void PushMessage(uint64_t connectionId, const std::string& method, const std::string& message);

        // Any thread. Drops the frontend's session.
        void PushDisconnect(uint64_t connectionId);

        // Any thread. Unblocks a paused worker and makes it drop all inspector
        // work; used by WorkerWrapper::Terminate together with TerminateExecution.
        void NotifyTerminating();

        // The thread running the worker's JS, from the interrupt PushMessage
        // requests.
        void DispatchInterrupting();

        // Thread holding the worker isolate's Locker (the worker thread, or the
        // main thread under __runOnMainThread). Mirrors
        // JsV8InspectorClient::consoleLogCallback for this isolate.
        void consoleLog(v8_inspector::ConsoleAPIType method,
                        const std::vector<v8::Local<v8::Value>>& args);

        // Overrides of V8InspectorClient
        void runMessageLoopOnPause(int contextGroupId) override;
        void quitMessageLoopOnPause() override;
        double currentTimeMS() override;
        void installAdditionalCommandLineAPI(v8::Local<v8::Context> context,
                                             v8::Local<v8::Object> commandLineAPI) override;

    private:
        static constexpr int contextGroupId = 1;

        static int InspectorMessagesCallback(int fd, int events, void* data);

        void DrainIncoming();
        void PushIncoming(InspectorQueue::Item item);
        void WakeWorker();
        void HandleIncoming(const InspectorQueue::Item& item);
        void SendWrapped(uint64_t connectionId, const std::string& message);

        v8::Local<v8::Context> ensureDefaultContextInGroup(int contextGroupId) override;

        int workerId_;
        std::string sessionId_;
        std::string targetId_;
        std::string url_;
        v8::Isolate* isolate_;
        ALooper* workerLooper_;
        int eventFd_ = -1;

        std::unique_ptr<v8_inspector::V8Inspector> inspector_;
        std::unique_ptr<InspectorSessions> sessions_;
        v8::Persistent<v8::Context> context_;

        InspectorQueue incoming_;  // taken from only under the Locker

        std::atomic<bool> dying_{false};
        std::atomic<bool> pauseTerminated_{false};
        // Read by the pause loop, which leaves on it without NotifyTerminating:
        // a pause entered while WorkerWrapper::ConsoleLog holds
        // inspectorMutex_ would otherwise keep Terminate() waiting for that
        // mutex.
        const std::atomic_bool& workerTerminating_;
        // Written by the pause loop's thread; see JsV8InspectorClient.
        std::atomic<bool> runningPauseLoop_{false};
};

}  // namespace tns

#endif /* WORKERINSPECTORCLIENT_H_ */

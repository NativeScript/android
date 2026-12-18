#ifndef INSPECTORSESSIONS_H_
#define INSPECTORSESSIONS_H_

#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <optional>
#include <set>
#include <string>

#include "v8-inspector.h"

namespace tns {

// One V8InspectorSession per connected frontend, all on one isolate and
// context group. Each session's output goes only to its own frontend.
//
// Every method requires the isolate's Locker. JS may run on any thread that
// takes it, so a pause loop and an interrupt can feed the sessions from
// another thread than the isolate's own.
class InspectorSessions {
    public:
        using Output = std::function<void(uint64_t connectionId, const std::string& message)>;

        InspectorSessions(v8::Isolate* isolate, int contextGroupId, Output output);
        ~InspectorSessions();

        // Creates the frontend's session unless it already has one.
        void Connect(v8_inspector::V8Inspector* inspector, uint64_t connectionId);

        // Ignored for a frontend without a session or one being closed.
        void Dispatch(uint64_t connectionId, const std::string& method, const std::string& message);

        // Destroys the frontend's session. Its destructor disables its agents,
        // so a pause ends only if no other frontend still has the debugger
        // enabled. A session with V8 frames on the stack cannot be destroyed:
        // it may be dispatching (a pause loop can sit under its
        // dispatchProtocolMessage), or serializing an object whose getter
        // paused. It then gets Debugger.disable right away and is destroyed
        // once its dispatch returns or the pause is over.
        void Disconnect(uint64_t connectionId);

        // Brackets the isolate's pause loop.
        void PauseStarted();
        void PauseEnded();

        // Destroys the sessions whose frontend left during a pause. V8 still
        // uses the sessions after the pause loop returns, so call this from
        // the first drain after it.
        void DestroyClosed();

        // Destroys every session. Never while any of them is dispatching.
        void DisconnectAll();

        bool Has(uint64_t connectionId) const;

        // The frontend's session, or null once it is gone or closing.
        v8_inspector::V8InspectorSession* Find(uint64_t connectionId) const;

        // Whether a frontend's Runtime.terminateExecution is in progress. V8
        // answers it only once it has cancelled the termination, so this goes
        // false no later than the termination itself.
        bool TerminationRequested() const;

    private:
        class Channel;
        struct Session {
            std::unique_ptr<Channel> channel;
            std::unique_ptr<v8_inspector::V8InspectorSession> session;
            int dispatchDepth = 0;
            bool closing = false;
            bool debuggerEnabled = false;
            bool runtimeEnabled = false;
            // Asked for a pause that has not happened yet.
            bool pausePending = false;
            // Ids of the Runtime.terminateExecution calls not answered yet.
            std::set<int> terminateCalls;
            // Dispatching the runtime's own command, whose id a frontend may
            // also use.
            bool internalDispatch = false;
        };

        // V8 keeps a pending pause, and the step in progress, per thread, and
        // that state does not survive here. Releasing a thread's outermost
        // Locker frees it, which every thread entering an Android runtime does
        // after each call, and another thread's Locker turns off the hook it
        // depends on. It is also unsafe to leave behind: a step that outlives
        // its JS frames crashes Debug::RestoreDebug when the thread's state is
        // restored from an archive (another thread having held the Locker). So
        // a pending pause is set again whenever JS is entered, and a step that
        // ran off the end of its JS becomes a pending pause.
        static void OnCallEntered(v8::Isolate* isolate);
        static void OnCallCompleted(v8::Isolate* isolate);
        static void OnMicrotasksCompleted(v8::Isolate* isolate, void* data);
        void FinishStep();
        void TrackPause(uint64_t connectionId, Session* session, const std::string& method,
                        const std::string& message);

        void DispatchTo(Session* session, const std::string& message);
        void Destroy(uint64_t connectionId);
        // V8 stops capturing stack traces for uncaught exceptions once no
        // session has the Runtime domain enabled; the runtime needs them.
        void RestoreStackCaptureIfUnused();

        v8::Isolate* isolate_;
        int contextGroupId_;
        Output output_;
        bool callbacksAdded_ = false;
        std::map<uint64_t, std::unique_ptr<Session>> sessions_;
        // Connection ids are never reused, so work for a frontend that runs
        // after its disconnect, in whatever order, must not open a session.
        std::set<uint64_t> departed_;
        bool paused_ = false;
        // A step was requested and nothing has paused since.
        bool stepping_ = false;
        // Who to pause for once the step runs off the end, 0 for nobody.
        uint64_t stepper_ = 0;
};

}  // namespace tns

#endif /* INSPECTORSESSIONS_H_ */

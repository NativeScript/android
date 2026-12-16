#ifndef INSPECTORQUEUE_H_
#define INSPECTORQUEUE_H_

#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <deque>
#include <mutex>
#include <string>
#include <vector>

namespace tns {

// Frontend messages waiting for an isolate, in arrival order. Push from any
// thread; take only while holding the isolate's Locker, so that a pause loop
// on another thread (which holds it throughout) and the isolate's own drain
// never split a frontend's messages between them.
class InspectorQueue {
    public:
        struct Item {
            enum class Kind { kConnect, kDisconnect, kMessage };
            uint64_t connectionId = 0;
            Kind kind = Kind::kMessage;
            std::string method;
            std::string message;
            bool interrupting = false;  // see Interrupts
        };

        InspectorQueue() = default;
        InspectorQueue(const InspectorQueue&) = delete;
        InspectorQueue& operator=(const InspectorQueue&) = delete;

        // Whether a command runs no JS, so it may be dispatched from an
        // interrupt in the middle of the isolate's JS and ahead of the
        // frontend's earlier commands. Chromium's list
        // (ShouldInterruptForMethod), without the domains V8 does not
        // implement and without Runtime.terminateExecution, which would unwind
        // the app's own frames.
        static bool Interrupts(const std::string& method);

        static Item Message(uint64_t connectionId, const std::string& method, std::string message);
        static Item Connect(uint64_t connectionId);
        static Item Disconnect(uint64_t connectionId);

        void Push(Item item);

        // Takes the oldest item. Returns false when there is none.
        bool Take(Item& item);

        // Takes the interrupting commands, and with them what they need of
        // their frontend's earlier items: its connect, Debugger.enable and
        // Debugger.setSkipAllPauses, so that a frontend can pause an isolate
        // that was busy before it attached. Those run no JS either, but
        // overtake the frontend's other commands only for that. Nothing is
        // taken past a disconnect or Debugger.disable.
        std::vector<Item> TakeInterrupting();

        // Waits for a Push, at most `timeout`.
        void Wait(std::chrono::milliseconds timeout = std::chrono::milliseconds(1));

        // Ends a Wait in progress.
        void Wake();

    private:
        std::mutex mutex_;
        std::condition_variable pushed_;
        std::deque<Item> items_;
        // A Push or Wake not yet consumed by a Wait.
        bool signaled_ = false;
};

}  // namespace tns

#endif /* INSPECTORQUEUE_H_ */

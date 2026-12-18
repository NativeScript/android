#include "InspectorSessions.h"

#include <src/debug/debug-interface.h>
#include <src/inspector/string-util.h>

#include <limits>
#include <set>
#include <string>

#include "Runtime.h"
#include "RuntimeState.h"
#include "third_party/json.hpp"

using namespace v8;
using namespace v8_inspector;

namespace tns {

namespace {
StringView Make8BitStringView(const std::string& value) {
    return StringView(reinterpret_cast<const uint8_t*>(value.data()), value.size());
}

// Finds an isolate's sessions from the V8 callbacks, which carry no data.
struct SessionsSlot {
    InspectorSessions* sessions = nullptr;
};

InspectorSessions* SessionsFor(Isolate* isolate) {
    auto* slot = RuntimeState::For<SessionsSlot>(isolate);
    return slot != nullptr ? slot->sessions : nullptr;
}

constexpr const char* kDisableDebugger = "{\"id\":0,\"method\":\"Debugger.disable\"}";

// Of the commands tracked here, those js_protocol.pdl gives no parameters. V8
// never reads their params, so it runs them even with array params.
bool TakesNoParams(const nlohmann::json& method) {
    return method == "Runtime.enable" || method == "Runtime.disable" || method == "Debugger.disable" ||
           method == "Debugger.pause" || method == "Debugger.stepOut";
}

// The envelope V8 dispatches; it answers any other message with an error and
// changes nothing. An id is any number with an int32 value, so 5.0 counts.
bool IsDispatchedEnvelope(const nlohmann::json& m) {
    if (!m.is_object()) {
        return false;
    }
    auto method = m.find("method");
    bool paramsMayBeArray = method != m.end() && TakesNoParams(*method);
    for (const auto& item : m.items()) {
        const std::string& key = item.key();
        const nlohmann::json& value = item.value();
        bool valid = key == "id" || (key == "method" && value.is_string()) ||
                     (key == "params" && (value.is_object() || value.is_null() ||
                                          (value.is_array() && paramsMayBeArray))) ||
                     (key == "sessionId" && value.is_string());
        if (!valid) {
            return false;
        }
    }
    auto id = m.find("id");
    if (id == m.end() || !id->is_number()) {
        return false;
    }
    double value = id->get<double>();
    return value >= std::numeric_limits<int32_t>::min() &&
           value <= std::numeric_limits<int32_t>::max() && static_cast<int32_t>(value) == value;
}

// crdtp refuses an envelope that repeats a key; nlohmann keeps the last one.
nlohmann::json ParseEnvelope(const std::string& message) {
    std::set<std::string> keys;
    bool repeated = false;
    nlohmann::json parsed = nlohmann::json::parse(
            message,
            [&](int depth, nlohmann::json::parse_event_t event, nlohmann::json& value) {
                if (depth == 1 && event == nlohmann::json::parse_event_t::key) {
                    repeated |= !keys.insert(value.get<std::string>()).second;
                }
                return true;
            },
            false);
    return repeated ? nlohmann::json(nlohmann::json::value_t::discarded) : parsed;
}

bool IsDispatched(const std::string& message) {
    return IsDispatchedEnvelope(ParseEnvelope(message));
}
}  // namespace

class InspectorSessions::Channel final : public V8Inspector::Channel {
    public:
        Channel(const Output& output, uint64_t connectionId, Session& session)
            : output_(output), connectionId_(connectionId), session_(session) {}

        void sendResponse(int callId, std::unique_ptr<StringBuffer> message) override {
            if (!session_.terminateCalls.empty() && !session_.internalDispatch) {
                session_.terminateCalls.erase(callId);
            }
            output_(connectionId_, toString16(message->string()).utf8());
        }

        void sendNotification(std::unique_ptr<StringBuffer> message) override {
            output_(connectionId_, toString16(message->string()).utf8());
        }

        void flushProtocolNotifications() override {}

    private:
        const Output& output_;
        uint64_t connectionId_;
        Session& session_;
};

InspectorSessions::InspectorSessions(Isolate* isolate, int contextGroupId, Output output)
    : isolate_(isolate), contextGroupId_(contextGroupId), output_(std::move(output)) {
    if (auto* slot = RuntimeState::For<SessionsSlot>(isolate_)) {
        slot->sessions = this;
        isolate_->AddBeforeCallEnteredCallback(OnCallEntered);
        isolate_->AddCallCompletedCallback(OnCallCompleted);
        isolate_->AddMicrotasksCompletedCallback(OnMicrotasksCompleted, this);
        callbacksAdded_ = true;
    }
}

InspectorSessions::~InspectorSessions() {
    if (callbacksAdded_) {
        if (auto* slot = RuntimeState::For<SessionsSlot>(isolate_)) {
            slot->sessions = nullptr;
        }
        isolate_->RemoveBeforeCallEnteredCallback(OnCallEntered);
        isolate_->RemoveCallCompletedCallback(OnCallCompleted);
        isolate_->RemoveMicrotasksCompletedCallback(OnMicrotasksCompleted, this);
    }
    this->DisconnectAll();
}

void InspectorSessions::OnCallEntered(Isolate* isolate) {
    InspectorSessions* sessions = SessionsFor(isolate);
    if (sessions == nullptr || sessions->paused_) {
        return;
    }
    for (const auto& entry : sessions->sessions_) {
        if (entry.second->pausePending) {
            v8::debug::SetBreakOnNextFunctionCall(isolate);
            return;
        }
    }
}

void InspectorSessions::OnCallCompleted(Isolate* isolate) {
    if (InspectorSessions* sessions = SessionsFor(isolate)) {
        sessions->FinishStep();
    }
}

void InspectorSessions::OnMicrotasksCompleted(Isolate* isolate, void* data) {
    static_cast<InspectorSessions*>(data)->FinishStep();
}

void InspectorSessions::FinishStep() {
    if (!stepping_ || paused_) {
        return;
    }
    HandleScope handle_scope(isolate_);
    if (StackTrace::CurrentStackTrace(isolate_, 1)->GetFrameCount() != 0) {
        return;
    }
    stepping_ = false;
    v8::debug::ClearStepping(isolate_);
    auto it = sessions_.find(stepper_);
    if (it != sessions_.end() && it->second->debuggerEnabled && !it->second->closing) {
        it->second->pausePending = true;
    }
}

void InspectorSessions::TrackPause(uint64_t connectionId, Session* session, const std::string& method,
                                   const std::string& message) {
    // Parsed only for the commands tracked here, which are rare.
    std::optional<nlohmann::json> parsed;
    auto accepted = [&]() -> const nlohmann::json* {
        if (!parsed) {
            parsed = ParseEnvelope(message);
        }
        return IsDispatchedEnvelope(*parsed) ? &*parsed : nullptr;
    };
    auto boolParam = [](const nlohmann::json& m, const char* name) -> std::optional<bool> {
        if (m.contains("params") && m["params"].is_object() && m["params"].contains(name) &&
                m["params"][name].is_boolean()) {
            return m["params"][name].get<bool>();
        }
        return std::nullopt;
    };

    if (method == "Runtime.enable") {
        if (accepted()) {
            session->runtimeEnabled = true;
        }
    } else if (method == "Debugger.enable") {
        if (accepted()) {
            session->debuggerEnabled = true;
        }
    } else if (method == "Debugger.disable") {
        if (accepted()) {
            session->debuggerEnabled = false;
            session->pausePending = false;
        }
    } else if (method == "Debugger.setSkipAllPauses") {
        const nlohmann::json* m = accepted();
        if (m != nullptr && boolParam(*m, "skip") == true) {
            session->pausePending = false;
        }
    } else if (method == "Debugger.setBreakpointsActive") {
        const nlohmann::json* m = accepted();
        if (m != nullptr && boolParam(*m, "active") == false) {
            session->pausePending = false;
        }
    } else if (method == "Runtime.terminateExecution") {
        // Before the dispatch, which answers at once a call V8 turns down.
        if (const nlohmann::json* m = accepted()) {
            session->terminateCalls.insert(static_cast<int>(m->at("id").get<double>()));
        }
    } else if (method == "Debugger.pause") {
        if (accepted()) {
            session->pausePending = session->debuggerEnabled && !paused_;
        }
    } else if (paused_ && (method == "Debugger.stepInto" || method == "Debugger.stepOver" ||
                           method == "Debugger.stepOut") && accepted()) {
        stepping_ = true;
        // Like V8, whose step over or into a return pauses in the next
        // function called.
        stepper_ = method == "Debugger.stepOut" ? 0 : connectionId;
    } else if (paused_ && (method == "Debugger.resume" || method == "Debugger.continueToLocation" ||
                           method == "Debugger.restartFrame") && accepted()) {
        // The pause goes on after a step only if V8 rejected it.
        stepping_ = false;
        stepper_ = 0;
    }
}

void InspectorSessions::Connect(V8Inspector* inspector, uint64_t connectionId) {
    if (sessions_.count(connectionId) != 0 || departed_.count(connectionId) != 0) {
        return;
    }

    Isolate::Scope isolate_scope(isolate_);
    HandleScope handle_scope(isolate_);

    auto entry = std::make_unique<Session>();
    entry->channel = std::make_unique<Channel>(output_, connectionId, *entry);
    entry->session = inspector->connect(contextGroupId_, entry->channel.get(), {},
                                        V8Inspector::kFullyTrusted);
    sessions_.emplace(connectionId, std::move(entry));
}

void InspectorSessions::Dispatch(uint64_t connectionId, const std::string& method,
                                 const std::string& message) {
    auto it = sessions_.find(connectionId);
    if (it == sessions_.end() || it->second->closing) {
        return;
    }

    Session* session = it->second.get();
    // Before the dispatch, which can pause.
    this->TrackPause(connectionId, session, method, message);
    this->DispatchTo(session, message);
    if (method == "Runtime.disable" && session->runtimeEnabled && IsDispatched(message)) {
        session->runtimeEnabled = false;
        this->RestoreStackCaptureIfUnused();
    }
    if (session->closing && session->dispatchDepth == 0 && !paused_) {
        this->Destroy(connectionId);
    }
}

void InspectorSessions::DispatchTo(Session* session, const std::string& message) {
    Isolate::Scope isolate_scope(isolate_);
    HandleScope handle_scope(isolate_);

    // Destroy never runs while this is above zero, so `session` stays valid
    // across the call even if the frontend disconnects inside it.
    session->dispatchDepth++;
    std::unique_ptr<int, void (*)(int*)> dispatched(&session->dispatchDepth,
                                                     [](int* depth) { --*depth; });
    session->session->dispatchProtocolMessage(Make8BitStringView(message));
}

void InspectorSessions::Disconnect(uint64_t connectionId) {
    departed_.insert(connectionId);
    auto it = sessions_.find(connectionId);
    if (it == sessions_.end()) {
        return;
    }

    Session* session = it->second.get();
    if (session->dispatchDepth == 0 && !paused_) {
        this->Destroy(connectionId);
        return;
    }

    if (!session->closing) {
        session->closing = true;
        session->debuggerEnabled = false;
        session->pausePending = false;
        session->internalDispatch = true;
        this->DispatchTo(session, kDisableDebugger);
        session->internalDispatch = false;
    }
}

void InspectorSessions::PauseStarted() {
    paused_ = true;
    stepping_ = false;
    stepper_ = 0;
    for (auto& entry : sessions_) {
        entry.second->pausePending = false;
    }
}

void InspectorSessions::PauseEnded() {
    paused_ = false;
}

void InspectorSessions::DestroyClosed() {
    if (paused_) {
        return;
    }
    for (auto it = sessions_.begin(); it != sessions_.end();) {
        uint64_t connectionId = it->first;
        bool destroy = it->second->closing && it->second->dispatchDepth == 0;
        ++it;
        if (destroy) {
            this->Destroy(connectionId);
        }
    }
}

void InspectorSessions::DisconnectAll() {
    while (!sessions_.empty()) {
        this->Destroy(sessions_.begin()->first);
    }
}

bool InspectorSessions::Has(uint64_t connectionId) const {
    auto it = sessions_.find(connectionId);
    return it != sessions_.end() && !it->second->closing;
}

V8InspectorSession* InspectorSessions::Find(uint64_t connectionId) const {
    auto it = sessions_.find(connectionId);
    return it != sessions_.end() && !it->second->closing ? it->second->session.get() : nullptr;
}

bool InspectorSessions::TerminationRequested() const {
    for (const auto& entry : sessions_) {
        if (!entry.second->terminateCalls.empty()) {
            return true;
        }
    }
    return false;
}

void InspectorSessions::Destroy(uint64_t connectionId) {
    auto node = sessions_.extract(connectionId);
    if (node.empty()) {
        return;
    }

    Isolate::Scope isolate_scope(isolate_);
    HandleScope handle_scope(isolate_);
    // The session uses its channel until its destructor returns.
    node.mapped()->session.reset();
    node.mapped()->channel.reset();
    if (node.mapped()->runtimeEnabled) {
        this->RestoreStackCaptureIfUnused();
    }
}

void InspectorSessions::RestoreStackCaptureIfUnused() {
    for (const auto& entry : sessions_) {
        if (entry.second->runtimeEnabled) {
            return;
        }
    }
    Runtime::CaptureUncaughtExceptionStackTraces(isolate_);
}

}  // namespace tns

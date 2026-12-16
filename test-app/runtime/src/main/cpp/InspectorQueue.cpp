#include "InspectorQueue.h"

#include <algorithm>
#include <chrono>
#include <iterator>
#include <map>
#include <set>

namespace tns {

namespace {
bool IsPrerequisite(const InspectorQueue::Item& item) {
    return item.kind == InspectorQueue::Item::Kind::kConnect || item.method == "Debugger.enable" ||
           item.method == "Debugger.setSkipAllPauses";
}

bool IsBarrier(const InspectorQueue::Item& item) {
    return item.kind == InspectorQueue::Item::Kind::kDisconnect || item.method == "Debugger.disable";
}
}  // namespace

bool InspectorQueue::Interrupts(const std::string& method) {
    static constexpr const char* kMethods[] = {
        "Debugger.getPossibleBreakpoints", "Debugger.getScriptSource",
        "Debugger.getStackTrace",          "Debugger.pause",
        "Debugger.removeBreakpoint",       "Debugger.resume",
        "Debugger.setBreakpoint",          "Debugger.setBreakpointByUrl",
        "Debugger.setBreakpointsActive",
    };
    return std::any_of(std::begin(kMethods), std::end(kMethods),
                       [&](const char* name) { return method == name; });
}

InspectorQueue::Item InspectorQueue::Message(uint64_t connectionId, const std::string& method,
                                             std::string message) {
    return {connectionId, Item::Kind::kMessage, method, std::move(message), Interrupts(method)};
}

InspectorQueue::Item InspectorQueue::Connect(uint64_t connectionId) {
    return {connectionId, Item::Kind::kConnect};
}

InspectorQueue::Item InspectorQueue::Disconnect(uint64_t connectionId) {
    return {connectionId, Item::Kind::kDisconnect};
}

void InspectorQueue::Push(Item item) {
    {
        std::lock_guard<std::mutex> lock(mutex_);
        items_.push_back(std::move(item));
        signaled_ = true;
    }
    pushed_.notify_all();
}

bool InspectorQueue::Take(Item& item) {
    std::lock_guard<std::mutex> lock(mutex_);
    if (items_.empty()) {
        return false;
    }
    item = std::move(items_.front());
    items_.pop_front();
    return true;
}

std::vector<InspectorQueue::Item> InspectorQueue::TakeInterrupting() {
    std::vector<Item> taken;
    std::lock_guard<std::mutex> lock(mutex_);

    // The index after each frontend's last command to take.
    std::map<uint64_t, size_t> ends;
    std::set<uint64_t> blocked;
    for (size_t i = 0; i < items_.size(); i++) {
        const Item& item = items_[i];
        if (IsBarrier(item)) {
            blocked.insert(item.connectionId);
        } else if (item.interrupting && blocked.count(item.connectionId) == 0) {
            ends[item.connectionId] = i + 1;
        }
    }

    size_t index = 0;
    for (auto it = items_.begin(); it != items_.end(); index++) {
        auto end = ends.find(it->connectionId);
        if (end != ends.end() && index < end->second && (it->interrupting || IsPrerequisite(*it))) {
            taken.push_back(std::move(*it));
            it = items_.erase(it);
        } else {
            ++it;
        }
    }
    return taken;
}

void InspectorQueue::Wait(std::chrono::milliseconds timeout) {
    std::unique_lock<std::mutex> lock(mutex_);
    pushed_.wait_for(lock, timeout, [this]() { return signaled_; });
    signaled_ = false;
}

void InspectorQueue::Wake() {
    {
        std::lock_guard<std::mutex> lock(mutex_);
        signaled_ = true;
    }
    pushed_.notify_all();
}

}  // namespace tns

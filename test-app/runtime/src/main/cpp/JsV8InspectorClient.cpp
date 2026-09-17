#include "JsV8InspectorClient.h"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <tuple>
#include <include/libplatform/libplatform.h>
#include <src/debug/debug-interface.h>
#include <src/inspector/string-util.h>
#include <src/inspector/v8-console-message.h>
#include <src/inspector/v8-debugger.h>
#include <src/inspector/v8-inspector-impl.h>
#include <src/inspector/v8-inspector-session-impl.h>
#include <src/inspector/v8-runtime-agent-impl.h>
#include <src/inspector/v8-stack-trace-impl.h>

#include "Runtime.h"
#include "NativeScriptException.h"
#include "NativeScriptAssert.h"
#include "NativeScriptPlatform.h"

#include "ArgConverter.h"
#include "Constants.h"
#include "EventLoop.h"
#include "File.h"
#include "HttpLoader.h"
#include "ns/JsError.h"
#include "ns/loader/CommonJs.h"
#include "ns/loader/LoaderState.h"
#include "ns/loader/ModuleIdentity.h"
#include "Util.h"
#include "Utils.h"
#include "WorkerInspectorClient.h"
#include "WorkerWrapper.h"

#include "ada/ada.h"

using namespace std;
using namespace tns;
using namespace v8;

using namespace v8_inspector;
using namespace inspector;

using json = nlohmann::json;

// Utility functions for converting between inspector StringView and UTF8 string

static inline v8_inspector::StringView stringToStringView(const std::string &str) {
    auto* chars = reinterpret_cast<const uint8_t*>(str.c_str());
    return { chars, str.length() };
}

namespace {

// Scheme advertised to the frontend for source maps the runtime can serve.
// Chrome DevTools never loads `file:` (or `data:`/`devtools:`) resources
// through the target -- PageResourceLoader routes those to the frontend host
// machine, which cannot see files on the device. Any other scheme is fetched
// with Network.loadNetworkResource, which we answer from disk.
constexpr const char* kSourceMapScheme = "nsruntime://";

// How long --debug-brk holds the app for frontends, and how long a frontend
// that never sends Runtime.runIfWaitingForDebugger holds it.
constexpr auto kDebuggerWaitTimeout = std::chrono::seconds(30);
constexpr auto kDebuggerHoldFallback = std::chrono::seconds(3);

// The path a file: script URL names, read the way the runtime wrote it (a '%'
// is not an escape under legacy origins); empty when it names none.
std::string ScriptUrlPath(const std::string& url,
                          const nativescript::common::LoaderConfig& config) {
    return nativescript::common::loader::OriginToPath(url, config).value_or(std::string());
}

// A script URL naming a file on the device: file:, or app: for one below the
// app root (what appSchemeOrigins reports).
bool IsLocalScriptUrl(const std::string& url) {
    return url.rfind("file://", 0) == 0 || url.rfind("app:", 0) == 0;
}

std::string JsonDump(const json& value) {
    // replace invalid UTF-8 instead of throwing across the JNI boundary
    return value.dump(-1, ' ', false, json::error_handler_t::replace);
}

std::string FinishResponse(json& response, const std::string& sessionId) {
    if (!sessionId.empty()) {
        response["sessionId"] = sessionId;
    }
    return JsonDump(response);
}

// CDP integers are int32: Chromium's protocol bindings reject anything else,
// though an integral double such as 5.0 still counts.
bool GetInt32(const json& value, long long& out) {
    if (!value.is_number()) {
        return false;
    }
    double number = value.get<double>();
    if (number != std::trunc(number) || number < INT32_MIN || number > INT32_MAX) {
        return false;
    }
    out = static_cast<long long>(number);
    return true;
}

bool IsNetworkCacheMethod(const std::string& method) {
    return method == "Network.setCacheDisabled" || method == "Network.clearBrowserCache";
}

// Network.setCacheDisabled's required boolean `cacheDisabled`, if present.
std::optional<bool> SetCacheDisabledParam(const json& message) {
    if (!message.contains("params") || !message["params"].is_object()) {
        return std::nullopt;
    }
    const json& params = message["params"];
    if (!params.contains("cacheDisabled") || !params["cacheDisabled"].is_boolean()) {
        return std::nullopt;
    }
    return params["cacheDisabled"].get<bool>();
}

// What the runtime answers a Network cache command with when no JS handler
// does: `{}`, or an invalid-parameters error for a setCacheDisabled without a
// boolean `cacheDisabled`.
json NetworkCacheReply(long long id, const std::string& method, const json& message) {
    if (method == "Network.setCacheDisabled" && !SetCacheDisabledParam(message).has_value()) {
        return {{"id", id}, {"error", {{"code", -32602}, {"message", "Invalid parameters"}}}};
    }
    return {{"id", id}, {"result", json::object()}};
}

// `message` parsed, when it is a Network.setCacheDisabled or
// Network.clearBrowserCache command with an id for the main session, its id
// as an integer. Classified the way onFrontendMessageReceived classifies it:
// the text check only skips the parse for messages that can't name either
// method, and a \u escape could spell the name.
std::optional<json> ParseMainSessionNetworkCacheCommand(const std::string& message) {
    if (message.find("Network.setCacheDisabled") == std::string::npos &&
        message.find("Network.clearBrowserCache") == std::string::npos &&
        message.find("\\u") == std::string::npos) {
        return std::nullopt;
    }
    auto parsed = json::parse(message, nullptr, false);
    long long id = -1;
    if (parsed.is_discarded() || !parsed.is_object() || !parsed.contains("method") ||
        !parsed["method"].is_string() || !IsNetworkCacheMethod(parsed["method"].get<std::string>()) ||
        !parsed.contains("id") || !GetInt32(parsed["id"], id) ||
        (parsed.contains("sessionId") && parsed["sessionId"].is_string() &&
         !parsed["sessionId"].get<std::string>().empty())) {
        return std::nullopt;
    }
    parsed["id"] = id;
    return parsed;
}

// The runtime's reply to `message` when it is a main-session
// Network.setCacheDisabled or Network.clearBrowserCache command.
std::optional<std::string> MainSessionNetworkCacheReply(const std::string& message) {
    std::optional<json> parsed = ParseMainSessionNetworkCacheCommand(message);
    if (!parsed) {
        return std::nullopt;
    }
    return JsonDump(NetworkCacheReply((*parsed)["id"].get<long long>(),
                                      (*parsed)["method"].get<std::string>(), *parsed));
}

json SessionNotFoundReply(long long id, const std::string& sessionId) {
    return {{"id", id},
            {"sessionId", sessionId},
            {"error", {{"code", -32001}, {"message", "Session not found"}}}};
}

// Target.attachedToTarget event announcing a worker as a child target.
std::string BuildWorkerAttachedEvent(WorkerInspectorClient* client) {
    json attached = {{"method", "Target.attachedToTarget"},
                     {"params",
                      {{"sessionId", client->SessionId()},
                       {"targetInfo",
                        {{"targetId", client->TargetId()},
                         {"type", "worker"},
                         {"title", client->Url()},
                         {"url", client->Url()},
                         {"attached", true},
                         {"canAccessOpener", false}}},
                       {"waitingForDebugger", false}}}};
    return JsonDump(attached);
}

std::string Base64Encode(const char* data, size_t length) {
    static const char* kAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string encoded;
    encoded.reserve(((length + 2) / 3) * 4);
    size_t i = 0;
    for (; i + 2 < length; i += 3) {
        uint32_t chunk = (static_cast<uint8_t>(data[i]) << 16) |
                         (static_cast<uint8_t>(data[i + 1]) << 8) |
                         static_cast<uint8_t>(data[i + 2]);
        encoded.push_back(kAlphabet[(chunk >> 18) & 0x3F]);
        encoded.push_back(kAlphabet[(chunk >> 12) & 0x3F]);
        encoded.push_back(kAlphabet[(chunk >> 6) & 0x3F]);
        encoded.push_back(kAlphabet[chunk & 0x3F]);
    }
    if (i < length) {
        uint32_t chunk = static_cast<uint8_t>(data[i]) << 16;
        bool hasSecond = i + 1 < length;
        if (hasSecond) {
            chunk |= static_cast<uint8_t>(data[i + 1]) << 8;
        }
        encoded.push_back(kAlphabet[(chunk >> 18) & 0x3F]);
        encoded.push_back(kAlphabet[(chunk >> 12) & 0x3F]);
        encoded.push_back(hasSecond ? kAlphabet[(chunk >> 6) & 0x3F] : '=');
        encoded.push_back('=');
    }
    return encoded;
}

// The IO stream helpers below follow Chromium (base::IsStringUTF8,
// base::TruncateUTF8ToByteSize, DevToolsStreamFile) so IO.read behaves the
// same as in Chrome for every client.

// Length of the well-formed UTF-8 sequence starting at data[i] (no overlongs,
// surrogates or code points past U+10FFFF), or 0 if it is ill-formed or cut
// off at `length`.
size_t DecodeUtf8(const uint8_t* data, size_t i, size_t length, uint32_t& codePoint) {
    uint8_t lead = data[i];
    if (lead < 0x80) {
        codePoint = lead;
        return 1;
    }
    if (lead < 0xC2 || lead > 0xF4) {
        return 0;
    }
    static constexpr uint32_t kMinCodePoint[] = {0, 0, 0x80, 0x800, 0x10000};
    size_t count = lead >= 0xF0 ? 4 : lead >= 0xE0 ? 3 : 2;
    uint32_t min = kMinCodePoint[count];
    codePoint = lead & (0x7F >> count);
    if (length - i < count) {
        return 0;
    }
    for (size_t k = 1; k < count; ++k) {
        uint8_t trail = data[i + k];
        if ((trail & 0xC0) != 0x80) {
            return 0;
        }
        codePoint = (codePoint << 6) | (trail & 0x3F);
    }
    if (codePoint < min || codePoint > 0x10FFFF || (codePoint >= 0xD800 && codePoint <= 0xDFFF)) {
        return 0;
    }
    return count;
}

// base::IsValidCharacter: excludes noncharacters as well as surrogates.
bool IsValidCharacter(uint32_t c) {
    return c < 0xD800 || (c >= 0xE000 && c < 0xFDD0) ||
           (c > 0xFDEF && c <= 0x10FFFF && (c & 0xFFFE) != 0xFFFE);
}

bool IsStringUTF8(const std::string& value) {
    const auto* data = reinterpret_cast<const uint8_t*>(value.data());
    for (size_t i = 0; i < value.size();) {
        uint32_t codePoint;
        size_t count = DecodeUtf8(data, i, value.size(), codePoint);
        if (count == 0 || !IsValidCharacter(codePoint)) {
            return false;
        }
        i += count;
    }
    return true;
}

// base::TruncateUTF8ToByteSize: the length of the longest prefix of
// data[0, length) that ends right after a valid character, or 0 if none does.
size_t TruncateUTF8ToByteSize(const uint8_t* data, size_t length) {
    for (size_t i = length; i-- > 0;) {
        uint32_t codePoint;
        size_t count = DecodeUtf8(data, i, length, codePoint);
        if (count != 0 && IsValidCharacter(codePoint)) {
            return i + count;
        }
    }
    return 0;
}

// Opt-out via nativescript.config.ts (serialized into the bundled
// package.json): `android: { disableSourceMapURLRewrite: true }`, or the same
// key at the top level.
bool ShouldRewriteSourceMapURLs() {
    static bool disabled = []() {
        int length = 0;
        auto* data = static_cast<uint8_t*>(File::ReadBinary(Constants::APP_ROOT_FOLDER_PATH + "package.json", length));
        if (data == nullptr) {
            return false;
        }
        std::string content(reinterpret_cast<const char*>(data), length);
        delete[] data;

        auto parsed = json::parse(content, nullptr, false);
        if (parsed.is_discarded() || !parsed.is_object()) {
            return false;
        }

        const json* value = nullptr;
        if (parsed.contains("android") && parsed["android"].contains("disableSourceMapURLRewrite")) {
            value = &parsed["android"]["disableSourceMapURLRewrite"];
        } else if (parsed.contains("disableSourceMapURLRewrite")) {
            value = &parsed["disableSourceMapURLRewrite"];
        }
        return value != nullptr && value->is_boolean() && value->get<bool>();
    }();
    return !disabled;
}

// Rewrites the sourceMapURL of outgoing Debugger.scriptParsed /
// Debugger.scriptFailedToParse events from a file url (or a url relative to
// the script's file url) to an absolute nsruntime:// url, so DevTools
// requests the map through the target instead of the frontend host.
std::string MaybeRewriteSourceMapURL(const std::string& message,
                                     const nativescript::common::LoaderConfig& config) {
    if (message.find("\"Debugger.scriptParsed\"") == std::string::npos &&
            message.find("\"Debugger.scriptFailedToParse\"") == std::string::npos) {
        return message;
    }

    if (!ShouldRewriteSourceMapURLs()) {
        return message;
    }

    auto parsed = json::parse(message, nullptr, false);
    if (parsed.is_discarded() || !parsed.contains("params") || !parsed["params"].is_object()) {
        return message;
    }

    auto& params = parsed["params"];
    std::string sourceMapURL = params.value("sourceMapURL", "");
    if (sourceMapURL.empty() || sourceMapURL.rfind("data:", 0) == 0 ||
            sourceMapURL.rfind("http:", 0) == 0 || sourceMapURL.rfind("https:", 0) == 0 ||
            sourceMapURL.rfind(kSourceMapScheme, 0) == 0) {
        return message;
    }

    std::string path;
    if (IsLocalScriptUrl(sourceMapURL)) {
        path = ScriptUrlPath(sourceMapURL, config);
    } else if (sourceMapURL[0] == '/') {
        path = sourceMapURL;
    } else {
        // Relative to the script url, e.g. "bundle.js.map".
        std::string scriptUrl = params.value("url", "");
        if (!IsLocalScriptUrl(scriptUrl)) {
            return message;
        }
        std::string scriptPath = ScriptUrlPath(scriptUrl, config);
        auto lastSlash = scriptPath.rfind('/');
        if (lastSlash == std::string::npos) {
            return message;
        }
        path = scriptPath.substr(0, lastSlash + 1) + sourceMapURL;
    }

    if (path.empty()) {
        return message;
    }

    params["sourceMapURL"] = kSourceMapScheme + path;
    return JsonDump(parsed);
}

}  // namespace

JsV8InspectorClient::JsV8InspectorClient(v8::Isolate* isolate)
    : isolate_(isolate),
      loaderConfig_(nativescript::common::platform::LoaderSnapshot()),
      tracing_agent_(new tns::inspector::TracingAgentImpl()) {
    JEnv env;

    inspectorClass_ = env.FindClass("com/tns/AndroidJsV8Inspector");
    NS_CHECK(inspectorClass_ != nullptr);

    sendMethod_ = env.GetStaticMethodID(inspectorClass_, "send", "(Ljava/lang/Object;Ljava/lang/String;)V");
    NS_CHECK(sendMethod_ != nullptr);
}

void JsV8InspectorClient::onFrontendConnected(uint64_t connectionId, jobject socket) {
    {
        std::lock_guard<std::mutex> lock(debuggerWaitMutex_);
        debuggerWait_.connected.insert(connectionId);
        // Past the deadline the wait only lets earlier frontends finish.
        if (debuggerWait_.waiting && !debuggerWait_.deadlinePassed &&
                Clock::now() < debuggerWait_.deadline) {
            this->HoldForDebuggerLocked(connectionId);
        }
    }
    {
        std::lock_guard<std::mutex> lock(workerTargetsMutex_);
        targetStates_[connectionId] = TargetState();
    }
    this->Enqueue(InspectorQueue::Connect(connectionId));

    // Last: a send can use the socket at once, and its failure disconnects the
    // frontend, which must come after all of the above.
    JEnv env;
    jobject global = env.NewGlobalRef(socket);
    std::lock_guard<std::mutex> lock(frontendsMutex_);
    frontends_[connectionId] = global;
}

void JsV8InspectorClient::onFrontendDisconnected(uint64_t connectionId) {
    // Workers drop the frontend's sessions; their remaining output for it is
    // dropped by SendToConnection.
    {
        std::lock_guard<std::mutex> lock(workerTargetsMutex_);
        targetStates_.erase(connectionId);
        for (auto& entry : workerTargets_) {
            entry.second.client->PushDisconnect(connectionId);
        }
    }
    jobject socket = nullptr;
    {
        std::lock_guard<std::mutex> lock(frontendsMutex_);
        auto it = frontends_.find(connectionId);
        if (it != frontends_.end()) {
            socket = it->second;
            frontends_.erase(it);
        }
    }
    if (socket != nullptr) {
        JEnv env;
        env.DeleteGlobalRef(socket);
    }
    {
        std::lock_guard<std::mutex> lock(debuggerWaitMutex_);
        debuggerWait_.connected.erase(connectionId);
    }

    // Resource stream handles only have meaning to the frontend that opened
    // them, so drop any streams it never closed via IO.close.
    {
        std::lock_guard<std::mutex> lock(resourceStreamsMutex_);
        for (auto it = resourceStreams_.begin(); it != resourceStreams_.end();) {
            if (it->second.connectionId == connectionId) {
                it = resourceStreams_.erase(it);
            } else {
                ++it;
            }
        }
    }

    // Its Network.setCacheDisabled lasts only as long as the connection.
    SetModuleHttpCacheDisabledBy(connectionId, false);

    // Free the process-global trace controller for other frontends.
    {
        std::lock_guard<std::mutex> lock(tracingMutex_);
        if (tracingOwner_ == connectionId) {
            tracingOwner_ = 0;
            tracing_agent_->stopAndDiscard();
        }
    }

    this->Enqueue(InspectorQueue::Disconnect(connectionId));
}

// Chrome DevTools fetches source maps through the target: it sends
// Network.loadNetworkResource for the resolved sourceMappingURL and reads the
// returned stream with IO.read/IO.close. Neither domain is implemented by
// V8's inspector, so they are served here, on the websocket read thread --
// the isolate may be paused or busy running JS. The Target domain and
// worker-session routing live here for the same reason: a worker must stay
// debuggable while the main isolate is busy (and vice versa). None of this
// touches V8; everything else goes through the main isolate's queue.
void JsV8InspectorClient::onFrontendMessageReceived(uint64_t connectionId, const std::string& message) {
    auto parsed = json::parse(message, nullptr, false);
    std::string sessionId;
    std::string method;
    long long msgId = -1;
    if (!parsed.is_discarded() && parsed.is_object()) {
        if (parsed.contains("sessionId") && parsed["sessionId"].is_string()) {
            sessionId = parsed["sessionId"].get<std::string>();
        }
        if (parsed.contains("method") && parsed["method"].is_string()) {
            method = parsed["method"].get<std::string>();
        }
        if (parsed.contains("id")) {
            GetInt32(parsed["id"], msgId);
        }
    }

    // Network/IO first: they serve any session (sessionId echoed), including
    // worker source maps.
    if (method == "Network.loadNetworkResource") {
        std::string url;
        if (parsed["params"].is_object() && parsed["params"].contains("url") && parsed["params"]["url"].is_string()) {
            url = parsed["params"]["url"].get<std::string>();
        }
        this->SendRawToConnection(connectionId, HandleLoadNetworkResource(connectionId, msgId, url, sessionId));
        return;
    }

    if (method == "IO.read" || method == "IO.close") {
        std::string handle;
        std::optional<long long> offset;
        std::optional<long long> size;
        bool validParams = true;
        if (parsed.contains("params") && parsed["params"].is_object()) {
            const auto& params = parsed["params"];
            if (params.contains("handle")) {
                validParams &= params["handle"].is_string();
                if (params["handle"].is_string()) {
                    handle = params["handle"].get<std::string>();
                }
            }
            for (auto [name, value] : {std::pair{"offset", &offset}, std::pair{"size", &size}}) {
                if (params.contains(name)) {
                    long long parsedValue = 0;
                    validParams &= GetInt32(params[name], parsedValue);
                    *value = parsedValue;
                }
            }
        }
        std::string response;
        if (!validParams) {
            json error = {
                {"id", msgId},
                {"error", {{"code", -32602}, {"message", "Invalid parameters"}}}
            };
            response = FinishResponse(error, sessionId);
        } else {
            response = method == "IO.read"
                       ? HandleIORead(connectionId, msgId, handle, offset, size, sessionId)
                       : HandleIOClose(connectionId, msgId, handle, sessionId);
        }
        this->SendRawToConnection(connectionId, response);
        return;
    }

    // The Tracing domain never touches the isolate, so it is answered here
    // instead of on the main isolate's queue: flushing a large trace to the
    // frontend must not wait for (or block) JS. The dataCollected chunks are
    // pre-serialized by the trace writer and cannot carry a sessionId without
    // re-parsing them, so only the main session is served; V8 traces the whole
    // process anyway. The controller is process-global too, so one frontend
    // owns it from Tracing.start until its Tracing.end or disconnect.
    if (sessionId.empty() && method == "Tracing.start") {
        std::vector<std::string> categories;
        double bufferSizeInKb = 0;

        const json* traceConfig = nullptr;
        if (parsed.contains("params") && parsed["params"].is_object()) {
            const auto& params = parsed["params"];
            if (params.contains("traceConfig") && params["traceConfig"].is_object()) {
                traceConfig = &params["traceConfig"];
            } else if (params.contains("categories") && params["categories"].is_array()) {
                // deprecated flat format
                traceConfig = &params;
            }
        }

        if (traceConfig != nullptr) {
            const char* categoriesKey =
                traceConfig->contains("includedCategories") ? "includedCategories" : "categories";
            if (traceConfig->contains(categoriesKey) && (*traceConfig)[categoriesKey].is_array()) {
                for (const auto& category : (*traceConfig)[categoriesKey]) {
                    if (category.is_string()) {
                        categories.push_back(category.get<std::string>());
                    }
                }
            }
            if (traceConfig->contains("traceBufferSizeInKb") &&
                    (*traceConfig)["traceBufferSizeInKb"].is_number()) {
                bufferSizeInKb = (*traceConfig)["traceBufferSizeInKb"].get<double>();
            }
        }

        json reply = {{"id", msgId}};
        {
            std::lock_guard<std::mutex> lock(tracingMutex_);
            if (tracingOwner_ == 0 && tracing_agent_->start(categories, bufferSizeInKb)) {
                tracingOwner_ = connectionId;
                reply["result"] = json::object();
            } else {
                reply["error"] = {{"code", -32000}, {"message", "Tracing is already started"}};
            }
        }
        this->SendRawToConnection(connectionId, JsonDump(reply));
        return;
    }

    if (sessionId.empty() && method == "Tracing.end") {
        tns::inspector::TracingAgentImpl::Result trace;
        bool ended;
        {
            std::lock_guard<std::mutex> lock(tracingMutex_);
            ended = tracingOwner_ == connectionId && tracing_agent_->end(trace);
            if (ended) {
                tracingOwner_ = 0;
            }
        }
        if (!ended) {
            json error = {{"id", msgId},
                          {"error", {{"code", -32000}, {"message", "Tracing is not started"}}}};
            this->SendRawToConnection(connectionId, JsonDump(error));
            return;
        }

        // The ack must reach the frontend before the events it asked for.
        json ack = {{"id", msgId}, {"result", json::object()}};
        this->SendRawToConnection(connectionId, JsonDump(ack));
        for (const auto& traceMessage : trace.messages) {
            this->SendRawToConnection(connectionId, traceMessage);
        }
        json complete = {{"method", "Tracing.tracingComplete"},
                         {"params", {{"dataLossOccurred", trace.dataLossOccurred}}}};
        this->SendRawToConnection(connectionId, JsonDump(complete));
        return;
    }

    // DevTools discovers worker targets through the Target domain: its
    // ChildTargetManager sends Target.setAutoAttach {flatten: true} right
    // after connecting, and from then on expects Target.attachedToTarget /
    // Target.detachedFromTarget events.
    if (method == "Target.setAutoAttach") {
        json ack = {{"id", msgId}, {"result", json::object()}};
        if (!sessionId.empty()) {
            // Workers have no child targets of their own; just ack.
            this->SendRawToConnection(connectionId, FinishResponse(ack, sessionId));
            return;
        }

        bool autoAttach = parsed["params"].is_object() && parsed["params"].contains("autoAttach") &&
                          parsed["params"]["autoAttach"].is_boolean() &&
                          parsed["params"]["autoAttach"].get<bool>();
        // Sent under the lock, as are the worker register/unregister events, so
        // a frontend never sees a worker's attach after its detach. Sends
        // queue for the socket's writer and never call back into the runtime.
        std::lock_guard<std::mutex> lock(workerTargetsMutex_);
        auto it = targetStates_.find(connectionId);
        if (it == targetStates_.end()) {
            return;
        }
        // The ack goes before any attachedToTarget events.
        this->SendRawToConnection(connectionId, JsonDump(ack));
        it->second.autoAttach = autoAttach;
        if (autoAttach) {
            for (auto& entry : workerTargets_) {
                if (it->second.announced.insert(entry.first).second) {
                    this->SendRawToConnection(connectionId, BuildWorkerAttachedEvent(entry.second.client));
                }
            }
        }
        return;
    }

    if (method == "Target.setDiscoverTargets" || method == "Target.setRemoteLocations" ||
            method == "Target.detachFromTarget") {
        json ack = {{"id", msgId}, {"result", json::object()}};
        this->SendRawToConnection(connectionId, FinishResponse(ack, sessionId));
        return;
    }

    // The runtime's part of the HTTP module cache commands, from any session
    // and even while paused. A main-session command then continues to the JS
    // Network domain handler, if one is registered, for the response. Workers
    // have no JS domain handlers, so a worker session is answered here.
    // Without an int32 id the message is no command: it has no effect and goes
    // on to the normal routing below, where V8 rejects it.
    long long cacheCommandId = 0;
    if (IsNetworkCacheMethod(method) && parsed.contains("id") &&
            GetInt32(parsed["id"], cacheCommandId)) {
        if (!sessionId.empty() && !this->HasWorkerSession(connectionId, sessionId)) {
            this->SendRawToConnection(connectionId, JsonDump(SessionNotFoundReply(cacheCommandId, sessionId)));
            return;
        }
        if (method == "Network.clearBrowserCache") {
            // A failed clear is answered here, for every session, so the JS
            // handler can't report success for it.
            if (std::optional<std::string> failure = ClearModuleHttpCacheFromInspector()) {
                json error = {{"id", cacheCommandId}, {"error", {{"code", -32000}, {"message", *failure}}}};
                this->SendRawToConnection(connectionId, FinishResponse(error, sessionId));
                return;
            }
        } else if (std::optional<bool> cacheDisabled = SetCacheDisabledParam(parsed)) {
            SetModuleHttpCacheDisabledBy(connectionId, *cacheDisabled);
        }
        if (!sessionId.empty()) {
            json reply = NetworkCacheReply(cacheCommandId, method, parsed);
            this->SendRawToConnection(connectionId, FinishResponse(reply, sessionId));
            return;
        }
    }

    // Flat-session protocol: a top-level sessionId addresses a worker target.
    if (!sessionId.empty()) {
        this->RouteToWorker(connectionId, sessionId, method, msgId, message);
        return;
    }

    this->Enqueue(InspectorQueue::Message(connectionId, method, message));
}

void JsV8InspectorClient::Enqueue(InspectorQueue::Item item) {
    // The runtime is gone, and nothing will drain the queue again.
    if (eventLoop_ == nullptr || eventLoop_->IsStopped()) {
        return;
    }

    bool interrupting = item.interrupting;
    bool waitDrains;
    {
        // The debug-brk wait drains the queue itself. A drain posted meanwhile
        // would stay queued until the looper runs, and a queued entry no pump
        // can take turns the boot pumps' waits into 10 ms sleeps.
        std::lock_guard<std::mutex> lock(debuggerWaitMutex_);
        waitDrains = debuggerWait_.waiting;
        messages_.Push(std::move(item));
    }
    if (!waitDrains) {
        this->ScheduleMessageDrain();
    }

    // Whichever comes first dispatches it: the drain, or JS that keeps the
    // runtime's thread too busy to drain. The main isolate lives as long as
    // its loop, which is not stopped.
    if (interrupting) {
        isolate_->RequestInterrupt(
            [](v8::Isolate* isolate, void* data) {
                static_cast<JsV8InspectorClient*>(data)->DispatchInterrupting();
            },
            this);
    }
}

void JsV8InspectorClient::DispatchInterrupting() {
    for (const auto& item : messages_.TakeInterrupting()) {
        if (item.kind == InspectorQueue::Item::Kind::kConnect) {
            sessions_->Connect(inspector_.get(), item.connectionId);
        } else {
            sessions_->Dispatch(item.connectionId, item.method, item.message);
        }
    }
}

void JsV8InspectorClient::ScheduleMessageDrain() {
    // Bare: the drain must not wait for the Locker when a pause on another
    // thread will pump the queue anyway.
    if (drainScheduled_.exchange(true)) {
        return;
    }
    eventLoop_->PostInternalBare([this]() { this->DrainMessages(); });
}

void JsV8InspectorClient::DrainMessages() {
    // Before taking anything: what arrives from here on schedules a new drain.
    drainScheduled_ = false;
    this->DrainQueued();
}

void JsV8InspectorClient::DrainQueued() {
    // A command can run a nested loop; what arrives meanwhile waits for it.
    if (draining_) {
        return;
    }
    draining_ = true;
    // Also when a native exception from evaluated code unwinds the drain.
    std::unique_ptr<bool, void (*)(bool*)> drained(&draining_, [](bool* draining) { *draining = false; });

    InspectorQueue::Item item;
    while (true) {
        // A running pause loop pumps the queue itself, and schedules a drain
        // once it has exited for anything that arrives after its last pump.
        if (runningPauseLoop_) {
            break;
        }
        v8::Locker locker(isolate_);
        sessions_->DestroyClosed();
        if (!messages_.Take(item)) {
            break;
        }
        this->HandleQueued(item);
    }
}

bool JsV8InspectorClient::SettleJsDomainEnable(const std::string& domain, uint64_t connectionId,
                                               uint64_t generation, bool succeeded) {
    auto domainIt = jsDomainEnablers_.find(domain);
    if (domainIt == jsDomainEnablers_.end()) {
        return false;
    }
    auto it = domainIt->second.find(connectionId);
    if (it == domainIt->second.end() || it->second.generation != generation) {
        return false;
    }
    it->second.unanswered--;
    it->second.succeeded = it->second.succeeded || succeeded;
    if (it->second.unanswered == 0 && !it->second.succeeded) {
        domainIt->second.erase(it);
        return true;
    }
    // Looking the handler up (a getter) or running it, or a nested enable
    // during a pause in it, may have loaded ns:inspector, whose router then
    // missed this enable. Telling it again is harmless.
    if (succeeded && !jsDomainRouter_.IsEmpty() && sessions_->Has(connectionId)) {
        this->NotifyJsDomainEnabled(isolate_->GetCurrentContext(), connectionId, domain);
    }
    return true;
}

void JsV8InspectorClient::HandleQueued(const InspectorQueue::Item& item) {
    switch (item.kind) {
        case InspectorQueue::Item::Kind::kConnect:
            sessions_->Connect(inspector_.get(), item.connectionId);
            break;
        case InspectorQueue::Item::Kind::kDisconnect:
            for (auto& entry : jsDomainEnablers_) {
                entry.second.erase(item.connectionId);
            }
            for (auto& entry : rememberedEnables_) {
                entry.second.erase(item.connectionId);
            }
            for (auto& entry : jsDomainLastCommands_) {
                entry.second.erase(item.connectionId);
            }
            for (auto it = pendingJsReplies_.begin(); it != pendingJsReplies_.end();) {
                it = it->second.connectionId == item.connectionId ? pendingJsReplies_.erase(it)
                                                                   : std::next(it);
            }
            sessions_->Disconnect(item.connectionId);
            // After the session: a hook that pauses must not hold the app for
            // a frontend that is gone.
            this->NotifyJsDomainsClosed(item.connectionId);
            this->StopHolding(item.connectionId, false);
            break;
        case InspectorQueue::Item::Kind::kMessage:
            this->DispatchFrontendMessage(item.connectionId, item.message);
            break;
    }
}

void JsV8InspectorClient::runMessageLoopOnPause(int context_group_id) {
    if (runningPauseLoop_) {
        return;
    }
    runningPauseLoop_ = true;
    pauseTerminated_ = false;
    sessions_->PauseStarted();

    bool shouldWait = false;
    while (!pauseTerminated_) {
        InspectorQueue::Item item;
        if (messages_.Take(item)) {
            // A disconnect here may end the pause: once no frontend has the
            // debugger enabled, V8 calls quitMessageLoopOnPause.
            this->HandleQueued(item);
            shouldWait = false;
        } else {
            shouldWait = true;
        }

        // JS frames are on the stack, so only nestable v8 foreground tasks may
        // run; everything else fires from its own wakeup after resume. Lookup,
        // never create: a create here could mint a registry entry for an
        // isolate whose runtime is already gone.
        auto eventLoop = tns::NativeScriptPlatform::Instance()->LookupEventLoop(isolate_);
        if (eventLoop != nullptr) {
            // A task's microtask checkpoint would run promise callbacks
            // while paused.
            v8::Isolate::SuppressMicrotaskExecutionScope noMicrotasks(isolate_);
            eventLoop->RunNestableV8Tasks();
        }
        if (shouldWait && !pauseTerminated_) {
            messages_.Wait();
        }
    }

    sessions_->PauseEnded();
    runningPauseLoop_ = false;
    this->ScheduleMessageDrain();
}

void JsV8InspectorClient::quitMessageLoopOnPause() {
    pauseTerminated_ = true;
}

// V8 stamps console messages and exceptions with it; its default is 0.
double JsV8InspectorClient::currentTimeMS() {
    return std::chrono::duration<double, std::milli>(
            std::chrono::system_clock::now().time_since_epoch()).count();
}

v8::Local<v8::Context> JsV8InspectorClient::ensureDefaultContextInGroup(int contextGroupId) {
    return context_.Get(isolate_);
}

void JsV8InspectorClient::installAdditionalCommandLineAPI(Local<Context> context,
                                                          Local<Object> commandLineAPI) {
    InstallConsoleRequire(context, commandLineAPI);
}

void JsV8InspectorClient::InstallConsoleRequire(Local<Context> context, Local<Object> commandLineAPI) {
    Isolate* isolate = Isolate::GetCurrent();
    // Not LoaderConfigFor: it aborts when the loader isn't installed yet, and the console can be
    // attached before that.
    const std::shared_ptr<const nativescript::common::LoaderConfig> config =
            nativescript::common::loader::CaptureLoaderConfig(isolate);
    if (config == nullptr || nativescript::common::loader::IsClosing(isolate)) {
        return;
    }
    Context::Scope contextScope(context);
    TryCatch tc(isolate);
    // V8 calls this from its own frames: nothing may unwind out of it.
    try {
        Local<v8::Function> require = nativescript::common::loader::RequireFunctionFor(
                context, config->appRoot,
                nativescript::common::loader::ModuleEvaluationOptions::Require(
                        nativescript::common::loader::ModuleEvaluationPolicy::kSyncStrict));
        commandLineAPI->CreateDataProperty(context, ArgConverter::ConvertToV8String(isolate, "require"),
                                           require).FromMaybe(false);
    } catch (NativeScriptException&) {
    } catch (nativescript::common::JsError&) {
    } catch (nativescript::common::Terminated&) {
    }
}

void JsV8InspectorClient::DispatchFrontendMessage(uint64_t connectionId, const std::string& message) {
    // The frontend disconnected (or is disconnecting) after sending this.
    if (!sessions_->Has(connectionId)) {
        return;
    }

    auto json_message = json::parse(message, nullptr, false);
    if (json_message.is_discarded() || !json_message.is_object() ||
            !json_message.contains("method") || !json_message["method"].is_string()) {
        return;
    }
    std::string method = json_message["method"];

    // Note: the Tracing and Target domains, Network.loadNetworkResource and
    // IO.read/IO.close are handled in onFrontendMessageReceived, so they never
    // wait on this queue or for the isolate.

    Isolate* isolate = isolate_;
    Isolate::Scope isolate_scope(isolate);
    v8::HandleScope handleScope(isolate);
    auto context = Runtime::GetRuntime(isolate)->GetContext();
    Context::Scope context_scope(context);

    // parse incoming message as JSON
    Local<Value> arg;
    if (!v8::JSON::Parse(context, tns::ArgConverter::ConvertToV8String(isolate, message)).ToLocal(&arg)) {
        // ignore failures to parse.
        return;
    }

    // ns:inspector sees every command V8 does not implement first, and
    // answers or passes it on; __registerDomainDispatcher handlers come after
    // it.
    if (!jsDomainRouter_.IsEmpty() && arg->IsObject() &&
            !V8InspectorSession::canDispatchMethod(stringToStringView(method))) {
        size_t dot = method.find('.');
        std::string domain = method.substr(0, dot);
        std::string command = dot == std::string::npos ? std::string() : method.substr(dot + 1);
        // The legacy dispatcher no longer hears from this frontend, whoever
        // answers. Before the router runs: a listener may pause, and an enable
        // the frontend sends meanwhile must stand.
        if (command == "disable") {
            jsDomainEnablers_[domain].erase(connectionId);
        }
        if (this->DispatchToJsDomain(connectionId, context, arg.As<Object>(), domain, command, message)) {
            return;
        }
        // A handler may have paused, and the frontend left meanwhile.
        if (!sessions_->Has(connectionId)) {
            return;
        }
    }

    this->DispatchPastJsDomains(connectionId, message, json_message, arg, context, true);
}

void JsV8InspectorClient::PassOnFromJsDomain(uint64_t connectionId, const std::string& message) {
    if (!sessions_->Has(connectionId)) {
        return;
    }
    auto json_message = json::parse(message, nullptr, false);
    if (json_message.is_discarded() || !json_message.is_object() ||
            !json_message.contains("method") || !json_message["method"].is_string()) {
        return;
    }
    Isolate* isolate = isolate_;
    HandleScope handle_scope(isolate);
    Local<Context> context = Runtime::GetRuntime(isolate)->GetContext();
    Context::Scope context_scope(context);
    Local<Value> arg;
    if (!v8::JSON::Parse(context, tns::ArgConverter::ConvertToV8String(isolate, message)).ToLocal(&arg)) {
        return;
    }
    // Called from JS: running microtasks here would run them in the middle of
    // its caller.
    this->DispatchPastJsDomains(connectionId, message, json_message, arg, context, false);
}

void JsV8InspectorClient::DispatchPastJsDomains(uint64_t connectionId, const std::string& message,
                                                const json& jsonMessage, Local<Value> arg,
                                                Local<Context> context, bool checkpoint) {
    Isolate* isolate = isolate_;
    std::string method = jsonMessage["method"];
    json requestId = jsonMessage.contains("id") ? jsonMessage["id"] : json();
    size_t dot = method.find('.');
    std::string domain = method.substr(0, dot);
    std::string command = dot == std::string::npos ? std::string() : method.substr(dot + 1);

    // An enable a disable sent meanwhile overtook, which must leave no trace.
    bool overtaken = false;

    // Pass incoming message to a registered domain handler if any
    if (arg->IsObject()) {
        // Counted before the handler is looked up: the lookup may run a getter
        // that loads ns:inspector and pauses, and a disable the frontend sends
        // meanwhile must win over this enable.
        bool jsDomain = !V8InspectorSession::canDispatchMethod(stringToStringView(method));
        bool counting = command == "enable" && jsDomain;
        // A disable forgets the frontend's enables before any handler code
        // runs: that code may load ns:inspector, which takes over whatever
        // enables it finds.
        bool forgotten = false;
        uint64_t commandMark = 0;
        if (jsDomain && (counting || command == "disable")) {
            commandMark = ++lastEnablerGeneration_;
            jsDomainLastCommands_[domain][connectionId] = commandMark;
        }
        if (command == "disable" && jsDomain) {
            forgotten = rememberedEnables_[domain].erase(connectionId) != 0;
            jsDomainEnablers_[domain].erase(connectionId);
        }
        uint64_t generation = 0;
        if (counting) {
            auto& enablers = jsDomainEnablers_[domain];
            auto it = enablers.find(connectionId);
            if (it == enablers.end()) {
                it = enablers.emplace(connectionId, JsDomainEnabler{++lastEnablerGeneration_}).first;
            }
            it->second.unanswered++;
            generation = it->second.generation;
        }

        Local<Object> domainDebugger;
        Local<Object> argObject = arg.As<Object>();
        Local<v8::Function> domainMethodFunc = GetDebuggerFunctionFromObject(context, argObject, domainDebugger);

        bool hasHandler = !domainMethodFunc.IsEmpty() && domainMethodFunc->IsFunction();
        bool enabling = counting && hasHandler;
        if (counting && !hasHandler) {
            overtaken = !this->SettleJsDomainEnable(domain, connectionId, generation, false);
        }

        if (hasHandler && command == "disable") {
            if (!jsDomainEnablers_[domain].empty()) {
                json response = {{"id", requestId}, {"result", json::object()}};
                this->SendRawToConnection(connectionId, JsonDump(response));
                return;
            }
        }

        int64_t handlerId = 0;
        if (hasHandler) {
            handlerId = ++lastJsRequestId_;
            pendingJsReplies_[handlerId] = {connectionId, requestId,
                                            enabling ? domain : std::string(), generation};
            argObject->Set(context, tns::ArgConverter::ConvertToV8String(isolate, "id"),
                           v8::Number::New(isolate, static_cast<double>(handlerId)))
                    .Check();
        }

        Local<Value> result;
        std::optional<std::string> thrownMessage;
        bool success = this->CallDomainHandlerFunction(context, domainMethodFunc, argObject,
                                                       domainDebugger, result, thrownMessage);

        if (success) {
            auto returnString = GetReturnMessageFromDomainHandlerResult(result, requestId);
            std::optional<std::string> networkReply;
            if (returnString.empty()) {
                networkReply = MainSessionNetworkCacheReply(message);
            }
            // Otherwise the handler answers later, and that answer settles it.
            // A handler that already answered through __inspectorSendEvent was
            // settled and replied to there.
            if ((!returnString.empty() || networkReply) && pendingJsReplies_.erase(handlerId) != 0) {
                if (enabling) {
                    this->SettleJsDomainEnable(domain, connectionId, generation, true);
                }
                if (networkReply) {
                    this->SendRawToConnection(connectionId, *networkReply);
                } else {
                    this->SendToConnection(connectionId, returnString);
                }
            }
            return;
        }
        bool pending = pendingJsReplies_.erase(handlerId) != 0;
        if (enabling && pending) {
            this->SettleJsDomainEnable(domain, connectionId, generation, false);
        }
        // A legacy disable that failed leaves the enable it forgot, unless the
        // frontend sent another enable or disable while the handler ran. The
        // handler may have loaded ns:inspector, whose router then never saw it.
        if (forgotten && hasHandler) {
            auto commands = jsDomainLastCommands_.find(domain);
            if (commands != jsDomainLastCommands_.end()) {
                auto last = commands->second.find(connectionId);
                if (last != commands->second.end() && last->second == commandMark) {
                    if (jsDomainRouter_.IsEmpty()) {
                        rememberedEnables_[domain].insert(connectionId);
                    } else if (sessions_->Has(connectionId)) {
                        this->NotifyJsDomainEnabled(context, connectionId, domain);
                    }
                }
            }
        }

        // The handler owns the command, so V8, which does not know the domain,
        // must not answer it instead.
        if (thrownMessage) {
            if (pending) {
                json error = {{"id", requestId},
                              {"error", {{"code", -32000}, {"message", *thrownMessage}}}};
                this->SendRawToConnection(connectionId, JsonDump(error));
            }
            return;
        }
    }

    // An enable no legacy handler took: kept for ns:inspector until it loads,
    // and from then recorded by its router, which passed it on unanswered.
    // A disable forgot it before any handler code ran.
    if (command == "enable" && !overtaken &&
            !V8InspectorSession::canDispatchMethod(stringToStringView(method))) {
        if (!jsDomainRouter_.IsEmpty()) {
            if (sessions_->Has(connectionId)) {
                this->NotifyJsDomainEnabled(context, connectionId, domain);
            }
        } else {
            rememberedEnables_[domain].insert(connectionId);
        }
    }

    // V8 has no Network domain. The runtime applied these in
    // onFrontendMessageReceived.
    if (auto reply = MainSessionNetworkCacheReply(message)) {
        this->SendRawToConnection(connectionId, *reply);
        return;
    }

    // if no handler handled the message successfully, fall-through to the default V8 implementation
    sessions_->Dispatch(connectionId, method, message);

    // Follows the frontend's setup commands, Debugger.enable among them.
    if (method == "Runtime.runIfWaitingForDebugger") {
        this->StopHolding(connectionId, true);
    }

    // Runs what the command queued. Not while paused, as in Chrome: it would
    // also run the app's own promise callbacks in the middle of paused JS.
    if (checkpoint && !runningPauseLoop_) {
        isolate->PerformMicrotaskCheckpoint();
    }
}

JsV8InspectorClient* JsV8InspectorClient::ForIsolate(Isolate* isolate) {
    JsV8InspectorClient* client = GetInstanceIfCreated();
    return client != nullptr && client->isolate_ == isolate && client->sessions_ != nullptr ? client : nullptr;
}

std::vector<std::pair<std::string, uint64_t>> JsV8InspectorClient::SetJsDomainRouter(Local<Object> router) {
    jsDomainRouter_.Reset(isolate_, router);
    std::set<std::pair<std::string, uint64_t>> enabled;
    for (const auto& entry : rememberedEnables_) {
        for (uint64_t connectionId : entry.second) {
            enabled.emplace(entry.first, connectionId);
        }
    }
    rememberedEnables_.clear();
    // A legacy enable is never remembered; one still unanswered tells the
    // router once it succeeds.
    for (const auto& entry : jsDomainEnablers_) {
        for (const auto& enabler : entry.second) {
            if (enabler.second.succeeded) {
                enabled.emplace(entry.first, enabler.first);
            }
        }
    }
    std::vector<std::pair<std::string, uint64_t>> result;
    for (const auto& entry : enabled) {
        if (sessions_->Has(entry.second)) {
            result.push_back(entry);
        }
    }
    return result;
}

std::vector<uint64_t> JsV8InspectorClient::Connections() {
    std::vector<uint64_t> connections;
    {
        std::lock_guard<std::mutex> lock(frontendsMutex_);
        for (const auto& entry : frontends_) {
            connections.push_back(entry.first);
        }
    }
    connections.erase(std::remove_if(connections.begin(), connections.end(),
                                     [this](uint64_t connectionId) { return !sessions_->Has(connectionId); }),
                      connections.end());
    return connections;
}

V8InspectorSession* JsV8InspectorClient::SessionFor(uint64_t connectionId) {
    return sessions_->Find(connectionId);
}

uint64_t JsV8InspectorClient::AddSubtype(Local<Object> prototype, const std::string& subtype,
                                         Local<Value> describe) {
    Subtype entry;
    entry.id = ++lastSubtypeId_;
    entry.prototype.Reset(isolate_, prototype);
    entry.name = subtype;
    if (describe->IsFunction()) {
        entry.describe.Reset(isolate_, describe.As<v8::Function>());
    }
    subtypes_.push_back(std::move(entry));
    return lastSubtypeId_;
}

void JsV8InspectorClient::RemoveSubtype(uint64_t id) {
    auto it = std::find_if(subtypes_.begin(), subtypes_.end(),
                           [id](const Subtype& entry) { return entry.id == id; });
    if (it != subtypes_.end()) {
        subtypes_.erase(it);
    }
}

namespace {

// The own data property `name` of `object`, read without running JS: no Proxy
// trap and no getter (a native accessor such as a function's `prototype`
// reads as data).
bool OwnDataProperty(Local<Context> context, Local<Object> object, Local<v8::String> name,
                     Local<Value>* value) {
    if (object->IsProxy() || !object->HasRealNamedProperty(context, name).FromMaybe(false)) {
        return false;
    }
    Local<Value> descriptor;
    Local<Value> result;
    Local<v8::String> valueKey = ArgConverter::ConvertToV8String(Isolate::GetCurrent(), "value");
    // The descriptor V8 builds holds `value` as an own data property exactly
    // when the property is a data property.
    if (!object->GetOwnPropertyDescriptor(context, name).ToLocal(&descriptor) ||
            !descriptor->IsObject() ||
            !descriptor.As<Object>()->HasRealNamedProperty(context, valueKey).FromMaybe(false) ||
            !descriptor.As<Object>()->Get(context, valueKey).ToLocal(&result)) {
        return false;
    }
    *value = result;
    return true;
}

// Whether `object` is the `prototype` of its own `constructor`. Runs no JS.
bool IsConstructorPrototype(Isolate* isolate, Local<Context> context, Local<Object> object) {
    TryCatch tc(isolate);
    Local<Value> constructor;
    Local<Value> prototype;
    return OwnDataProperty(context, object, ArgConverter::ConvertToV8String(isolate, "constructor"), &constructor) &&
           constructor->IsFunction() &&
           OwnDataProperty(context, constructor.As<Object>(), ArgConverter::ConvertToV8String(isolate, "prototype"),
                           &prototype) &&
           prototype == object;
}

// What escaped a call into the JS domain router, whose own try/catch reports
// everything else: a stack overflow, for one.
void LogRouterException(Isolate* isolate, TryCatch& tc) {
    if (!tc.HasCaught() || tc.HasTerminated()) {
        return;
    }
    Local<v8::Message> message = tc.Message();
    std::string text = message.IsEmpty() ? std::string() : ArgConverter::ToString(isolate, message->Get());
    DEBUG_WRITE_FORCE("ns:inspector: %s", text.c_str());
}

}  // namespace

const JsV8InspectorClient::Subtype* JsV8InspectorClient::MatchSubtype(Local<Value> value,
                                                                      Local<Object>* instance) {
    if (subtypes_.empty() || !value->IsObject()) {
        return nullptr;
    }
    // GetTarget and GetPrototype read the objects' internal slots, so no trap
    // runs; GetPrototype of a Proxy in the chain is null.
    Local<Value> current = value;
    while (current->IsProxy()) {
        current = current.As<Proxy>()->GetTarget();
        if (!current->IsObject()) {
            return nullptr;
        }
    }
    Local<Object> object = current.As<Object>();
    const Subtype* match = nullptr;
    for (Local<Value> level = object->GetPrototype(); match == nullptr && level->IsObject();
            level = level.As<Object>()->GetPrototype()) {
        for (auto it = subtypes_.rbegin(); it != subtypes_.rend(); ++it) {
            if (it->prototype == level) {
                match = &*it;
                break;
            }
        }
    }
    // As in Chrome, a class's prototype is not one of its instances, though a
    // registered prototype is on its chain.
    Local<Context> context = isolate_->GetCurrentContext();
    if (match == nullptr || context.IsEmpty() || IsConstructorPrototype(isolate_, context, object)) {
        return nullptr;
    }
    *instance = object;
    return match;
}

std::unique_ptr<StringBuffer> JsV8InspectorClient::valueSubtype(Local<Value> value) {
    HandleScope scope(isolate_);
    Local<Object> instance;
    const Subtype* subtype = MatchSubtype(value, &instance);
    if (subtype == nullptr) {
        return nullptr;
    }
    return StringBuffer::create(stringToStringView(subtype->name));
}

std::unique_ptr<StringBuffer> JsV8InspectorClient::descriptionForValueSubtype(Local<Context> context,
                                                                              Local<Value> value) {
    HandleScope scope(isolate_);
    Local<Object> instance;
    const Subtype* subtype = MatchSubtype(value, &instance);
    if (subtype == nullptr) {
        return nullptr;
    }
    Isolate* isolate = isolate_;
    Local<Value> description;
    if (!subtype->describe.IsEmpty() && !describing_ && !isolate->IsExecutionTerminating()) {
        Local<v8::Function> describe = subtype->describe.Get(isolate);
        // As in Chrome, where labels are native, building a remote object
        // never pauses: no breakpoint, `debugger` statement or exception pause
        // inside describe. Exception pauses are switched off the way V8's own
        // silent evaluation does it; DisableBreakScope does not cover them.
        V8Debugger* debugger = reinterpret_cast<V8InspectorImpl*>(inspector_.get())->debugger();
        std::optional<v8::debug::ExceptionBreakState> pauseOnExceptions;
        if (debugger->enabled() &&
                debugger->getPauseOnExceptionsState() != v8::debug::NoBreakOnException) {
            pauseOnExceptions = debugger->getPauseOnExceptionsState();
            debugger->setPauseOnExceptionsState(v8::debug::NoBreakOnException);
        }
        describing_ = true;
        {
            v8::debug::DisableBreakScope noBreaks(isolate);
            TryCatch tc(isolate);
            MicrotasksScope microtasks(context, MicrotasksScope::kDoNotRunMicrotasks);
            Local<Value> args[] = {instance};
            if (!describe->Call(context, Undefined(isolate), 1, args).ToLocal(&description)) {
                description = Local<Value>();
            }
        }
        describing_ = false;
        // setPauseOnExceptionsState requires an enabled debugger.
        if (pauseOnExceptions.has_value() && debugger->enabled()) {
            debugger->setPauseOnExceptionsState(*pauseOnExceptions);
        }
    }
    // The frontend reads a node's description as `name#id.class` and shows
    // only the start of a long one.
    constexpr int kMaxDescription = 1000;
    Local<v8::String> text;
    if (!description.IsEmpty() && description->IsString() && description.As<v8::String>()->Length() > 0) {
        text = description.As<v8::String>();
    } else {
        text = instance->GetConstructorName();
    }
    int length = std::min(text->Length(), kMaxDescription);
    std::vector<uint16_t> buffer(static_cast<size_t>(length));
    text->WriteV2(isolate, 0, static_cast<uint32_t>(length), buffer.data());
    if (length < text->Length() && length > 0 && buffer.back() >= 0xD800 && buffer.back() <= 0xDBFF) {
        buffer.pop_back();
    }
    return StringBuffer::create(StringView(buffer.data(), buffer.size()));
}

bool JsV8InspectorClient::DispatchToJsDomain(uint64_t connectionId, Local<Context> context,
                                             Local<Object> message, const std::string& domain,
                                             const std::string& command, const std::string& raw) {
    if (jsDomainRouter_.IsEmpty()) {
        return false;
    }
    Isolate* isolate = isolate_;
    Local<Object> router = jsDomainRouter_.Get(isolate);
    Local<Value> dispatch;
    Local<Value> id;
    Local<Value> params;
    if (!router->Get(context, ArgConverter::ConvertToV8String(isolate, "dispatch")).ToLocal(&dispatch) ||
            !dispatch->IsFunction() ||
            !message->Get(context, ArgConverter::ConvertToV8String(isolate, "id")).ToLocal(&id) ||
            !message->Get(context, ArgConverter::ConvertToV8String(isolate, "params")).ToLocal(&params)) {
        return false;
    }

    Local<Value> args[] = {Number::New(isolate, static_cast<double>(connectionId)), id,
                           ArgConverter::ConvertToV8String(isolate, domain),
                           ArgConverter::ConvertToV8String(isolate, command), params,
                           ArgConverter::ConvertToV8String(isolate, raw)};
    TryCatch tc(isolate);
    Local<Value> handled;
    bool called = dispatch.As<v8::Function>()->Call(context, router, 6, args).ToLocal(&handled);
    LogRouterException(isolate, tc);
    bool answered = !called || handled->BooleanValue(isolate);
    // An async handler answers from a microtask. Not while paused: that would
    // also run the app's own promise callbacks in the middle of paused JS. A
    // command passed on gets its checkpoint after the rest of the dispatch.
    if (answered && !runningPauseLoop_) {
        isolate->PerformMicrotaskCheckpoint();
    }
    return answered;
}

void JsV8InspectorClient::NotifyJsDomainEnabled(Local<Context> context, uint64_t connectionId,
                                                const std::string& domain) {
    Isolate* isolate = isolate_;
    Local<Object> router = jsDomainRouter_.Get(isolate);
    Local<Value> enabled;
    if (!router->Get(context, ArgConverter::ConvertToV8String(isolate, "enabled")).ToLocal(&enabled) ||
            !enabled->IsFunction()) {
        return;
    }
    Local<Value> args[] = {Number::New(isolate, static_cast<double>(connectionId)),
                           ArgConverter::ConvertToV8String(isolate, domain)};
    TryCatch tc(isolate);
    std::ignore = enabled.As<v8::Function>()->Call(context, router, 2, args);
    LogRouterException(isolate, tc);
}

void JsV8InspectorClient::NotifyJsDomainsClosed(uint64_t connectionId) {
    if (jsDomainRouter_.IsEmpty()) {
        return;
    }
    Isolate* isolate = isolate_;
    Isolate::Scope isolate_scope(isolate);
    HandleScope handle_scope(isolate);
    Local<Context> context = Runtime::GetRuntime(isolate)->GetContext();
    Context::Scope context_scope(context);
    Local<Object> router = jsDomainRouter_.Get(isolate);
    Local<Value> closed;
    if (!router->Get(context, ArgConverter::ConvertToV8String(isolate, "closed")).ToLocal(&closed) ||
            !closed->IsFunction()) {
        return;
    }
    Local<Value> args[] = {Number::New(isolate, static_cast<double>(connectionId))};
    TryCatch tc(isolate);
    std::ignore = closed.As<v8::Function>()->Call(context, router, 1, args);
    LogRouterException(isolate, tc);
    if (!runningPauseLoop_) {
        isolate->PerformMicrotaskCheckpoint();
    }
}

std::optional<std::string> JsV8InspectorClient::ClearModuleHttpCacheFromInspector() {
    const CacheOpResult cleared = ClearModuleHttpCache();
    if (cleared.ok) {
        return std::nullopt;
    }
    std::string failure = "Could not clear the HTTP module cache";
    if (!cleared.error.empty()) {
        failure += ": " + cleared.error;
    }
    DEBUG_WRITE_FORCE("Network.clearBrowserCache: %s", failure.c_str());
    return failure;
}

bool JsV8InspectorClient::HasWorkerSession(uint64_t connectionId, const std::string& sessionId) {
    std::lock_guard<std::mutex> lock(workerTargetsMutex_);
    return targetStates_.count(connectionId) != 0 && workerTargets_.count(sessionId) != 0;
}

void JsV8InspectorClient::RouteToWorker(uint64_t connectionId, const std::string& sessionId,
                                        const std::string& method, long long msgId,
                                        const std::string& message) {
    std::string errorPayload;
    {
        std::lock_guard<std::mutex> lock(workerTargetsMutex_);
        // The worker was already told this frontend disconnected; a message
        // now would recreate its session.
        if (targetStates_.count(connectionId) == 0) {
            return;
        }

        auto it = workerTargets_.find(sessionId);
        if (it == workerTargets_.end()) {
            // The worker died (Target.detachedFromTarget was sent) or never
            // existed: answer commands so the frontend does not wait forever.
            if (msgId >= 0) {
                errorPayload = JsonDump(SessionNotFoundReply(msgId, sessionId));
            }
        } else {
            // The worker isolate is guaranteed alive while we hold the
            // registry lock (teardown unregisters before disposing it), and
            // the push never blocks.
            it->second.client->PushMessage(connectionId, method, message);
        }
    }

    if (!errorPayload.empty()) {
        this->SendRawToConnection(connectionId, errorPayload);
    }
}

void JsV8InspectorClient::RegisterWorkerTarget(int workerId, WorkerInspectorClient* client) {
    std::lock_guard<std::mutex> lock(workerTargetsMutex_);
    workerTargets_.emplace(client->SessionId(), WorkerTarget{workerId, client});

    std::string attached;
    for (auto& entry : targetStates_) {
        if (entry.second.autoAttach) {
            if (attached.empty()) {
                attached = BuildWorkerAttachedEvent(client);
            }
            entry.second.announced.insert(client->SessionId());
            this->SendRawToConnection(entry.first, attached);
        }
    }
}

void JsV8InspectorClient::UnregisterWorkerTarget(int workerId) {
    std::lock_guard<std::mutex> lock(workerTargetsMutex_);
    for (auto it = workerTargets_.begin(); it != workerTargets_.end(); ++it) {
        if (it->second.workerId != workerId) {
            continue;
        }

        const std::string& sessionId = it->second.client->SessionId();
        json detached = {{"method", "Target.detachedFromTarget"},
                         {"params", {{"sessionId", sessionId}, {"targetId", it->second.client->TargetId()}}}};
        std::string detachedMessage = JsonDump(detached);
        for (auto& entry : targetStates_) {
            if (entry.second.announced.erase(sessionId) != 0) {
                this->SendRawToConnection(entry.first, detachedMessage);
            }
        }

        workerTargets_.erase(it);
        return;
    }
}

void JsV8InspectorClient::DispatchInterruptingInWorker(int workerId) {
    WorkerInspectorClient* client = nullptr;
    {
        std::lock_guard<std::mutex> lock(workerTargetsMutex_);
        for (auto& entry : workerTargets_) {
            if (entry.second.workerId == workerId) {
                client = entry.second.client;
                break;
            }
        }
    }

    // Stays alive for the call: its destructor needs the Locker this thread
    // holds.
    if (client != nullptr) {
        client->DispatchInterrupting();
    }
}

std::string JsV8InspectorClient::HandleLoadNetworkResource(uint64_t connectionId, long long msgId,
                                                           const std::string& url,
                                                           const std::string& sessionId) {
    std::string path;
    if (url.rfind(kSourceMapScheme, 0) == 0) {
        path = url.substr(strlen(kSourceMapScheme));
    } else if (IsLocalScriptUrl(url)) {
        path = ScriptUrlPath(url, *loaderConfig_);
    } else {
        // Reply with a protocol error (not success:false) so DevTools falls
        // back to loading the resource from the frontend host, which is the
        // pre-existing behavior for http(s) urls.
        json error = {
            {"id", msgId},
            {"error", {{"code", -32000}, {"message", "Unsupported URL scheme"}}}
        };
        return FinishResponse(error, sessionId);
    }

    std::string content;
    bool loaded = false;

    if (!path.empty()) {
        std::vector<std::string> candidates;
        auto addCandidate = [&candidates](const std::string& candidate) {
            if (!candidate.empty() &&
                    std::find(candidates.begin(), candidates.end(), candidate) == candidates.end()) {
                candidates.push_back(candidate);
            }
        };
        auto addVariants = [&addCandidate](const std::string& p) {
            addCandidate(p);
            if (p[0] != '/') {
                addCandidate(Constants::APP_ROOT_FOLDER_PATH + p);
            }
            // /data/data/<pkg> and /data/user/0/<pkg> alias the same files;
            // urls may use either spelling depending on who built them.
            constexpr const char* kDataData = "/data/data/";
            constexpr const char* kDataUser0 = "/data/user/0/";
            if (p.rfind(kDataData, 0) == 0) {
                addCandidate(kDataUser0 + p.substr(strlen(kDataData)));
            } else if (p.rfind(kDataUser0, 0) == 0) {
                addCandidate(kDataData + p.substr(strlen(kDataUser0)));
            }
        };

        addVariants(path);
        // fall back to percent-decoded variants for urls the frontend encoded
        std::string decoded = ada::unicode::percent_decode(path, path.find('%'));
        if (decoded != path) {
            addVariants(decoded);
        }

        for (const auto& candidate : candidates) {
            int length = 0;
            auto* data = static_cast<uint8_t*>(File::ReadBinary(candidate, length));
            if (data != nullptr) {
                content.assign(reinterpret_cast<const char*>(data), length);
                delete[] data;
                loaded = true;
                break;
            }
        }
    }

    json resource;
    if (loaded) {
        // The headers an HTTP server would send for the file. With
        // Content-Length, js-debug stops reading at the exact byte count and
        // sends IO.close itself; without it, it never closes the stream.
        json headers = {{"Content-Length", std::to_string(content.size())},
                        {"Content-Type", "application/json"}};
        bool binary = !IsStringUTF8(content);
        std::string handle;
        {
            std::lock_guard<std::mutex> lock(resourceStreamsMutex_);
            handle = "ns-network-resource-" + std::to_string(++lastStreamId_);
            resourceStreams_[handle] = {connectionId, std::move(content), binary, 0};
        }
        resource = {{"success", true},
                    {"httpStatusCode", 200},
                    {"headers", std::move(headers)},
                    {"stream", handle}};
    } else {
        resource = {{"success", false},
                    {"netError", -6},
                    {"netErrorName", "net::ERR_FILE_NOT_FOUND"},
                    {"httpStatusCode", 404}};
    }

    json response = {{"id", msgId}, {"result", {{"resource", resource}}}};
    return FinishResponse(response, sessionId);
}

std::string JsV8InspectorClient::HandleIORead(uint64_t connectionId, long long msgId,
                                              const std::string& handle,
                                              std::optional<long long> offset,
                                              std::optional<long long> size,
                                              const std::string& sessionId) {
    auto error = [&](const char* message) {
        json error = {
            {"id", msgId},
            {"error", {{"code", -32602}, {"message", message}}}
        };
        return FinishResponse(error, sessionId);
    };

    // Chromium defaults to 10 MB; smaller chunks keep socket frames and peak
    // memory down on device.
    constexpr long long kDefaultChunkSize = 1024 * 1024;
    long long maxSize = size.value_or(kDefaultChunkSize);
    if (maxSize <= 0) {
        return error("Invalid max read size");
    }

    std::lock_guard<std::mutex> lock(resourceStreamsMutex_);
    auto it = resourceStreams_.find(handle);
    if (it == resourceStreams_.end() || it->second.connectionId != connectionId) {
        return error("Invalid stream handle");
    }

    ResourceStream& stream = it->second;
    // A missing or negative offset continues from the previous read.
    size_t position = offset.value_or(-1) >= 0 ? static_cast<size_t>(*offset) : stream.lastReadPos;

    json result;
    if (position >= stream.data.size()) {
        // DevTools ignores any data sent alongside eof, so it only comes on the
        // read after the last bytes.
        result = {{"data", ""}, {"eof", true}, {"base64Encoded", stream.binary}};
    } else {
        const auto* bytes = reinterpret_cast<const uint8_t*>(stream.data.data()) + position;
        size_t count = std::min(static_cast<size_t>(maxSize), stream.data.size() - position);
        // Don't end a sufficiently large chunk inside a UTF-8 character:
        // js-debug decodes every chunk on its own and advances its offset by
        // the decoded length, so a split character is both garbled and skews
        // that offset.
        if (count > 6 && (bytes[count - 1] & 0x80) != 0) {
            size_t truncated = TruncateUTF8ToByteSize(bytes, count);
            // Nothing valid to cut at means binary data; leave it as is.
            if (truncated != 0) {
                count = truncated;
            }
        }
        stream.lastReadPos = position + count;

        // A read that starts inside a character, or one of 6 bytes or fewer,
        // can cut a character at an end. Chromium's JSON encoder would drop
        // those bytes; sending that one chunk as base64 keeps them.
        bool wholeCharacters =
                (bytes[0] & 0xC0) != 0x80 && TruncateUTF8ToByteSize(bytes, count) == count;
        const char* chunk = reinterpret_cast<const char*>(bytes);
        if (stream.binary || !wholeCharacters) {
            result = {{"data", Base64Encode(chunk, count)}, {"eof", false}, {"base64Encoded", true}};
        } else {
            result = {{"data", std::string(chunk, count)}, {"eof", false}, {"base64Encoded", false}};
        }
    }

    json response = {{"id", msgId}, {"result", result}};
    return FinishResponse(response, sessionId);
}

std::string JsV8InspectorClient::HandleIOClose(uint64_t connectionId, long long msgId,
                                               const std::string& handle,
                                               const std::string& sessionId) {
    bool closed;
    {
        std::lock_guard<std::mutex> lock(resourceStreamsMutex_);
        auto it = resourceStreams_.find(handle);
        closed = it != resourceStreams_.end() && it->second.connectionId == connectionId;
        if (closed) {
            resourceStreams_.erase(it);
        }
    }
    json response = closed
                    ? json{{"id", msgId}, {"result", json::object()}}
                    : json{{"id", msgId},
                           {"error", {{"code", -32602}, {"message", "Invalid stream handle"}}}};
    return FinishResponse(response, sessionId);
}

void JsV8InspectorClient::SendToConnection(uint64_t connectionId, const std::string& message) {
    this->SendRawToConnection(connectionId, MaybeRewriteSourceMapURL(message, *loaderConfig_));
}

void JsV8InspectorClient::SendRawToConnection(uint64_t connectionId, const std::string& message) {
    JEnv env;
    JniLocalRef socket;
    {
        std::lock_guard<std::mutex> lock(frontendsMutex_);
        auto it = frontends_.find(connectionId);
        if (it == frontends_.end()) {
            return;
        }
        // A local ref keeps the websocket reachable after its disconnect drops
        // the global ref.
        socket = JniLocalRef(env.NewLocalRef(it->second));
    }

    try {
        JniLocalRef str(env.NewStringUTF(message.c_str()));
        env.CallStaticVoidMethod(inspectorClass_, sendMethod_, (jobject) socket, (jstring) str);
    } catch (NativeScriptException& e) {
        // This must not unwind into V8 inspector internals or a pause loop.
        env.ExceptionClear();
    }
}

void JsV8InspectorClient::SendToAll(const std::string& message) {
    std::vector<uint64_t> connectionIds;
    {
        std::lock_guard<std::mutex> lock(frontendsMutex_);
        for (const auto& entry : frontends_) {
            connectionIds.push_back(entry.first);
        }
    }
    if (connectionIds.empty()) {
        return;
    }
    const std::string rewritten = MaybeRewriteSourceMapURL(message, *loaderConfig_);
    for (uint64_t connectionId : connectionIds) {
        this->SendRawToConnection(connectionId, rewritten);
    }
}

void JsV8InspectorClient::init() {
    if (inspector_ != nullptr) {
        return;
    }

    v8::Locker locker(isolate_);
    v8::Isolate::Scope isolate_scope(isolate_);
    v8::HandleScope handle_scope(isolate_);
    v8::Local<Context> context = Runtime::GetRuntime(isolate_)->GetContext();

    eventLoop_ = tns::NativeScriptPlatform::Instance()->GetEventLoop(isolate_);
    inspector_ = V8Inspector::create(isolate_, this);

    // Name the context: the DevTools console context selector labels entries
    // with the context's name; workers are labeled with their script url.
    static const std::string mainContextName = "main";
    inspector_->contextCreated(v8_inspector::V8ContextInfo(
            context, JsV8InspectorClient::contextGroupId, stringToStringView(mainContextName)));

    context_.Reset(isolate_, context);

    sessions_ = std::make_unique<InspectorSessions>(
            isolate_, JsV8InspectorClient::contextGroupId,
            [this](uint64_t connectionId, const std::string& message) {
                this->SendToConnection(connectionId, message);
            });

    // A failure to register the inspector's modules must not fail init().
    try {
        this->registerModules();
    } catch (NativeScriptException& e) {
    } catch (nativescript::common::JsError& e) {
    } catch (nativescript::common::Terminated&) {
    }
}

void JsV8InspectorClient::waitForDebugger(bool shouldBreak) {
    if (!shouldBreak) {
        return;
    }

    this->StartDebuggerWait();

    // The app's own thread, before its code runs: nothing else drains the
    // queue meanwhile, and the looper must not be polled from here.
    while (true) {
        {
            std::lock_guard<std::mutex> lock(debuggerWaitMutex_);
            this->ExpireDebuggerWaitLocked();
            if (!debuggerWait_.waiting) {
                break;
            }
        }
        this->DrainQueued();
        messages_.Wait(std::chrono::milliseconds(50));
    }
    // What arrived while the wait was on scheduled no drain.
    this->DrainQueued();

    bool pauseBeforeApp;
    {
        std::lock_guard<std::mutex> lock(debuggerWaitMutex_);
        pauseBeforeApp = debuggerWait_.pauseBeforeApp;
    }
    if (pauseBeforeApp) {
        this->PauseBeforeApp();
    }
}

void JsV8InspectorClient::StartDebuggerWait() {
    {
        std::lock_guard<std::mutex> lock(debuggerWaitMutex_);
        if (debuggerWait_.waiting) {
            return;
        }
        debuggerWait_.waiting = true;
        debuggerWait_.deadline = Clock::now() + kDebuggerWaitTimeout;
        for (uint64_t connectionId : debuggerWait_.connected) {
            this->HoldForDebuggerLocked(connectionId);
        }
    }
    DEBUG_WRITE_FORCE("NativeScript waiting for debugger.");
}

bool JsV8InspectorClient::IsWaitingForDebugger() {
    std::lock_guard<std::mutex> lock(debuggerWaitMutex_);
    return debuggerWait_.waiting;
}

void JsV8InspectorClient::HoldForDebuggerLocked(uint64_t connectionId) {
    // For frontends that never send Runtime.runIfWaitingForDebugger: long
    // enough to enable the debugger.
    debuggerWait_.holders[connectionId] = Clock::now() + kDebuggerHoldFallback;
}

void JsV8InspectorClient::ExpireDebuggerWaitLocked() {
    DebuggerWait& wait = debuggerWait_;
    if (!wait.waiting) {
        return;
    }
    const auto now = Clock::now();

    std::vector<uint64_t> fellBack;
    for (const auto& holder : wait.holders) {
        // One that left is not ready; its queued disconnect stops the hold.
        if (holder.second <= now && wait.connected.count(holder.first) != 0) {
            fellBack.push_back(holder.first);
        }
    }
    for (uint64_t connectionId : fellBack) {
        this->StopHoldingLocked(connectionId, true);
    }

    if (!wait.deadlinePassed && now >= wait.deadline) {
        wait.deadlinePassed = true;
        if (wait.waiting && wait.holders.empty()) {
            wait.waiting = false;
            DEBUG_WRITE_FORCE("NativeScript waiting for debugger timeout elapsed. Continuing execution.");
        }
    }
}

void JsV8InspectorClient::StopHolding(uint64_t connectionId, bool ready) {
    std::lock_guard<std::mutex> lock(debuggerWaitMutex_);
    this->StopHoldingLocked(connectionId, ready);
}

void JsV8InspectorClient::StopHoldingLocked(uint64_t connectionId, bool ready) {
    DebuggerWait& wait = debuggerWait_;
    if (!wait.waiting || wait.holders.erase(connectionId) == 0) {
        return;
    }
    wait.anyReady |= ready;
    if (!wait.holders.empty()) {
        return;
    }
    if (wait.anyReady) {
        wait.waiting = false;
        wait.pauseBeforeApp = true;
    } else if (wait.deadlinePassed) {
        wait.waiting = false;
        DEBUG_WRITE_FORCE("NativeScript waiting for debugger timeout elapsed. Continuing execution.");
    }
}

void JsV8InspectorClient::PauseBeforeApp() {
    Isolate* isolate = isolate_;
    v8::Locker locker(isolate);
    Isolate::Scope isolate_scope(isolate);
    HandleScope handle_scope(isolate);
    Local<Context> context = Runtime::GetRuntime(isolate)->GetContext();
    Context::Scope context_scope(context);

    // A scheduled pause would not stop at the evaluation of the main module.
    // A script of our own also stops before any app code has run, while its
    // breakpoints can still be set.
    ScriptOrigin origin(ArgConverter::ConvertToV8String(isolate, "nativescript-debug-brk.js"));
    Local<Script> script;
    TryCatch tc(isolate);
    if (Script::Compile(context, ArgConverter::ConvertToV8String(isolate, "debugger;"), &origin).ToLocal(&script)) {
        std::ignore = script->Run(context);
    }
}

JsV8InspectorClient* JsV8InspectorClient::GetInstance() {
    JsV8InspectorClient* client = instance.load(std::memory_order_acquire);
    if (client != nullptr) {
        return client;
    }

    Runtime* mainRuntime = Runtime::GetMainRuntime();
    if (mainRuntime == nullptr) {
        throw NativeScriptException("Cannot create the inspector: the main runtime is not initialized");
    }
    client = new JsV8InspectorClient(mainRuntime->GetIsolate());
    instance.store(client, std::memory_order_release);
    return client;
}

JsV8InspectorClient* JsV8InspectorClient::GetInstanceIfCreated() {
    return instance.load(std::memory_order_acquire);
}

bool JsV8InspectorClient::IsConnected() {
    JsV8InspectorClient* client = GetInstanceIfCreated();
    if (client == nullptr) {
        return false;
    }
    std::lock_guard<std::mutex> lock(client->frontendsMutex_);
    return !client->frontends_.empty();
}

void JsV8InspectorClient::inspectorSendEventCallback(const FunctionCallbackInfo<Value>& args) {
    JsV8InspectorClient* client = GetInstanceIfCreated();
    if (client == nullptr || args.Length() < 1 || !args[0]->IsString()) {
        return;
    }

    std::string message = ArgConverter::ConvertToString(args[0].As<v8::String>());

    // A reply the handler sends later carries the id it was given, which says
    // which frontend asked. Events carry a method and no id.
    if (message.find("\"id\"") != std::string::npos) {
        auto parsed = json::parse(message, nullptr, false);
        if (!parsed.is_discarded() && parsed.is_object() && parsed.contains("id") &&
                !parsed.contains("method")) {
            auto it = parsed["id"].is_number_integer()
                      ? client->pendingJsReplies_.find(parsed["id"].get<int64_t>())
                      : client->pendingJsReplies_.end();
            // Nobody else's reply to see: the frontend left, or was answered.
            if (it == client->pendingJsReplies_.end()) {
                return;
            }
            parsed["id"] = it->second.id;
            PendingJsReply pending = std::move(it->second);
            client->pendingJsReplies_.erase(it);
            // Erased first: settling may call into the router's JS.
            if (!pending.enableDomain.empty()) {
                client->SettleJsDomainEnable(pending.enableDomain, pending.connectionId,
                                             pending.enableGeneration, !parsed.contains("error"));
            }
            client->SendToConnection(pending.connectionId, JsonDump(parsed));
            return;
        }
    }

    // The JS domains are shared by every frontend and emit events even before
    // any of them sent <Domain>.enable, so every frontend gets them.
    client->SendToAll(message);
}

void JsV8InspectorClient::consoleLogCallback(Isolate* isolate, ConsoleAPIType method, const std::vector<v8::Local<v8::Value>>& args) {
    // Worker isolates route to their own inspector (from the worker thread,
    // or the main thread under __runOnMainThread). Checked first so worker
    // logging never reaches the root client.
    WorkerWrapper* worker = WorkerWrapper::FromIsolate(isolate);
    if (worker != nullptr) {
        worker->ConsoleLog(isolate, method, args);
        return;
    }

    JsV8InspectorClient* client = GetInstanceIfCreated();
    if (client == nullptr || client->inspector_ == nullptr) {
        return;
    }

    // Note, here we access private V8 API
    auto* impl = reinterpret_cast<v8_inspector::V8InspectorImpl*>(client->inspector_.get());

    std::unique_ptr<V8StackTraceImpl> stack = impl->debugger()->captureStackTrace(false);

    v8::Local<v8::Context> context = client->context_.Get(client->isolate_);
    const int contextId = V8ContextInfo::executionContextId(context);

    std::unique_ptr<v8_inspector::V8ConsoleMessage> msg =
        v8_inspector::V8ConsoleMessage::createForConsoleAPI(
            context, contextId, contextGroupId, impl, client->currentTimeMS(),
            method, {args.data(), args.size()}, String16{}, std::move(stack));

    // Going through the message storage both reports to the sessions whose
    // frontend has enabled the Runtime agent AND keeps the message for replay
    // on Runtime.enable, so anything logged before a frontend attaches shows
    // up as console history.
    impl->ensureConsoleMessageStorage(contextGroupId)->addMessage(std::move(msg));

    // V8 clears a termination raised in the arguments' getters when it
    // converts the next argument or wraps them for a session. One a frontend
    // asked for is requested again; V8 cancels it when it answers the call.
    if (client->sessions_->TerminationRequested() && !isolate->IsExecutionTerminating()) {
        isolate->TerminateExecution();
    }
}

void JsV8InspectorClient::registerDomainDispatcherCallback(const FunctionCallbackInfo<Value>& args) {
    Isolate* isolate = args.GetIsolate();
    std::string domain = tns::ArgConverter::ToString(isolate, args[0].As<v8::String>());
    auto it = Domains.find(domain);
    if (it == Domains.end()) {
        Local<v8::Function> domainCtorFunc = args[1].As<v8::Function>();
        Local<Context> context = isolate->GetCurrentContext();
        Local<Value> ctorArgs[0];
        Local<Value> domainInstance;
        bool success = domainCtorFunc->CallAsConstructor(context, 0, ctorArgs).ToLocal(&domainInstance);
        NS_DCHECK(success && domainInstance->IsObject());

        Local<Object> domainObj = domainInstance.As<Object>();
        Persistent<Object>* poDomainObj = new Persistent<Object>(isolate, domainObj);
        Domains.emplace(domain, poDomainObj);
    }
}

void JsV8InspectorClient::inspectorTimestampCallback(const FunctionCallbackInfo<Value>& args) {
    double timestamp = std::chrono::seconds(std::chrono::seconds(std::time(NULL))).count();
    args.GetReturnValue().Set(timestamp);
}

void JsV8InspectorClient::registerModules() {
    DEBUG_WRITE("Registering inspector modules");
    Isolate* isolate = isolate_;
    auto rt = Runtime::GetRuntime(isolate);
    v8::Locker l(isolate);
    v8::Isolate::Scope isolate_scope(isolate);
    v8::HandleScope handleScope(isolate);
    auto ctx = rt->GetContext();
    v8::Context::Scope context_scope(ctx);

    Local<Context> context = isolate->GetEnteredOrMicrotaskContext();
    Local<Object> global = context->Global();
    Local<Object> inspectorObject = Object::New(isolate);

    bool success;
    Local<v8::Function> func;

    // __inspector
    success = global->Set(context, ArgConverter::ConvertToV8String(isolate, "__inspector"), inspectorObject).FromMaybe(false);
    NS_DCHECK(success);

    // __registerDomainDispatcher
    success = v8::Function::New(context, registerDomainDispatcherCallback).ToLocal(&func);
    NS_DCHECK(success);
    success = global->Set(context, ArgConverter::ConvertToV8String(isolate, "__registerDomainDispatcher"), func).FromMaybe(false);
    NS_DCHECK(success);

    // __inspectorSendEvent
    success = v8::Function::New(context, inspectorSendEventCallback).ToLocal(&func);
    NS_DCHECK(success);
    success = global->Set(context, ArgConverter::ConvertToV8String(isolate, "__inspectorSendEvent"), func).FromMaybe(false);
    NS_DCHECK(success);

    // __inspectorTimestamp
    success = v8::Function::New(context, inspectorTimestampCallback).ToLocal(&func);
    NS_DCHECK(success);
    success = global->Set(context, ArgConverter::ConvertToV8String(isolate, "__inspectorTimestamp"), func).FromMaybe(false);
    NS_DCHECK(success);

    TryCatch tc(isolate);
    Local<Value> name = ArgConverter::ConvertToV8String(isolate, "inspector_modules");
    const bool loaded = !nativescript::common::loader::RequireFunctionFor(
            context, nativescript::common::loader::LoaderConfigFor(isolate).appRoot,
            nativescript::common::loader::ModuleEvaluationOptions::Require(
                    nativescript::common::loader::ModuleEvaluationPolicy::kSyncStrict))
            ->Call(context, global, 1, &name).IsEmpty();

    if(!loaded || tc.HasCaught()) {
        throw NativeScriptException(tc, "Error loading inspector modules");
    }
}

std::atomic<JsV8InspectorClient*> JsV8InspectorClient::instance{nullptr};


bool JsV8InspectorClient::CallDomainHandlerFunction(Local<Context> context, Local<Function> domainMethodFunc, const Local<Object>& arg, Local<Object>& domainDebugger, Local<Value>& result, std::optional<std::string>& thrownMessage) {
    if(domainMethodFunc.IsEmpty() || !domainMethodFunc->IsFunction()) {
        return false;
    }

    bool success;
    Isolate* isolate = this->isolate_;
    TryCatch tc(isolate);

    Local<Value> params;
    success = arg.As<Object>()->Get(context, tns::ArgConverter::ConvertToV8String(isolate, "params")).ToLocal(&params);

    if(!success) {
        return false;
    }

    Local<Value> args[2] = { params, arg };
    success = domainMethodFunc->Call(context, domainDebugger, 2, args).ToLocal(&result);

    if (tc.HasCaught()) {
        std::string error = tns::ArgConverter::ToString(isolate_, tc.Message()->Get());

        // backwards compatibility
        if(error.find("may be enabled at a time") != std::string::npos) {
            // not returning false here because we are catching bogus errors from core...
            // Uncaught Error: One XXX may be enabled at a time...
            result = v8::Boolean::New(isolate, true);
            return true;
        }

        // The error's message, as Chromium reports a failed command; the whole
        // text for anything else that was thrown.
        if (!tc.HasTerminated()) {
            Local<Value> exception = tc.Exception();
            TryCatch messageTc(isolate);
            Local<Value> message;
            if (exception->IsNativeError() &&
                exception.As<Object>()->Get(context, tns::ArgConverter::ConvertToV8String(isolate, "message")).ToLocal(&message) &&
                message->IsString()) {
                thrownMessage = tns::ArgConverter::ToString(isolate, message);
            } else if (exception->ToString(context).ToLocal(&message)) {
                thrownMessage = tns::ArgConverter::ToString(isolate, message);
            }
            if (!thrownMessage) {
                thrownMessage = std::string();
            }
        }

        return false;
    }

    return success;
}

std::string JsV8InspectorClient::GetReturnMessageFromDomainHandlerResult(const Local<Value>& result, const json& requestId) {
    if(result.IsEmpty() || !(result->IsBoolean() || result->IsObject() || result->IsNullOrUndefined())) {
        return "";
    }

    Isolate* isolate = this->isolate_;

    if(!result->IsObject()) {
        // if there return value is a "true" boolean or undefined/null we send back an "ack" response with an empty result object
        if(result->IsNullOrUndefined() || result->BooleanValue(isolate_)) {
            return JsonDump(json{{"id", requestId}, {"result", json::object()}});
        }

        return "";
    }

    v8::Local<Context> context = Runtime::GetRuntime(isolate_)->GetContext();
    Local<Object> resObject = result.As<v8::Object>();
    Local<Value> stringified;

    // already a { result: ... } object, or only the result part
    bool whole = resObject->Has(context, tns::ArgConverter::ToV8String(isolate, "result")).ToChecked();
    Context::Scope context_scope(context);
    if (!JSON::Stringify(context, result).ToLocal(&stringified)) {
        return "";
    }
    std::string text = tns::ArgConverter::ToString(isolate, stringified);
    if (!whole) {
        return "{\"id\":" + JsonDump(requestId) + ",\"result\":" + text + "}";
    }

    // It may carry the id the handler was given, and may be frozen, so the
    // frontend's own goes into a copy.
    auto reply = json::parse(text, nullptr, false);
    if (reply.is_discarded() || !reply.is_object()) {
        return "";
    }
    reply["id"] = requestId;
    return JsonDump(reply);
}

std::map<std::string, v8::Persistent<v8::Object>*> JsV8InspectorClient::Domains;

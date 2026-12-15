#include "JsV8InspectorClient.h"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <include/libplatform/libplatform.h>
#include <src/inspector/string-util.h>
#include <src/inspector/v8-console-message.h>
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
#include "third_party/json.hpp"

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
// as an integer. Classified the way handleMessageOnSocketThread classifies
// it: the text check only skips the parse for messages that can't name either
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
    : tracing_agent_(new tns::inspector::TracingAgentImpl()),
      isolate_(isolate),
      loaderConfig_(nativescript::common::platform::LoaderSnapshot()),
      inspector_(nullptr),
      session_(nullptr),
      connection_(nullptr),
      context_(),
      terminated_(true),
      running_nested_loop_(false),
      isConnected_(false) {
    JEnv env;

    inspectorClass_ = env.FindClass("com/tns/AndroidJsV8Inspector");
    NS_CHECK(inspectorClass_ != nullptr);

    sendMethod_ = env.GetStaticMethodID(inspectorClass_, "send", "(Ljava/lang/Object;Ljava/lang/String;)V");
    NS_CHECK(sendMethod_ != nullptr);

    sendToDevToolsConsoleMethod_ = env.GetStaticMethodID(inspectorClass_, "sendToDevToolsConsole", "(Ljava/lang/Object;Ljava/lang/String;Ljava/lang/String;)V");
    NS_CHECK(sendToDevToolsConsoleMethod_ != nullptr);

    getInspectorMessageMethod_ = env.GetStaticMethodID(inspectorClass_, "getInspectorMessage", "(Ljava/lang/Object;)Ljava/lang/String;");
    NS_CHECK(getInspectorMessageMethod_ != nullptr);
}

void JsV8InspectorClient::connect(jobject connection) {
    JEnv env;
    std::lock_guard<std::mutex> lock(connectionMutex_);
    connection_ = env.NewGlobalRef(connection);
    isConnected_ = true;
}

void JsV8InspectorClient::scheduleBreak() {
    v8::Locker locker(isolate_);
    Isolate::Scope isolate_scope(isolate_);
    v8::HandleScope handleScope(isolate_);
    auto context = Runtime::GetRuntime(isolate_)->GetContext();
    Context::Scope context_scope(context);

    session_->schedulePauseOnNextStatement({}, {});
}

void JsV8InspectorClient::createInspectorSession() {
    session_ = inspector_->connect(JsV8InspectorClient::contextGroupId, this, {},
                                  v8_inspector::V8Inspector::kFullyTrusted);
}

void JsV8InspectorClient::disconnect(jobject closingSocket) {
    JEnv env;
    // A socket's close is posted to the main thread, so it can run after a
    // newer frontend connected; that connect already tore the old one down.
    auto replaced = [&]() {
        return closingSocket != nullptr && connection_ != nullptr &&
               !env.isSameObject(connection_, closingSocket);
    };
    {
        std::lock_guard<std::mutex> lock(connectionMutex_);
        if (replaced()) {
            return;
        }
    }

    {
        // Streams only have meaning to the frontend that opened them; drop any
        // the old connection never read to the end (or never IO.close-d).
        std::lock_guard<std::mutex> lock(resourceStreamsMutex_);
        resourceStreams_.clear();
    }

    // Nothing will ever ask for a trace the disconnected frontend started, and
    // leaving it running keeps the ring buffer filling forever.
    tracing_agent_->stopAndDiscard();

    // Reset worker sessions first and without the main-isolate Locker: if the
    // main isolate is paused, its nested loop owns the Locker and this thread
    // blocks below — workers must still get a clean slate (resume if paused,
    // fresh session) so the reconnecting frontend can re-attach to them.
    {
        std::lock_guard<std::mutex> lock(workerTargetsMutex_);
        autoAttach_ = false;
        for (auto& entry : workerTargets_) {
            entry.second.announced = false;
            entry.second.client->PushMessage(WorkerInspectorClient::kResetSessionMessage);
        }
    }

    {
        std::lock_guard<std::mutex> lock(connectionMutex_);
        if (connection_ == nullptr || replaced()) {
            return;
        }

        env.DeleteGlobalRef(connection_);
        connection_ = nullptr;
        isConnected_ = false;
    }

    v8::Locker locker(isolate_);
    Isolate::Scope isolate_scope(isolate_);
    v8::HandleScope handleScope(isolate_);

    session_->resume();
    session_.reset();

    createInspectorSession();
}


void JsV8InspectorClient::dispatchMessage(const std::string& message) {
    v8::Locker locker(isolate_);
    Isolate::Scope isolate_scope(isolate_);
    v8::HandleScope handleScope(isolate_);
    auto context = Runtime::GetRuntime(isolate_)->GetContext();
    Context::Scope context_scope(context);

    bool success;

    /*
    // livesync uses the inspector socket for HMR/LiveSync...
    if(message.find("Page.reload") != std::string::npos) {
        success = tns::LiveSync(this->isolate_);
        if (!success) {
            NSLog(@"LiveSync failed");
        }
        // todo: should we return here, or is it OK to pass onto a possible Page.reload domain handler?
    }
    */


    // Note: the Tracing domain is handled in handleMessageOnSocketThread, so it
    // never waits on this queue or takes the Locker above.

    // parse incoming message as JSON
    Local<Value> arg;
    success = v8::JSON::Parse(context, tns::ArgConverter::ConvertToV8String(isolate_, message)).ToLocal(&arg);

    // stop processing invalid messages
    if(!success) {

      //  NSLog(@"Inspector failed to parse incoming message: %s", message.c_str());
        // ignore failures to parse.
        return;
    }




    // Pass incoming message to a registerd domain handler if any
    if(!arg.IsEmpty() && arg->IsObject()) {
        Local<Object> domainDebugger;
        Local<Object> argObject = arg.As<Object>();
        Local<v8::Function> domainMethodFunc = GetDebuggerFunctionFromObject(context, argObject, domainDebugger);

        Local<Value> result;
        std::optional<std::string> thrownMessage;
        success = this->CallDomainHandlerFunction(context, domainMethodFunc, argObject,
                                                  domainDebugger, result, thrownMessage);

        if(success) {
            auto requestId = arg.As<Object>()->Get(context, tns::ArgConverter::ConvertToV8String(isolate_, "id")).ToLocalChecked();
            auto returnString = GetReturnMessageFromDomainHandlerResult(result, requestId);

            if(returnString.size() > 0) {
                std::vector<uint16_t> vector_ = tns::Util::ToVector(returnString);
                StringView messageView_(vector_.data(), vector_.size());
                auto msg = StringBuffer::create(messageView_);
                this->sendNotification(std::move(msg));
            } else if (auto reply = MainSessionNetworkCacheReply(message)) {
                this->SendRawToFrontend(*reply);
            }
            return;
        }

        // The handler owns these commands, so the runtime's own reply in
        // doDispatchMessage must not answer them as well.
        if (thrownMessage) {
            if (std::optional<json> command = ParseMainSessionNetworkCacheCommand(message)) {
                json error = {{"id", (*command)["id"]},
                              {"error", {{"code", -32000}, {"message", *thrownMessage}}}};
                this->SendRawToFrontend(JsonDump(error));
                return;
            }
        }
    }



    doDispatchMessage(message);
    // TODO: check why this is needed (it should trigger automatically when script depth is 0)
    isolate_->PerformMicrotaskCheckpoint();
}

void JsV8InspectorClient::runMessageLoopOnPause(int context_group_id) {
    if (running_nested_loop_) {
        return;
    }

    JEnv env;

    terminated_ = false;
    running_nested_loop_ = true;
    isPausedNestedLoop_.store(true, std::memory_order_release);
    while (!terminated_) {
        JniLocalRef msg(env.CallStaticObjectMethod(inspectorClass_, getInspectorMessageMethod_, connection_));
        if (!msg.IsNull()) {
            auto inspectorMessage = ArgConverter::jstringToString(msg);
            doDispatchMessage(inspectorMessage);
        }

        // JS frames are on the stack, so only nestable v8 foreground tasks
        // may run; everything else fires from its own wakeup after resume
        tns::NativeScriptPlatform::Instance()
                ->GetEventLoop(isolate_)
                ->RunNestableV8Tasks();
    }
    isPausedNestedLoop_.store(false, std::memory_order_release);
    terminated_ = false;
    running_nested_loop_ = false;
}

void JsV8InspectorClient::quitMessageLoopOnPause() {
    terminated_ = true;
}

v8::Local<v8::Context> JsV8InspectorClient::ensureDefaultContextInGroup(int contextGroupId) {
    return context_.Get(isolate_);
}

void JsV8InspectorClient::doDispatchMessage(const std::string& message) {
    // V8 has no Network domain. These two reach here when no JS handler took
    // them, or while paused, where JS handlers do not run; the runtime already
    // applied them on the socket thread.
    if (auto reply = MainSessionNetworkCacheReply(message)) {
        this->SendRawToFrontend(*reply);
        return;
    }
    if (session_ == nullptr) {
        return;
    }

    v8_inspector::StringView message_view = stringToStringView(message);
    session_->dispatchProtocolMessage(message_view);
}

// Chrome DevTools fetches source maps through the target: it sends
// Network.loadNetworkResource for the resolved sourceMappingURL and reads the
// returned stream with IO.read/IO.close. Neither domain is implemented by
// V8's inspector, so they are served here, on the websocket read thread --
// the main thread may be blocked in the pause message loop or busy running
// JS. The Target domain and worker-session routing live here for the same
// reason: messages received while the main isolate is paused are dispatched
// by doDispatchMessage straight into the V8 session, so dispatchMessage's
// method handling never runs, and a worker must stay debuggable while the
// main isolate is paused (and vice versa). None of this touches V8 except
// the thread-safe RequestInterrupt.
bool JsV8InspectorClient::handleMessageOnSocketThread(const std::string& message, jobject socket,
                                                      std::string& response) {
    auto parsed = json::parse(message, nullptr, false);
    if (parsed.is_discarded() || !parsed.is_object()) {
        return false;
    }

    std::string method = parsed.contains("method") && parsed["method"].is_string()
                         ? parsed["method"].get<std::string>()
                         : "";
    long long msgId = -1;
    if (parsed.contains("id")) {
        GetInt32(parsed["id"], msgId);
    }
    std::string sessionId = parsed.contains("sessionId") && parsed["sessionId"].is_string()
                            ? parsed["sessionId"].get<std::string>()
                            : "";

    // Network/IO first: they serve any session (sessionId echoed), including
    // worker source maps.
    if (method == "Network.loadNetworkResource") {
        std::string url;
        if (parsed.contains("params") && parsed["params"].contains("url") && parsed["params"]["url"].is_string()) {
            url = parsed["params"]["url"].get<std::string>();
        }
        response = HandleLoadNetworkResource(msgId, url, sessionId);
        return true;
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
        if (!validParams) {
            json error = {
                {"id", msgId},
                {"error", {{"code", -32602}, {"message", "Invalid parameters"}}}
            };
            response = FinishResponse(error, sessionId);
        } else {
            response = method == "IO.read"
                       ? HandleIORead(msgId, handle, offset, size, sessionId)
                       : HandleIOClose(msgId, handle, sessionId);
        }
        return true;
    }

    // The Tracing domain never touches the isolate, so it is answered here
    // instead of on the main-thread dispatch queue: flushing a large trace to
    // the frontend must not wait for (or block) JS. The dataCollected chunks
    // are pre-serialized by the trace writer and cannot carry a sessionId
    // without re-parsing them, so only the main session is served; V8 traces
    // the whole process anyway.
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
        if (tracing_agent_->start(categories, bufferSizeInKb)) {
            reply["result"] = json::object();
        } else {
            reply["error"] = {{"code", -32000}, {"message", "Tracing is already started"}};
        }
        response = JsonDump(reply);
        return true;
    }

    if (sessionId.empty() && method == "Tracing.end") {
        tns::inspector::TracingAgentImpl::Result trace;
        if (!tracing_agent_->end(trace)) {
            json error = {{"id", msgId},
                          {"error", {{"code", -32000}, {"message", "Tracing is not started"}}}};
            response = JsonDump(error);
            return true;
        }

        // The ack must reach the frontend before the events it asked for, so it
        // is sent here rather than through `response`.
        json ack = {{"id", msgId}, {"result", json::object()}};
        this->SendRawToFrontend(JsonDump(ack));
        for (const auto& traceMessage : trace.messages) {
            this->SendRawToFrontend(traceMessage);
        }
        json complete = {{"method", "Tracing.tracingComplete"},
                         {"params", {{"dataLossOccurred", trace.dataLossOccurred}}}};
        this->SendRawToFrontend(JsonDump(complete));
        return true;
    }

    // DevTools discovers worker targets through the Target domain: its
    // ChildTargetManager sends Target.setAutoAttach {flatten: true} right
    // after connecting, and from then on expects Target.attachedToTarget /
    // Target.detachedFromTarget events.
    if (method == "Target.setAutoAttach") {
        bool autoAttach = parsed.contains("params") && parsed["params"].contains("autoAttach") &&
                          parsed["params"]["autoAttach"].is_boolean() &&
                          parsed["params"]["autoAttach"].get<bool>();
        if (sessionId.empty()) {
            {
                std::lock_guard<std::mutex> lock(workerTargetsMutex_);
                autoAttach_ = autoAttach;
            }
            // The ack must reach the frontend before any attachedToTarget
            // events, so it is sent here instead of through `response` (which
            // the socket only writes after this method returns).
            json ack = {{"id", msgId}, {"result", json::object()}};
            this->SendToFrontend(JsonDump(ack));
            if (autoAttach) {
                this->AnnounceWorkerTargets();
            }
        } else {
            // Workers have no child targets of their own; just ack.
            json ack = {{"id", msgId}, {"result", json::object()}};
            this->SendToFrontend(FinishResponse(ack, sessionId));
        }
        return true;
    }

    if (method == "Target.setDiscoverTargets" || method == "Target.setRemoteLocations" ||
            method == "Target.detachFromTarget") {
        json ack = {{"id", msgId}, {"result", json::object()}};
        response = FinishResponse(ack, sessionId);
        return true;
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
        if (!sessionId.empty()) {
            bool knownSession;
            {
                std::lock_guard<std::mutex> lock(workerTargetsMutex_);
                knownSession = workerTargets_.count(sessionId) != 0;
            }
            if (!knownSession) {
                json error = SessionNotFoundReply(cacheCommandId, sessionId);
                response = JsonDump(error);
                return true;
            }
        }
        if (method == "Network.clearBrowserCache") {
            // A failed clear is answered here, for every session, so the JS
            // handler can't report success for it.
            if (std::optional<std::string> failure = ClearModuleHttpCacheFromInspector()) {
                json error = {{"id", cacheCommandId}, {"error", {{"code", -32000}, {"message", *failure}}}};
                response = FinishResponse(error, sessionId);
                return true;
            }
        } else if (std::optional<bool> cacheDisabled = SetCacheDisabledParam(parsed)) {
            SetCacheDisabledBy(socket, *cacheDisabled);
        }
        if (sessionId.empty()) {
            return false;
        }
        json reply = NetworkCacheReply(cacheCommandId, method, parsed);
        response = FinishResponse(reply, sessionId);
        return true;
    }

    // Flat-session protocol: a top-level sessionId addresses a worker target.
    if (!sessionId.empty()) {
        this->RouteToWorker(sessionId, method, msgId, message);
        return true;
    }

    // Debugger.pause needs to interrupt V8 even if the main thread is busy
    // executing JS; RequestInterrupt fires at the next safe bytecode boundary.
    // The message still flows through the dispatch queue so V8 answers the
    // request id. Skip it while paused in the nested message loop: no JS is
    // running, so the interrupt would only fire after the user resumes,
    // causing a spurious re-pause.
    if (method == "Debugger.pause" && !isPausedNestedLoop_.load(std::memory_order_acquire)) {
        isolate_->RequestInterrupt(
            [](v8::Isolate* isolate, void* data) {
                auto* client = static_cast<JsV8InspectorClient*>(data);
                if (client->session_ != nullptr) {
                    client->session_->schedulePauseOnNextStatement({}, {});
                }
            },
            this);
    }

    return false;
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

void JsV8InspectorClient::SetCacheDisabledBy(jobject socket, bool cacheDisabled) {
    if (socket == nullptr) {
        return;
    }
    // Unique per process, as the core's holder set is.
    static std::atomic<uint64_t> nextCacheHolderId{1};
    JEnv env;
    std::lock_guard<std::mutex> lock(connectionMutex_);
    auto holder = std::find_if(cacheDisabledBy_.begin(), cacheDisabledBy_.end(),
                               [&](const CacheHolder& held) {
                                   return env.isSameObject(held.socket, socket);
                               });
    const bool holds = holder != cacheDisabledBy_.end();
    if (cacheDisabled == holds) {
        return;
    }
    if (cacheDisabled) {
        const uint64_t id = nextCacheHolderId.fetch_add(1, std::memory_order_relaxed);
        cacheDisabledBy_.push_back({env.NewGlobalRef(socket), id});
        SetModuleHttpCacheDisabledBy(id, true);
    } else {
        SetModuleHttpCacheDisabledBy(holder->id, false);
        env.DeleteGlobalRef(holder->socket);
        cacheDisabledBy_.erase(holder);
    }
}

void JsV8InspectorClient::SocketClosed(jobject socket) {
    SetCacheDisabledBy(socket, false);
}

void JsV8InspectorClient::RouteToWorker(const std::string& sessionId, const std::string& method,
                                        long long msgId, const std::string& message) {
    // Built under the lock, sent after releasing it: a blocking socket write
    // must not stall worker register/unregister on other threads.
    std::string errorPayload;
    {
        std::lock_guard<std::mutex> lock(workerTargetsMutex_);
        auto it = workerTargets_.find(sessionId);
        if (it == workerTargets_.end()) {
            // The worker died (or never existed): answer commands so the
            // frontend does not wait forever.
            if (msgId >= 0) {
                errorPayload = JsonDump(SessionNotFoundReply(msgId, sessionId));
            }
        } else {
            // The lock keeps the client alive against a concurrent
            // UnregisterWorkerTarget + delete on the worker thread; both calls
            // below are non-blocking (queue push / RequestInterrupt), so they
            // never hold the lock across a socket write.
            WorkerInspectorClient* client = it->second.client;

            // Debugger.pause must interrupt a busy worker; skip it while the
            // worker sits in its nested pause loop (no JS running - the
            // interrupt would only fire after resume, causing a spurious
            // re-pause). The message is still pushed so V8 answers the id.
            if (method == "Debugger.pause" && !client->IsRunningPauseLoop()) {
                client->RequestPauseInterrupt();
            }

            client->PushMessage(message);
        }
    }

    if (!errorPayload.empty()) {
        this->SendToFrontend(errorPayload);
    }
}

void JsV8InspectorClient::RegisterWorkerTarget(int workerId, WorkerInspectorClient* client) {
    std::string attachedPayload;
    {
        std::lock_guard<std::mutex> lock(workerTargetsMutex_);
        WorkerTarget target{workerId, client, false};

        if (isConnected_ && autoAttach_) {
            target.announced = true;
            attachedPayload = BuildWorkerAttachedEvent(client);
        }

        workerTargets_.emplace(client->SessionId(), target);
    }

    if (!attachedPayload.empty()) {
        this->SendToFrontend(attachedPayload);
    }
}

void JsV8InspectorClient::UnregisterWorkerTarget(int workerId) {
    std::string detachedPayload;
    {
        std::lock_guard<std::mutex> lock(workerTargetsMutex_);
        for (auto it = workerTargets_.begin(); it != workerTargets_.end(); ++it) {
            if (it->second.workerId != workerId) {
                continue;
            }

            if (it->second.announced && isConnected_) {
                json detached = {{"method", "Target.detachedFromTarget"},
                                 {"params",
                                  {{"sessionId", it->second.client->SessionId()},
                                   {"targetId", it->second.client->TargetId()}}}};
                detachedPayload = JsonDump(detached);
            }

            workerTargets_.erase(it);
            break;
        }
    }

    if (!detachedPayload.empty()) {
        this->SendToFrontend(detachedPayload);
    }
}

void JsV8InspectorClient::AnnounceWorkerTargets() {
    std::vector<std::string> pending;
    {
        std::lock_guard<std::mutex> lock(workerTargetsMutex_);
        for (auto& entry : workerTargets_) {
            WorkerTarget& target = entry.second;
            if (target.announced) {
                continue;
            }
            target.announced = true;
            pending.push_back(BuildWorkerAttachedEvent(target.client));
        }
    }

    for (const auto& payload : pending) {
        this->SendToFrontend(payload);
    }
}

void JsV8InspectorClient::SchedulePauseInWorker(int workerId) {
    // Runs on the worker's own thread from a V8 interrupt; re-resolved through
    // the registry so a late interrupt after the worker died is a no-op.
    std::lock_guard<std::mutex> lock(workerTargetsMutex_);
    for (auto& entry : workerTargets_) {
        if (entry.second.workerId == workerId) {
            entry.second.client->SchedulePauseFromInterrupt();
            return;
        }
    }
}

std::string JsV8InspectorClient::HandleLoadNetworkResource(long long msgId, const std::string& url, const std::string& sessionId) {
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
            resourceStreams_[handle] = {std::move(content), binary, 0};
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

std::string JsV8InspectorClient::HandleIORead(long long msgId, const std::string& handle,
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
    if (it == resourceStreams_.end()) {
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

std::string JsV8InspectorClient::HandleIOClose(long long msgId, const std::string& handle, const std::string& sessionId) {
    bool closed;
    {
        std::lock_guard<std::mutex> lock(resourceStreamsMutex_);
        closed = resourceStreams_.erase(handle) != 0;
    }
    json response = closed
                    ? json{{"id", msgId}, {"result", json::object()}}
                    : json{{"id", msgId},
                           {"error", {{"code", -32602}, {"message", "Invalid stream handle"}}}};
    return FinishResponse(response, sessionId);
}

void JsV8InspectorClient::sendResponse(int callId, std::unique_ptr<StringBuffer> message) {
    sendNotification(std::move(message));
}

void JsV8InspectorClient::sendNotification(std::unique_ptr<StringBuffer> message) {
    this->SendToFrontend(v8_inspector::toString16(message->string()).utf8());
}

void JsV8InspectorClient::SendToFrontend(const std::string& message) {
    SendRawToFrontend(MaybeRewriteSourceMapURL(message, *loaderConfig_));
}

void JsV8InspectorClient::SendRawToFrontend(const std::string& msg) {
    JEnv env;
    JniLocalRef connection;
    {
        std::lock_guard<std::mutex> lock(connectionMutex_);
        if (connection_ == nullptr) {
            return;
        }
        // A local ref keeps the websocket reachable after disconnect() drops
        // the global ref; the (synchronized, possibly blocking) socket write
        // must not run under the mutex or it would block disconnect().
        connection = JniLocalRef(env.NewLocalRef(connection_));
    }

    try {
        // TODO: Pete: Check if we can use a wide (utf 16) string here
        JniLocalRef str(env.NewStringUTF(msg.c_str()));
        env.CallStaticVoidMethod(inspectorClass_, sendMethod_, (jobject) connection, (jstring) str);
    } catch (NativeScriptException& e) {
        // The socket died mid-send; the frontend is gone anyway. This must not
        // unwind into V8 inspector internals or a worker's pause loop.
        env.ExceptionClear();
    }
}

void JsV8InspectorClient::flushProtocolNotifications() {
}

void JsV8InspectorClient::init() {
    if (inspector_ != nullptr) {
        return;
    }

    v8::Locker locker(isolate_);
    v8::Isolate::Scope isolate_scope(isolate_);
    v8::HandleScope handle_scope(isolate_);
    v8::Local<Context> context = Runtime::GetRuntime(isolate_)->GetContext();

    inspector_ = V8Inspector::create(isolate_, this);

    // Name the context: the DevTools console context selector labels entries
    // with the context's name; workers are labeled with their script url.
    static const std::string mainContextName = "main";
    inspector_->contextCreated(v8_inspector::V8ContextInfo(
            context, JsV8InspectorClient::contextGroupId, stringToStringView(mainContextName)));

    context_.Reset(isolate_, context);

    createInspectorSession();

    // A failure to register the inspector's modules must not fail init().
    try {
        this->registerModules();
    } catch (NativeScriptException& e) {
    } catch (nativescript::common::JsError& e) {
    } catch (nativescript::common::Terminated&) {
    }
}

JsV8InspectorClient* JsV8InspectorClient::GetInstance() {
    JsV8InspectorClient* client = instance.load(std::memory_order_acquire);
    if (client != nullptr) {
        return client;
    }

    // handleMessageOnSocketThread also calls this from the socket thread, so a
    // concurrent first call is possible: construct, then publish with a CAS and
    // discard our copy if another thread won the race.
    Runtime* mainRuntime = Runtime::GetMainRuntime();
    if (mainRuntime == nullptr) {
        throw NativeScriptException("Cannot create the inspector: the main runtime is not initialized");
    }
    auto* created = new JsV8InspectorClient(mainRuntime->GetIsolate());
    JsV8InspectorClient* expected = nullptr;
    if (!instance.compare_exchange_strong(expected, created, std::memory_order_acq_rel,
                                          std::memory_order_acquire)) {
        delete created;
        return expected;
    }

    return created;
}

JsV8InspectorClient* JsV8InspectorClient::GetInstanceIfCreated() {
    return instance.load(std::memory_order_acquire);
}

void JsV8InspectorClient::inspectorSendEventCallback(const FunctionCallbackInfo<Value>& args) {
    JsV8InspectorClient* client = GetInstanceIfCreated();
    if (client == nullptr || !client->isConnected_) {
        return;
    }

    Local<v8::String> arg = args[0].As<v8::String>();
    std::string message = ArgConverter::ConvertToString(arg);

    client->SendToFrontend(message);

    // TODO: ios uses this method, but doesn't work on android
    // so I'm just sending directly to the socket (which seems to work)
    client->dispatchMessage(message);
}

void JsV8InspectorClient::sendToFrontEndCallback(const v8::FunctionCallbackInfo<v8::Value>& args) {
    JsV8InspectorClient* client = GetInstanceIfCreated();
    if (client == nullptr) {
        return;
    }

    try {
        auto isolate = args.GetIsolate();
        if ((args.Length() > 0) && args[0]->IsString()) {
            auto context = isolate->GetCurrentContext();
            std::string message = ArgConverter::ConvertToString(args[0]->ToString(context).ToLocalChecked());

            std::string level = "log";
            if (args.Length() > 1  && args[1]->IsString()) {
                level = ArgConverter::ConvertToString(args[1]->ToString(context).ToLocalChecked());
            }

            JEnv env;
            JniLocalRef connection;
            {
                std::lock_guard<std::mutex> lock(client->connectionMutex_);
                if (client->connection_ == nullptr) {
                    return;
                }
                connection = JniLocalRef(env.NewLocalRef(client->connection_));
            }

            JniLocalRef str(env.NewStringUTF(message.c_str()));
            JniLocalRef lev(env.NewStringUTF(level.c_str()));
            env.CallStaticVoidMethod(client->inspectorClass_, client->sendToDevToolsConsoleMethod_, (jobject) connection, (jstring) str, (jstring)lev);
        }
    } catch (NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (std::exception e) {
        stringstream ss;
        ss << "Error: c++ exception: " << e.what() << endl;
        NativeScriptException nsEx(ss.str());
        nsEx.ReThrowToV8();
    } catch (...) {
        NativeScriptException nsEx(std::string("Error: c++ exception!"));
        nsEx.ReThrowToV8();
    }
}

void JsV8InspectorClient::consoleLogCallback(Isolate* isolate, ConsoleAPIType method, const std::vector<v8::Local<v8::Value>>& args) {
    // Worker isolates route to their own inspector (from the worker thread,
    // or the main thread under __runOnMainThread). Checked first so worker
    // logging never lazily constructs the root client.
    WorkerWrapper* worker = WorkerWrapper::FromIsolate(isolate);
    if (worker != nullptr) {
        worker->ConsoleLog(method, args);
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

    // Going through the message storage both reports to the session when the
    // frontend has enabled the Runtime agent AND keeps the message for replay
    // on Runtime.enable, so anything logged before the frontend attaches
    // shows up as console history.
    impl->ensureConsoleMessageStorage(contextGroupId)->addMessage(std::move(msg));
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
    Local<External> data = External::New(isolate, this, v8::kExternalPointerTypeTagDefault);
    success = v8::Function::New(context, inspectorSendEventCallback, data).ToLocal(&func);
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


void JsV8InspectorClient::InspectorIsConnectedGetterCallback(v8::Local<v8::String> property, const v8::PropertyCallbackInfo<v8::Value>& info) {
    info.GetReturnValue().Set(JsV8InspectorClient::GetInstance()->isConnected_);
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

        // log any other errors - they are caught, but still make them visible to the user.
       // tns::LogError(isolate, tc);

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

std::string JsV8InspectorClient::GetReturnMessageFromDomainHandlerResult(const Local<Value>& result, const Local<Value>& requestId) {
    if(result.IsEmpty() || !(result->IsBoolean() || result->IsObject() || result->IsNullOrUndefined())) {
        return "";
    }

    Isolate* isolate = this->isolate_;

    if(!result->IsObject()) {
        // if there return value is a "true" boolean or undefined/null we send back an "ack" response with an empty result object
        if(result->IsNullOrUndefined() || result->BooleanValue(isolate_)) {
            return "{ \"id\":" + tns::ArgConverter::ToString(isolate_, requestId) + ", \"result\": {} }";
        }

        return "";
    }

    v8::Local<Context> context = Runtime::GetRuntime(isolate_)->GetContext();
    Local<Object> resObject = result.As<v8::Object>();
    Local<Value> stringified;

    bool success = true;
    // already a { result: ... } object
    if(resObject->Has(context, tns::ArgConverter::ToV8String(isolate, "result")).ToChecked()) {
        success = JSON::Stringify(context, result).ToLocal(&stringified);
    } else {
        // backwards compatibility - we wrap the response in a new object with the { id, result } keys
        // since the returned response only contained the result part.
        Context::Scope context_scope(context);

        Local<Object> newResObject = v8::Object::New(isolate);
        success = success && newResObject->Set(context, tns::ArgConverter::ToV8String(isolate, "id"), requestId).ToChecked();
        success = success && newResObject->Set(context, tns::ArgConverter::ToV8String(isolate, "result"), resObject).ToChecked();
        success = success && JSON::Stringify(context, newResObject).ToLocal(&stringified);
    }

    if(!success) {
        return "";
    }

    return tns::ArgConverter::ToString(isolate, stringified);
}

std::map<std::string, v8::Persistent<v8::Object>*> JsV8InspectorClient::Domains;

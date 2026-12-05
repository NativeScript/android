// The platform functions of the shared core (ns/Platform.h and the other
// headers that declare a `platform` namespace). The HTTP loader's
// (ReadHttpLoaderConfig, HttpTransport) are in HttpLoader.cpp, next to the
// transport.

#include "RuntimeCommonPlatform.h"

#include <sys/resource.h>

#include <mutex>
#include <string>
#include <string_view>
#include <utility>

#include "Constants.h"
#include "HttpLoader.h"
#include "ModuleUrl.h"
#include "NativeScriptAssert.h"
#include "NativeScriptPlatform.h"
#include "Runtime.h"
#include "TraceLog.h"
#include "ns/IsolateState.h"
#include "ns/LoaderConfig.h"
#include "ns/Loop.h"
#include "ns/Platform.h"
#include "ns/RuntimeAccess.h"
#include "ns/Thread.h"

namespace {

nativescript::common::LoaderConfig g_loaderConfig;

}  // namespace

namespace tns {

void InitLoaderConfig(std::string appRoot) {
    static std::once_flag once;
    std::call_once(once, [&appRoot] {
        nativescript::common::LoaderConfig config;
        config.appRoot = std::move(appRoot);
        config.isDebug = IsDebuggable();
        config.codeCacheEnabled = Constants::V8_CACHE_COMPILED_CODE && !config.isDebug;
        // Caches are written next to their source file, so there is no cache
        // directory to name.
        config.v8Flags = Constants::V8_STARTUP_FLAGS;
        g_loaderConfig = std::move(config);
    });
}

}  // namespace tns

namespace nativescript::common::platform {

namespace {

tns::LogCategory ToLogCategory(TraceCategory category) {
    switch (category) {
        case TraceCategory::kEsm:
            return tns::LogCategory::Esm;
        case TraceCategory::kFetch:
            return tns::LogCategory::Fetch;
        case TraceCategory::kRegistry:
            return tns::LogCategory::Registry;
    }
    return tns::LogCategory::Esm;
}

}  // namespace

void Log(std::string_view message) {
    const std::string line(message);
    DEBUG_WRITE_FORCE("%s", line.c_str());
}

bool TraceEnabled(TraceCategory category) {
    return tns::LogCategoryEnabled(ToLogCategory(category));
}

void Trace(TraceCategory category, std::string_view message) {
    const std::string line(message);
    tns::EmitDebugLog(ToLogCategory(category), "%s", line.c_str());
}

std::string NormalizeHttpModuleUrl(const std::string& input) {
    return tns::NormalizeHttpModuleUrl(input);
}

std::string HttpUrlOrigin(const std::string& url) {
    return tns::HttpUrlOrigin(url);
}

const LoaderConfig& Loader() {
    return g_loaderConfig;
}

void ApplyThreadPriority(ThreadPriority priority) {
    if (priority == ThreadPriority::kUtility) {
        // On Linux PRIO_PROCESS with who == 0 names the calling thread only.
        setpriority(PRIO_PROCESS, 0, 10);
    }
}

void RunJob(const std::function<void()>& job) {
    job();
}

std::shared_ptr<Loop> LoopFor(v8::Isolate* isolate) {
    tns::NativeScriptPlatform* nsPlatform = tns::NativeScriptPlatform::Instance();
    return nsPlatform != nullptr ? nsPlatform->LookupEventLoop(isolate) : nullptr;
}

bool IsRuntimeAlive(v8::Isolate* isolate) {
    return tns::Runtime::TryGetRuntime(isolate) != nullptr;
}

v8::Local<v8::Context> MainContext(v8::Isolate* isolate) {
    return tns::Runtime::TryGetRuntime(isolate)->GetContext();
}

IsolateStateBag* StateBag(v8::Isolate* isolate) {
    tns::Runtime* runtime = tns::Runtime::TryGetRuntime(isolate);
    return runtime != nullptr ? runtime->GetStateBag() : nullptr;
}

}  // namespace nativescript::common::platform

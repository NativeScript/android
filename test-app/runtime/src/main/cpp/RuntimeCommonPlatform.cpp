// The platform functions of the shared core (ns/Platform.h and the other
// headers that declare a `platform` namespace). The HTTP loader's
// (ReadHttpLoaderConfig, HttpTransport) are in HttpLoader.cpp, next to the
// transport, and the module URL parsers (ParseModuleUrl, BlobStoreUrl) in
// ModuleUrl.cpp, next to this runtime's ada.

#include "RuntimeCommonPlatform.h"

#include <fcntl.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <unistd.h>

#include <cerrno>
#include <cstdio>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <string_view>
#include <utility>

#include "ArgConverter.h"
#include "Constants.h"
#include "HttpLoader.h"
#include "ModuleInternal.h"
#include "ModuleUrl.h"
#include "NativeScriptAssert.h"
#include "NativeScriptException.h"
#include "NativeScriptPlatform.h"
#include "NsBuiltinModules.h"
#include "Runtime.h"
#include "TraceLog.h"
#include "ada/ada.h"
#include "ns/AppFiles.h"
#include "ns/IsolateState.h"
#include "ns/JsError.h"
#include "ns/LoaderConfig.h"
#include "ns/Loop.h"
#include "ns/Platform.h"
#include "ns/RuntimeAccess.h"
#include "ns/Thread.h"
#include "ns/loader/Transitional.h"

namespace {

// Published once, before the main runtime's isolate exists, and never
// replaced: every runtime in the process loads with the same configuration.
std::shared_ptr<const nativescript::common::LoaderConfig> g_loaderConfig;

#ifdef APPLICATION_IN_DEBUG
// Never destroyed: pool and worker threads may read files during exit.
std::mutex& LiveSyncMutex() {
    static auto* mutex = new std::mutex();
    return *mutex;
}
#endif

// Reads exactly `size` bytes, then requires end of file: a file that shrank or
// grew since its size was taken would otherwise read as a mix of versions.
bool ReadExactly(int fd, size_t size, std::string& out) {
    out.resize(size);
    size_t done = 0;
    while (done < size) {
        const ssize_t got = read(fd, out.data() + done, size - done);
        if (got < 0 && errno == EINTR) {
            continue;
        }
        if (got <= 0) {
            return false;
        }
        done += static_cast<size_t>(got);
    }
    char extra;
    for (;;) {
        const ssize_t got = read(fd, &extra, 1);
        if (got < 0 && errno == EINTR) {
            continue;
        }
        return got == 0;
    }
}

}  // namespace

namespace tns {

void InitLoaderConfig(std::string appRoot, std::string codeCacheDir,
                      bool enforceImportAttributes, bool appSchemeOrigins) {
    static std::once_flag once;
    std::call_once(once, [&appRoot, &codeCacheDir, enforceImportAttributes, appSchemeOrigins] {
        nativescript::common::LoaderConfig config;
        config.appRoot = std::move(appRoot);
        if (!appSchemeOrigins) {
            config.appRootOrigin = "file://" + config.appRoot;
            config.legacyOrigins = true;
        }
        config.virtualFileRoots = {"/app", "/android_asset/app"};
        config.isDebug = IsDebuggable();
        config.codeCacheEnabled = Constants::V8_CACHE_COMPILED_CODE && !config.isDebug;
        config.codeCacheDir = std::move(codeCacheDir);
        config.v8Flags = Constants::V8_STARTUP_FLAGS;
        config.enforceImportAttributes = enforceImportAttributes;
        g_loaderConfig =
            std::make_shared<const nativescript::common::LoaderConfig>(std::move(config));
    });
}

void LockAppFilesForLiveSync() {
#ifdef APPLICATION_IN_DEBUG
    LiveSyncMutex().lock();
#endif
}

void UnlockAppFilesForLiveSync() {
#ifdef APPLICATION_IN_DEBUG
    LiveSyncMutex().unlock();
#endif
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

std::optional<UrlParts> ParseUrl(std::string_view input, std::string_view base) {
    ada::result<ada::url_aggregator> url;
    if (base.empty()) {
        url = ada::parse<ada::url_aggregator>(input, nullptr);
    } else {
        auto baseUrl = ada::parse<ada::url_aggregator>(base, nullptr);
        if (!baseUrl) {
            return std::nullopt;
        }
        url = ada::parse<ada::url_aggregator>(input, &baseUrl.value());
    }
    if (!url) {
        return std::nullopt;
    }
    UrlParts parts;
    parts.href = std::string(url->get_href());
    parts.protocol = std::string(url->get_protocol());
    parts.host = std::string(url->get_host());
    parts.pathname = std::string(url->get_pathname());
    if (url->has_search()) {
        const std::string_view search = url->get_search();
        parts.query = search.empty() ? std::string() : std::string(search.substr(1));
    }
    return parts;
}

std::shared_ptr<const LoaderConfig> LoaderSnapshot() {
    return g_loaderConfig;
}

std::optional<FileInfo> Stat(std::string_view logicalPath) {
    const std::string path(logicalPath);
    struct stat st;
    if (stat(path.c_str(), &st) != 0) {
        return std::nullopt;
    }
    FileInfo info;
    info.isFile = S_ISREG(st.st_mode);
    if (info.isFile) {
        info.size = static_cast<uint64_t>(st.st_size);
        char token[48];
        std::snprintf(token, sizeof(token), "%lld.%09ld", static_cast<long long>(st.st_mtim.tv_sec),
                      static_cast<long>(st.st_mtim.tv_nsec));
        info.freshnessToken = token;
    }
    return info;
}

bool ReadFile(std::string_view logicalPath, std::string& out) {
#ifdef APPLICATION_IN_DEBUG
    std::lock_guard<std::mutex> lock(LiveSyncMutex());
#endif
    const std::string path(logicalPath);
    const int fd = open(path.c_str(), O_RDONLY | O_CLOEXEC);
    if (fd < 0) {
        return false;
    }
    struct stat st;
    const bool ok = fstat(fd, &st) == 0 && S_ISREG(st.st_mode) &&
                    ReadExactly(fd, static_cast<size_t>(st.st_size), out);
    close(fd);
    return ok;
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

v8::Local<v8::Context> MainContext(v8::Isolate* isolate) {
    tns::Runtime* runtime = tns::Runtime::TryGetRuntime(isolate);
    return runtime != nullptr && runtime->HasContext() ? runtime->GetContext()
                                                       : v8::Local<v8::Context>();
}

v8::MaybeLocal<v8::Module> BuiltinModule(v8::Local<v8::Context> context,
                                         const std::string& specifier) {
    v8::Isolate* isolate = v8::Isolate::GetCurrent();
    v8::TryCatch tc(isolate);
    v8::Local<v8::Module> module;
    try {
        if (tns::NsBuiltinModules::GetModule(context, specifier).ToLocal(&module)) {
            return module;
        }
    } catch (tns::NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (JsError& e) {
        e.ThrowToV8(isolate);
    } catch (Terminated& e) {
        e.ThrowToV8(isolate);
    }
    if (!tc.HasCaught()) {
        isolate->ThrowException(v8::Exception::Error(tns::ArgConverter::ConvertToV8String(
            isolate, tns::NsBuiltinModules::NotFoundMessage(specifier))));
    }
    // Throwing happens under `tc`, so the exception only reaches the caller
    // through the rethrow.
    tc.ReThrow();
    return v8::MaybeLocal<v8::Module>();
}

v8::MaybeLocal<v8::Value> RequireFileForImport(v8::Local<v8::Context> context,
                                               const std::string& path) {
    v8::Isolate* isolate = v8::Isolate::GetCurrent();
    tns::Runtime* runtime = tns::Runtime::TryGetRuntime(isolate);
    tns::ModuleInternal* modules = runtime != nullptr ? runtime->GetModuleInternal() : nullptr;
    if (modules == nullptr) {
        isolate->ThrowException(v8::Exception::Error(tns::ArgConverter::ConvertToV8String(
            isolate, "Cannot load " + path + ": this isolate has no module loader")));
        return v8::MaybeLocal<v8::Value>();
    }
    return modules->RequireFileForImport(context, path);
}

bool InstallCreateRequireBinding(v8::Local<v8::Context> context, v8::Local<v8::Object> binding) {
    return tns::ModuleInternal::InstallCreateRequireBinding(context, binding);
}

IsolateStateBag* StateBag(v8::Isolate* isolate) {
    tns::Runtime* runtime = tns::Runtime::TryGetRuntime(isolate);
    return runtime != nullptr ? runtime->GetStateBag() : nullptr;
}

}  // namespace nativescript::common::platform

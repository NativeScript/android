// The platform functions of the shared core (ns/Platform.h and the other
// headers that declare a `platform` namespace). The HTTP loader's
// (ReadHttpLoaderConfig, HttpTransport) are in HttpLoader.cpp, next to the
// transport, and the module URL parsers (ParseModuleUrl, BlobStoreUrl) in
// ModuleUrl.cpp, next to this runtime's ada.

#include "RuntimeCommonPlatform.h"

#include <dlfcn.h>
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
#include "CrashBreadcrumbs.h"
#include "HttpLoader.h"
#include "ManualInstrumentation.h"
#include "ModuleUrl.h"
#include "NativeScriptAssert.h"
#include "NativeScriptException.h"
#include "NativeScriptPlatform.h"
#include "NsBuiltinModules.h"
#include "Runtime.h"
#include "TraceLog.h"
#include "napi/NapiModules.h"
#include "ada/ada.h"
#include "ns/AppFiles.h"
#include "ns/IsolateState.h"
#include "ns/JsError.h"
#include "ns/LoaderConfig.h"
#include "ns/Loop.h"
#include "ns/Platform.h"
#include "ns/RuntimeAccess.h"
#include "ns/Thread.h"
#include "ns/native/Library.h"

namespace {

// Published once, before the main runtime's isolate exists, and never
// replaced: every runtime in the process loads with the same configuration.
std::shared_ptr<const nativescript::common::LoaderConfig> g_loaderConfig;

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

// LoaderConfig::moduleRunScope. The frame's name is built only for a run
// long enough to be logged.
void RunInModuleScope(const char* name, void (*body)(void*), void* data) {
    tns::CrashBreadcrumbs::ModuleScope breadcrumb(name);
    tns::instrumentation::Frame frame;
    body(data);
    if (frame.check()) {
        frame.log(std::string("LoadModule ") + name);
    }
}

}  // namespace

namespace tns {

void InitLoaderConfig(std::string appRoot, std::string codeCacheDir,
                      bool enforceImportAttributes, bool appSchemeOrigins,
                      std::vector<std::pair<std::string, std::string>> appRootAliases) {
    static std::once_flag once;
    std::call_once(once, [&appRoot, &codeCacheDir, enforceImportAttributes, appSchemeOrigins,
                          &appRootAliases] {
        nativescript::common::LoaderConfig config;
        config.appRoot = std::move(appRoot);
        config.appRootAliases = std::move(appRootAliases);
        if (!appSchemeOrigins) {
            config.appRootOrigin = "file://" + config.appRoot;
            config.legacyOrigins = true;
        }
        config.virtualFileRoots = {"/app", "/android_asset/app"};
        config.globalModuleRoots = {config.appRoot + "/tns_modules",
                                    config.appRoot + "/tns_modules/tns-core-modules"};
        config.nativeLibraryScheme = "system_lib://";
        config.nativeAddonExtensions = {".so"};
        config.commonJsThisHasExtends = true;
        config.moduleRunScope = RunInModuleScope;
        config.isDebug = IsDebuggable();
        config.codeCacheEnabled = Constants::V8_CACHE_COMPILED_CODE && !config.isDebug;
        config.codeCacheDir = std::move(codeCacheDir);
        config.v8Flags = Constants::V8_STARTUP_FLAGS;
        config.enforceImportAttributes = enforceImportAttributes;
        g_loaderConfig =
            std::make_shared<const nativescript::common::LoaderConfig>(std::move(config));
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

void* LoadNativeLibrary(const std::string& name, std::string* error) {
    // By name first: the linker finds a library that is uncompressed inside the
    // APK, and one the app already loaded, whatever folder it came from.
    void* handle = dlopen(name.c_str(), RTLD_NOW);
    if (handle != nullptr) {
        return handle;
    }
    const char* reason = dlerror();
    *error = reason != nullptr ? reason : "unknown error";
    // For a linker that was not told about the app's folder.
    const std::string path = Constants::NATIVE_LIBRARY_PATH + name;
    if (access(path.c_str(), R_OK) != 0) {
        return nullptr;
    }
    handle = dlopen(path.c_str(), RTLD_NOW);
    if (handle == nullptr && (reason = dlerror()) != nullptr) {
        *error = reason;
    }
    return handle;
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

namespace {

void CallNsMain(const v8::FunctionCallbackInfo<v8::Value>& info) {
    auto nsMain = reinterpret_cast<v8::FunctionCallback>(
        info.Data().As<v8::External>()->Value(v8::kExternalPointerTypeTagDefault));
    nsMain(info);
}

v8::MaybeLocal<v8::Value> ThrowAddonError(v8::Isolate* isolate, const std::string& message) {
    isolate->ThrowException(
        v8::Exception::Error(tns::ArgConverter::ConvertToV8String(isolate, message)));
    return v8::MaybeLocal<v8::Value>();
}

// A `.so` file, or a library named after nativeLibraryScheme, which dlopen
// looks up on the system library path.
v8::MaybeLocal<v8::Value> LoadNativeLibrary(v8::Local<v8::Context> context,
                                            const std::string& path,
                                            v8::Local<v8::Object> module) {
    v8::Isolate* isolate = v8::Isolate::GetCurrent();

    // Registrations from libraries this loader did not dlopen (statically
    // linked addons whose constructors ran at app start) must not be
    // attributed to the library loaded here.
    tns::NapiModules::ClaimPendingModule();

    void* handle = dlopen(path.c_str(), RTLD_LAZY);
    if (handle == nullptr) {
        const char* error = dlerror();
        return ThrowAddonError(isolate, error != nullptr ? error : "dlopen failed for " + path);
    }

    // A library whose constructors registered a Node-API module is a Node-API
    // addon, whose exports come from the addon registry (Node's dlopen
    // consumes `modpending` the same way). One carrying the NAPI_MODULE /
    // node-addon-api registration symbol instead is initialized through it,
    // which is also what a second dlopen of a loaded addon takes, since
    // constructors run on the first load only. NSMain is the protocol of
    // plain native modules.
    const std::string napiModuleName = tns::NapiModules::ClaimPendingModule();
    void* napiInitSymbol =
        napiModuleName.empty() ? dlsym(handle, "napi_register_module_v1") : nullptr;
    if (!napiModuleName.empty() || napiInitSymbol != nullptr) {
        v8::Local<v8::Object> exports;
        const bool initialized =
            napiModuleName.empty()
                ? tns::NapiModules::InitAddonFromSymbol(context, napiInitSymbol, path)
                      .ToLocal(&exports)
                : tns::NapiModules::GetExports(context, napiModuleName).ToLocal(&exports);
        return initialized ? v8::MaybeLocal<v8::Value>(exports) : v8::MaybeLocal<v8::Value>();
    }

    void* nsMain = dlsym(handle, "NSMain");
    if (nsMain == nullptr) {
        return ThrowAddonError(isolate, "Cannot find 'NSMain' in " + path);
    }
    v8::Local<v8::Function> main;
    if (!v8::Function::New(context, CallNsMain,
                           v8::External::New(isolate, nsMain, v8::kExternalPointerTypeTagDefault))
             .ToLocal(&main)) {
        return v8::MaybeLocal<v8::Value>();
    }

    auto key = [isolate](const char* name) {
        return tns::ArgConverter::ConvertToV8String(isolate, name);
    };
    v8::Local<v8::Value> exports;
    v8::Local<v8::Value> require;
    v8::Local<v8::Value> extendsFunction;
    if (!module->Get(context, key("exports")).ToLocal(&exports) ||
        !module->Get(context, key("require")).ToLocal(&require) ||
        !context->Global()->Get(context, key("__extends")).ToLocal(&extendsFunction)) {
        return v8::MaybeLocal<v8::Value>();
    }
    const size_t lastSlash = path.find_last_of('/');
    const std::string dir = lastSlash == std::string::npos ? "."
                            : lastSlash == 0                ? "/"
                                                            : path.substr(0, lastSlash);
    v8::Local<v8::Object> receiver = v8::Object::New(isolate);
    if (receiver->Set(context, key("__extends"), extendsFunction).IsNothing()) {
        return v8::MaybeLocal<v8::Value>();
    }
    // NSMain reads its arguments by index, in this order, not Node's.
    v8::Local<v8::Value> args[] = {module, exports, require,
                                   tns::ArgConverter::ConvertToV8String(isolate, path),
                                   tns::ArgConverter::ConvertToV8String(isolate, dir)};
    if (main->Call(context, receiver, 5, args).IsEmpty()) {
        return v8::MaybeLocal<v8::Value>();
    }
    return module->Get(context, key("exports"));
}

}  // namespace

std::optional<v8::MaybeLocal<v8::Value>> RequireNativeAddon(v8::Local<v8::Context> context,
                                                            const std::string& request,
                                                            v8::Local<v8::Object> module) {
    v8::Isolate* isolate = v8::Isolate::GetCurrent();
    try {
        if (!module.IsEmpty()) {
            return LoadNativeLibrary(context, request, module);
        }
        if (!tns::NapiModules::IsRegistered(request)) {
            return std::nullopt;
        }
        v8::Local<v8::Object> exports;
        if (tns::NapiModules::GetExports(context, request).ToLocal(&exports)) {
            return v8::MaybeLocal<v8::Value>(exports);
        }
    } catch (tns::NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (JsError& e) {
        e.ThrowToV8(isolate);
    } catch (Terminated& e) {
        e.ThrowToV8(isolate);
    }
    return v8::MaybeLocal<v8::Value>();
}

IsolateStateBag* StateBag(v8::Isolate* isolate) {
    tns::Runtime* runtime = tns::Runtime::TryGetRuntime(isolate);
    return runtime != nullptr ? runtime->GetStateBag() : nullptr;
}

}  // namespace nativescript::common::platform

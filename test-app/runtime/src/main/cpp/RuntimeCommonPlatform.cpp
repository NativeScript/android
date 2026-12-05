// The platform functions of the shared core (ns/Platform.h). The HTTP loader's
// (ReadHttpLoaderConfig, HttpTransport) are in HttpLoader.cpp, next to the
// transport.

#include <string>
#include <string_view>

#include "ModuleUrl.h"
#include "NativeScriptAssert.h"
#include "TraceLog.h"
#include "ns/Platform.h"

namespace nativescript::common::platform {

namespace {

tns::LogCategory ToLogCategory(TraceCategory category) {
    return category == TraceCategory::kFetch ? tns::LogCategory::Fetch : tns::LogCategory::Esm;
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

}  // namespace nativescript::common::platform

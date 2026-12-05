#ifndef RUNTIME_COMMON_PLATFORM_H_
#define RUNTIME_COMMON_PLATFORM_H_

#include <string>

namespace tns {

// Fills what nativescript::common::platform::Loader() returns. Only the first
// call takes effect: it must come from the main runtime's thread before its
// isolate exists, because it reads the debug flag over JNI and the core reads
// the config from threads that cannot attach to the JVM.
void InitLoaderConfig(std::string appRoot);

}  // namespace tns

#endif  // RUNTIME_COMMON_PLATFORM_H_

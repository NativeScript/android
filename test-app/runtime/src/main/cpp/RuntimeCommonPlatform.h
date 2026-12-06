#ifndef RUNTIME_COMMON_PLATFORM_H_
#define RUNTIME_COMMON_PLATFORM_H_

#include <string>
#include <utility>
#include <vector>

namespace tns {

// Publishes the snapshot nativescript::common::platform::LoaderSnapshot()
// returns. Only the first call takes effect: it must come from the main
// runtime's thread before its isolate exists, because it reads the debug flag
// over JNI and the config is read from threads that cannot attach to the JVM.
void InitLoaderConfig(std::string appRoot, std::string codeCacheDir,
                      bool enforceImportAttributes, bool appSchemeOrigins,
                      std::vector<std::pair<std::string, std::string>> appRootAliases);

// Held by LiveSync while it rewrites app files; platform::ReadFile waits for
// it, so a read never sees a half-written file. One lock for the process,
// because every runtime reads the same files. No-ops outside debug builds.
void LockAppFilesForLiveSync();
void UnlockAppFilesForLiveSync();

}  // namespace tns

#endif  // RUNTIME_COMMON_PLATFORM_H_

#ifndef HEAPGROWTH_H_
#define HEAPGROWTH_H_

#include <cstddef>

namespace v8 {
class Isolate;
}

namespace tns::heap_growth {

// android.heapGrowth from the app's package.json.
struct Settings {
    bool enabled = true;
    double reserveFraction = 0.25;
    // 0 lets the device decide.
    size_t maxOldGenerationSizeBytes = 0;
};

/*
 * ActivityManager.MemoryInfo.threshold, 0 when Java could not read it. Set
 * once from a background thread; until then the limit does not grow.
 */
void SetLowMemoryThreshold(size_t bytes);

struct SystemMemory {
    size_t total = 0;
    // The lower of MemAvailable and MemFree + Cached; the latter alone on
    // kernels without MemAvailable.
    size_t available = 0;
};

/*
 * Reads /proc/meminfo with no heap allocation, so it can run inside a GC.
 * False when the file cannot be read or parsed.
 */
bool ReadSystemMemory(SystemMemory& out);

// This process's resident set from /proc/self/statm; 0 when unreadable.
size_t ReadResidentBytes();

/*
 * Arms limit growth on the main isolate. Call once, on the isolate's thread,
 * before anything runs in it. Does nothing when settings.enabled is false.
 * V8 runs only the most recently added near-heap-limit callback, so while an
 * attached debugger has the inspector's own callback registered, this one is
 * shadowed.
 */
void Install(v8::Isolate* isolate, const Settings& settings);

}  // namespace tns::heap_growth

#endif  // HEAPGROWTH_H_

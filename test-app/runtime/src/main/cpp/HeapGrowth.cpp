#include "HeapGrowth.h"

#include <android/log.h>
#include <fcntl.h>
#include <unistd.h>

#include <algorithm>
#include <atomic>
#include <cerrno>
#include <cstdlib>
#include <cstring>
#include <limits>

#include "HeapGrowthPolicy.h"
#include "v8.h"

namespace tns::heap_growth {

namespace {

constexpr const char* kLogTag = "TNS.Native";
constexpr size_t kMB = 1024 * 1024;

/*
 * What V8 can grant regardless of memory. With pointer compression the heap
 * lives in one cage, shared by every isolate in the process; V8 clamps any
 * larger answer to it but still counts the call as a successful grow. Without
 * a cage (32-bit ABIs) nothing in V8 stops the limit outgrowing the process's
 * address space, which the heap shares with ART and every native library.
 */
constexpr size_t kAllocatorCeiling =
#ifdef V8_COMPRESS_POINTERS
    v8::internal::kPtrComprCageReservationSize;
#else
    std::numeric_limits<size_t>::max() / 2 + 1;
#endif

// Written once on the main isolate's thread before the callback is armed, and
// only read afterwards from GCs on that same isolate.
Settings g_settings;

constexpr size_t kThresholdNotRead = std::numeric_limits<size_t>::max();
std::atomic<size_t> g_lowMemoryThreshold{kThresholdNotRead};

// Reads a small /proc file into buffer, NUL-terminated. Returns its length, or
// -1 on failure.
ssize_t ReadProcFile(const char* path, char* buffer, size_t size) {
    int fd;
    do {
        fd = open(path, O_RDONLY | O_CLOEXEC);
    } while (fd < 0 && errno == EINTR);
    if (fd < 0) {
        return -1;
    }
    size_t length = 0;
    while (length + 1 < size) {
        ssize_t n = read(fd, buffer + length, size - 1 - length);
        if (n < 0 && errno == EINTR) {
            continue;
        }
        if (n <= 0) {
            break;
        }
        length += static_cast<size_t>(n);
    }
    close(fd);
    buffer[length] = '\0';
    return length > 0 ? static_cast<ssize_t>(length) : -1;
}

// The kB value of a /proc/meminfo field, matched at the start of a line so
// "Cached:" does not match "SwapCached:".
bool FindMeminfoKb(const char* text, const char* field, size_t& kb) {
    const size_t fieldLength = strlen(field);
    for (const char* line = text; line != nullptr && *line != '\0';) {
        if (strncmp(line, field, fieldLength) == 0) {
            char* end = nullptr;
            unsigned long long value = strtoull(line + fieldLength, &end, 10);
            if (end == line + fieldLength) {
                return false;
            }
            kb = static_cast<size_t>(value);
            return true;
        }
        line = strchr(line, '\n');
        if (line != nullptr) {
            line++;
        }
    }
    return false;
}

size_t KbToBytes(size_t kb) {
    return kb > std::numeric_limits<size_t>::max() / 1024 ? std::numeric_limits<size_t>::max()
                                                          : kb * 1024;
}

size_t OnNearHeapLimit(void*, size_t currentHeapLimit, size_t) {
    SystemMemory memory;
    if (!ReadSystemMemory(memory)) {
        __android_log_print(ANDROID_LOG_WARN, kLogTag,
                            "heapGrowth: not raising the JS heap limit (%zu MB): system memory "
                            "is unreadable",
                            currentHeapLimit / kMB);
        return currentHeapLimit;
    }

    const size_t threshold = g_lowMemoryThreshold.load(std::memory_order_relaxed);
    if (threshold == kThresholdNotRead) {
        __android_log_print(ANDROID_LOG_WARN, kLogTag,
                            "heapGrowth: not raising the JS heap limit (%zu MB): the system's "
                            "low-memory threshold has not been read yet",
                            currentHeapLimit / kMB);
        return currentHeapLimit;
    }
    const size_t available = memory.available > threshold ? memory.available - threshold : 0;
    const size_t footprint = ReadResidentBytes();

    size_t ceiling = kAllocatorCeiling;
    if (g_settings.maxOldGenerationSizeBytes > 0) {
        ceiling = std::min(ceiling, g_settings.maxOldGenerationSizeBytes);
    }

    const size_t next = NextHeapLimit({currentHeapLimit, footprint, available, memory.total,
                                       g_settings.reserveFraction, ceiling});

    if (next > currentHeapLimit) {
        __android_log_print(ANDROID_LOG_WARN, kLogTag,
                            "heapGrowth: raised the JS heap limit from %zu MB to %zu MB "
                            "(resident %zu MB, available above the low-memory threshold %zu MB)",
                            currentHeapLimit / kMB, next / kMB, footprint / kMB,
                            available / kMB);
    } else {
        __android_log_print(ANDROID_LOG_WARN, kLogTag,
                            "heapGrowth: not raising the JS heap limit (%zu MB): resident %zu MB, "
                            "available above the low-memory threshold %zu MB, ceiling %zu MB",
                            currentHeapLimit / kMB, footprint / kMB, available / kMB,
                            ceiling / kMB);
    }
    return next;
}

}  // namespace

bool ReadSystemMemory(SystemMemory& out) {
    // /proc/meminfo is about 1.5 KB; newer kernels keep adding fields.
    char buffer[8192];
    if (ReadProcFile("/proc/meminfo", buffer, sizeof(buffer)) < 0) {
        return false;
    }
    size_t totalKb = 0;
    size_t freeKb = 0;
    size_t cachedKb = 0;
    if (!FindMeminfoKb(buffer, "MemTotal:", totalKb) ||
        !FindMeminfoKb(buffer, "MemFree:", freeKb) ||
        !FindMeminfoKb(buffer, "Cached:", cachedKb)) {
        return false;
    }
    // MemFree + Cached is what ActivityManager.MemoryInfo.availMem reports, and
    // what its threshold is measured against. Cached also counts shared memory
    // that cannot be reclaimed, so MemAvailable (kernel 3.14+) wins when lower.
    size_t availableKb = freeKb + cachedKb;
    size_t memAvailableKb = 0;
    if (FindMeminfoKb(buffer, "MemAvailable:", memAvailableKb)) {
        availableKb = std::min(availableKb, memAvailableKb);
    }
    out.total = KbToBytes(totalKb);
    out.available = KbToBytes(availableKb);
    return true;
}

size_t ReadResidentBytes() {
    char buffer[256];
    if (ReadProcFile("/proc/self/statm", buffer, sizeof(buffer)) < 0) {
        return 0;
    }
    // "size resident shared text lib data dt", in pages.
    char* end = nullptr;
    strtoull(buffer, &end, 10);
    if (end == buffer) {
        return 0;
    }
    const char* residentStart = end;
    unsigned long long residentPages = strtoull(residentStart, &end, 10);
    if (end == residentStart) {
        return 0;
    }
    long pageSize = sysconf(_SC_PAGESIZE);
    if (pageSize <= 0) {
        return 0;
    }
    return static_cast<size_t>(residentPages) * static_cast<size_t>(pageSize);
}

void SetLowMemoryThreshold(size_t bytes) {
    // Never the "not read" marker, even for an absurd value.
    g_lowMemoryThreshold.store(std::min(bytes, kThresholdNotRead - 1), std::memory_order_relaxed);
}

void Install(v8::Isolate* isolate, const Settings& settings) {
    if (!settings.enabled) {
        return;
    }
    g_settings = settings;
    isolate->AddNearHeapLimitCallback(OnNearHeapLimit, nullptr);
    // Once the heap has shrunk back below half the initial limit, the limit
    // returns to it, so one spike does not keep the isolate permanently large.
    isolate->AutomaticallyRestoreInitialHeapLimit(0.5);
}

}  // namespace tns::heap_growth

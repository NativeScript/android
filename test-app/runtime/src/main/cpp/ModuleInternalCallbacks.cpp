// ModuleInternalCallbacks.cpp
#include "ModuleInternalCallbacks.h"

#include <pthread.h>
#include <unistd.h>
#include <sys/stat.h>
#include <v8.h>
#include <v8-external-memory-accounter.h>

#include <algorithm>
#include <atomic>
#include <cerrno>
#include <chrono>
#include <condition_variable>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <functional>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <thread>
#include <time.h>
#include <vector>

#include "ArgConverter.h"
#include "EventLoop.h"
#include "ExactUtf8.h"
#include "HttpLoader.h"
#include "JEnv.h"
#include "ModuleInternal.h"
#include "ModuleUrl.h"
#include "NativeScriptAssert.h"
#include "NativeScriptException.h"
#include "NativeScriptPlatform.h"
#include "NsBuiltinModules.h"
#include "Runtime.h"
#include "RuntimeState.h"
#include "TraceLog.h"
#include "robin_hood.h"
#include "ns/AppFiles.h"
#include "ns/Platform.h"
#include "ns/JsError.h"
#include "ns/LoaderConfig.h"
#include "ns/V8Flags.h"
#include "ns/loader/CodeCache.h"
#include "ns/loader/CodeCacheQueue.h"
#include "ns/loader/FileCompile.h"
#include "ns/loader/LoaderState.h"
#include "ns/loader/ModuleIdentity.h"
#include "ns/loader/ModuleRegistry.h"
#include "ns/loader/Resolver.h"

using namespace v8;
using namespace std;
using namespace tns;
using nativescript::common::loader::HasUrlScheme;
using nativescript::common::loader::IsHttpRegistryKey;
using nativescript::common::loader::KeyPath;
namespace loader = nativescript::common::loader;
namespace platform = nativescript::common::platform;
using nativescript::common::loader::ModuleResolution;
using nativescript::common::loader::UnresolvedModuleMessage;

namespace tns {

// ─────────────────────────────────────────────────────────────
// Small string helpers (kept file-local — used everywhere below).

static inline bool StartsWith(const std::string& s, const char* prefix) {
  size_t n = strlen(prefix);
  return s.size() >= n && s.compare(0, n, prefix) == 0;
}

static inline bool EndsWith(const std::string& value, const std::string& suffix) {
  if (suffix.size() > value.size()) return false;
  return std::equal(suffix.rbegin(), suffix.rend(), value.rbegin());
}

static inline v8::Local<v8::String> ToV8String(v8::Isolate* isolate, const char* str) {
  return ArgConverter::ConvertToV8String(isolate,
                                         str ? std::string(str) : std::string());
}

static inline v8::Local<v8::String> ToV8String(v8::Isolate* isolate,
                                               const std::string& str) {
  return ArgConverter::ConvertToV8String(isolate, str);
}

// Filesystem: `path` names an existing regular file.
static bool IsFile(const std::string& path) {
  struct stat st;
  if (stat(path.c_str(), &st) != 0) {
    return false;
  }
  return (st.st_mode & S_IFMT) == S_IFREG;
}

// The path of a file module's registry key: empty for a key that names no file
// (http(s), blob:, builtins).
static std::string FileKeyPath(const std::string& key) {
  if (HasUrlScheme(key) || IsHttpRegistryKey(key)) return std::string();
  return std::string(KeyPath(key));
}

// Forward declarations for helpers referenced before their definitions.
static const char* ModuleStatusToString(v8::Module::Status status);
static void KillAsyncGraphLoadsForIsolate(v8::Isolate* isolate);
static void DrainStreamedCompilesForIsolate(v8::Isolate* isolate);
static v8::MaybeLocal<v8::Module> CompileJsonTextAsEsModule(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    const std::string& jsonText, const std::string& registryAbsPath,
    const std::string& filePath, const std::string& displayUrl);
static void RejectAndClearInvalidatedModuleState(v8::Isolate* isolate,
                                                 v8::Local<v8::Context> context,
                                                 const std::string& registryKey);

namespace {
struct AsyncGraphLoad;

// ─────────────────────────────────────────────────────────────
// Off-thread compile of large HTTP module bodies
//
// ScriptStreamingTask::Run() works on the isolate's heap from another thread
// (it opens a LocalIsolate), so the isolate must outlive every Run() and a
// task that has run must be destroyed before the isolate is disposed. Hence:
//   - StreamedModuleCompile (StreamedSource + task) is owned by the isolate's
//     ModuleLoaderState and created, finalized and destroyed under the
//     isolate's Locker only;
//   - background threads hold a StreamTicket, which never owns V8 state;
//   - StreamCompileGate counts Run() calls in flight; teardown closes it and
//     waits for zero before the event loop stops and the state is destroyed.

// The whole body in one chunk. Feed() and the GetMoreData() calls Run() makes
// happen on the same thread, Feed() first. V8 takes ownership of the chunk
// and delete[]s it.
class BodySourceStream : public v8::ScriptCompiler::ExternalSourceStream {
 public:
  void Feed(std::unique_ptr<uint8_t[]> chunk, size_t length) {
    chunk_ = std::move(chunk);
    length_ = length;
  }

  size_t GetMoreData(const uint8_t** src) override {
    if (chunk_ == nullptr) return 0;
    *src = chunk_.release();
    return length_;
  }

 private:
  std::unique_ptr<uint8_t[]> chunk_;
  size_t length_ = 0;
};

class StreamCompileGate {
 public:
  // False once closed: no Run() may start after teardown began.
  bool TryEnter() {
    std::lock_guard<std::mutex> lock(mutex_);
    if (closed_) return false;
    inFlight_++;
    return true;
  }

  // A job queued before teardown began still holds the gate; once closed, its
  // read and compile are wasted work the drain would wait for.
  bool IsClosed() {
    std::lock_guard<std::mutex> lock(mutex_);
    return closed_;
  }

  void Leave() {
    std::lock_guard<std::mutex> lock(mutex_);
    if (--inFlight_ == 0) {
      cv_.notify_all();
    }
  }

  // Under the isolate's Locker. A Run() that needs a GC parks until the
  // isolate's thread performs it (CollectionBarrier::AwaitCollectionBackground),
  // and the waiting thread is not parked itself, so a plain wait could
  // deadlock: `serviceGcRequests` runs between short waits to let that GC
  // happen. True when a Run() was in flight.
  bool CloseAndDrain(const std::function<void()>& serviceGcRequests) {
    std::unique_lock<std::mutex> lock(mutex_);
    closed_ = true;
    const bool waited = inFlight_ > 0;
    while (inFlight_ > 0) {
      if (cv_.wait_for(lock, std::chrono::milliseconds(2),
                       [this] { return inFlight_ == 0; })) {
        break;
      }
      lock.unlock();
      serviceGcRequests();
      lock.lock();
    }
    return waited;
  }

 private:
  std::mutex mutex_;
  std::condition_variable cv_;
  int inFlight_ = 0;
  bool closed_ = false;
};

// The background threads' view of one streamed compile. `stream` and `task`
// are owned by the isolate-side StreamedModuleCompile and may be used only
// between a successful gate->TryEnter() and the matching Leave(). `ran` and
// `ascii` are written before the completion task is posted and read after it
// runs.
struct StreamTicket {
  uint64_t id = 0;
  std::shared_ptr<StreamCompileGate> gate;
  BodySourceStream* stream = nullptr;
  v8::ScriptCompiler::ScriptStreamingTask* task = nullptr;
  bool ran = false;
  bool ascii = false;
};

struct StreamedModuleCompile {
  // Declared before `task`, which points into it.
  std::unique_ptr<v8::ScriptCompiler::StreamedSource> source;
  std::unique_ptr<v8::ScriptCompiler::ScriptStreamingTask> task;
};

// ── Off-thread load of large file modules ───────────────────────────────────
//
// An .mjs file of kStreamingCompileThresholdBytes or more (or, with a fresh
// code cache, kOffThreadCacheConsumeThresholdBytes) is read on a
// StreamCompilePool thread, which then either consumes that cache there or
// runs a streamed compile; the isolate thread only finalizes. The ownership
// rules above apply unchanged: FileModuleCompile holds the V8 tasks and
// belongs to the isolate's ModuleLoaderState, and the pool thread reaches it
// only between gate->TryEnter() and Leave().
struct FileModuleCompile {
  // Streamed compile, when the file has no fresh code cache. `stream` is
  // owned by `source`.
  BodySourceStream* stream = nullptr;
  // Declared before `streamTask`, which points into it.
  std::unique_ptr<v8::ScriptCompiler::StreamedSource> source;
  std::unique_ptr<v8::ScriptCompiler::ScriptStreamingTask> streamTask;
  // Cache consumption, created and run by the pool thread.
  std::unique_ptr<v8::ScriptCompiler::ConsumeCodeCacheTask> consumeTask;
};

// Bumped by the pool each time a file load posts its completion, so a
// synchronous wait can sleep until there is something to run.
class FileJobSignal {
 public:
  uint64_t Generation() {
    std::lock_guard<std::mutex> lock(mutex_);
    return generation_;
  }

  void Notify() {
    std::lock_guard<std::mutex> lock(mutex_);
    generation_++;
    cv_.notify_all();
  }

  void WaitForChange(uint64_t seen, std::chrono::milliseconds timeout) {
    std::unique_lock<std::mutex> lock(mutex_);
    cv_.wait_for(lock, timeout, [this, seen] { return generation_ != seen; });
  }

 private:
  std::mutex mutex_;
  std::condition_variable cv_;
  uint64_t generation_ = 0;
};

// One file module loading in the background. The pool thread fills the
// result fields and then posts the completion; the isolate thread reads them
// only after that completion ran or `ready` reads true.
struct FileModuleJob {
  enum class Mode { kStream, kConsume };
  uint64_t id = 0;
  v8::Isolate* isolate = nullptr;
  std::shared_ptr<StreamCompileGate> gate;
  std::shared_ptr<FileJobSignal> signal;
  Mode mode = Mode::kStream;
  // Read, reported (with `query`) and code-cached.
  std::string path;
  std::string key;
  std::string query;
  // The source's code cache as of the dispatch-time Stat; nullopt when caching
  // is off. kConsume: it was fresh at dispatch.
  std::optional<nativescript::common::loader::CodeCacheEntry> cache;
  // kConsume: the source still matched the dispatch-time Stat after `body` was
  // read, so `cache` describes `body`. V8 only checks a cache against the
  // source's length.
  bool cacheMatchesBody = false;
  // Valid between gate->TryEnter() and Leave() on the pool thread.
  FileModuleCompile* compile = nullptr;

  // Pool thread results.
  std::string body;
  bool readOk = false;
  bool ascii = false;
  // The stream or the cache consumption ran; without it the isolate thread
  // compiles `body` itself.
  bool ran = false;
  std::atomic<bool> ready{false};

  // Isolate thread only. Walks waiting on this module, each holding one
  // pendingFetches count for it. Strong: nothing else keeps a walk alive
  // while only file loads are outstanding.
  std::vector<std::shared_ptr<AsyncGraphLoad>> waiters;
  // The result has been compiled and registered, or dropped.
  bool finalized = false;
  // Removed from the registry (invalidated) while loading: the result is
  // dropped rather than registered.
  bool superseded = false;
};

// Which path each streamable body took, across all isolates. Read by the
// debug-only `ns:module` streamedCompileStats() diagnostic.
struct StreamedCompileCounters {
  std::atomic<uint64_t> finalized{0};      // background compile finalized
  std::atomic<uint64_t> discarded{0};      // background compile ran, key registered meanwhile
  std::atomic<uint64_t> fellBack{0};       // compiled on the JS thread instead
  std::atomic<int64_t> running{0};         // Run() calls in progress
  std::atomic<uint64_t> teardownWaits{0};  // isolate teardowns that waited out a Run()
};
static StreamedCompileCounters g_streamedCompileCounters;

// Set by NoteAppliedV8Flags before any isolate exists.
static bool g_eagerStreamedCompiles = false;
static size_t g_streamCompileStackBytes = 2 * 1024 * 1024;

// ─────────────────────────────────────────────────────────────
// Per-isolate module-loader state
//
// Why per-isolate (not process-global, not thread_local): v8::Global<T>
// handles are bound to the isolate that created them; reading their internal
// state from a different isolate is undefined behaviour. NS Workers each run
// a separate v8::Isolate on their own thread and, under HMR, may fetch the
// same URLs the main thread already loaded — a shared map would hand the
// worker isolate a Module the main isolate compiled, and V8's linker would
// read the cross-isolate export table and emit bogus errors like:
//   SyntaxError: The requested module 'X' does not provide an export named 'Y'
//
// The registry, the vocabulary and the require(esm) facades are the shared
// core's (ns/loader/ModuleRegistry.h, ns/loader/LoaderState.h); this state
// holds what only this runtime's loading machinery needs.
//
// Lifetime: the state lives in a RuntimeState slot, so it is destroyed with
// the runtime (Runtime::DestroyRuntime → RuntimeState::Clear), on the
// runtime's own thread while the isolate is still alive — which lets the
// v8::Global members Reset safely in their own destructors and leaves nothing
// to static/thread destructors, where a post-disposal Reset would crash.
// Access from the isolate's own thread only, per the slot contract.
struct ModuleLoaderState {
  // In-flight async graph walks; entries are weak so a finished load frees
  // itself. A pending background fetch completion can hold a load's
  // shared_ptr past teardown, so QuiesceModuleLoadsForIsolate must flag these
  // dead and Reset their context Globals while the isolate is still alive —
  // the slot destructor alone is not enough for them.
  std::vector<std::weak_ptr<AsyncGraphLoad>> asyncGraphLoads;

  // HTTP dynamic imports currently fetching/evaluating, for coalescing.
  robin_hood::unordered_set<std::string> modulesInFlight;

  // Dynamic HTTP import waiters: resolve to the module namespace.
  robin_hood::unordered_map<std::string,
                            std::vector<v8::Global<v8::Promise::Resolver>>>
      httpDynamicWaiters;

  // Holds the facade target across that facade's InstantiateModule and nothing
  // else — the facade's resolve callback is the only reader.
  v8::Global<v8::Module> pendingFacadeTarget;

  // Streamed compiles issued and not yet finalized or discarded, by ticket id.
  // QuiesceModuleLoadsForIsolate drains the gate before any of these die.
  std::shared_ptr<StreamCompileGate> streamGate =
      std::make_shared<StreamCompileGate>();
  robin_hood::unordered_map<uint64_t, std::unique_ptr<StreamedModuleCompile>>
      streamedCompiles;
  uint64_t nextStreamedCompileId = 1;

  // File modules loading in the background, by registry key, and their V8
  // tasks by job id. The tasks share the streaming gate's teardown drain.
  robin_hood::unordered_map<std::string, std::shared_ptr<FileModuleJob>> fileJobs;
  robin_hood::unordered_map<uint64_t, std::unique_ptr<FileModuleCompile>> fileCompiles;
  uint64_t nextFileJobId = 1;
  std::shared_ptr<FileJobSignal> fileJobSignal = std::make_shared<FileJobSignal>();
  // SyncModuleLoadScopes on the stack, and the continuations of walks that
  // started before the outermost one and whose file load or HTTP fetch landed
  // inside it. Those continue only once the outermost scope exits: their
  // completion may evaluate modules, which must not happen inside a
  // synchronous load. Walks started inside the scope (the graph being loaded,
  // or an import() its own evaluation awaits) are never parked.
  int syncLoadDepth = 0;
  uint64_t nextWalkSeq = 1;
  uint64_t parkWalksBefore = 0;
  std::vector<std::function<void()>> parkedWalks;

  // import() promises of file modules whose graph is still loading. Kept here
  // rather than in the walk's completion, which may be destroyed off-thread.
  robin_hood::unordered_map<uint64_t, v8::Global<v8::Promise::Resolver>> fileDynamicImports;
  uint64_t nextFileDynamicImportId = 1;
};

// This isolate's loader state, or null once loader::Quiesce ran — callers
// must bail, not recreate state.
ModuleLoaderState* ModuleLoaderStateFor(v8::Isolate* isolate) {
  if (isolate == nullptr || loader::IsClosing(isolate)) return nullptr;
  return RuntimeState::For<ModuleLoaderState>(isolate);
}

// Teardown only: the state past loader::Quiesce, so it can be drained.
ModuleLoaderState* ExistingModuleLoaderStateFor(v8::Isolate* isolate) {
  if (isolate == nullptr) return nullptr;
  return RuntimeState::For<ModuleLoaderState>(isolate);
}

// The single module request in the facade source, and the source itself. Both
// match Node's required_module_facade_source_string so the semantics (live
// bindings, enumerable re-exports, overridable __esModule) stay identical.
constexpr const char* kRequireFacadeSpecifier = "original";
constexpr const char* kRequireFacadeSource =
    "export * from 'original'; export { default } from 'original'; "
    "export const __esModule = true;";

// Resolves the facade's one request. Passed only to a facade's
// InstantiateModule, so the general resolver never sees 'original' and user
// code can never reach this slot.
v8::MaybeLocal<v8::Module> ResolveRequireFacadeTarget(
    v8::Local<v8::Context> context, v8::Local<v8::String> specifier,
    v8::Local<v8::FixedArray> /*import_assertions*/,
    v8::Local<v8::Module> /*referrer*/) {
  v8::Isolate* isolate = v8::Isolate::GetCurrent();
  auto* state = ModuleLoaderStateFor(isolate);
  v8::String::Utf8Value specUtf8(isolate, specifier);
  const std::string spec = *specUtf8 ? *specUtf8 : "";
  if (state == nullptr || state->pendingFacadeTarget.IsEmpty() ||
      spec != kRequireFacadeSpecifier) {
    DEBUG_WRITE_FORCE("FATAL: require(esm) facade resolve for '%s' with no pending target",
                      spec.c_str());
    isolate->ThrowException(v8::Exception::Error(ArgConverter::ConvertToV8String(
        isolate, "require(esm) facade could not be linked to its target module")));
    return v8::MaybeLocal<v8::Module>();
  }
  return v8::MaybeLocal<v8::Module>(state->pendingFacadeTarget.Get(isolate));
}
}  // namespace

v8::MaybeLocal<v8::Module> GetOrCreateRequireFacade(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    v8::Local<v8::Module> target, const std::string& targetCanonicalPath) {
  if (target.IsEmpty()) return v8::MaybeLocal<v8::Module>();
  auto* state = ModuleLoaderStateFor(isolate);
  if (state == nullptr) return v8::MaybeLocal<v8::Module>();

  v8::Local<v8::Module> cached = loader::FindRequireFacade(isolate, target);
  if (!cached.IsEmpty()) {
    return v8::MaybeLocal<v8::Module>(cached);
  }

  v8::EscapableHandleScope hs(isolate);
  const std::string facadeUrl = "ns:require-facade:" + targetCanonicalPath;

  v8::Local<v8::String> urlV8;
  if (!v8::String::NewFromUtf8(isolate, facadeUrl.c_str(), v8::NewStringType::kNormal)
           .ToLocal(&urlV8)) {
    return v8::MaybeLocal<v8::Module>();
  }
  v8::ScriptOrigin origin(urlV8, 0, 0, false, -1, v8::Local<v8::Value>(), false,
                          false, true /* is_module */);
  v8::ScriptCompiler::Source source(
      ArgConverter::ConvertToV8String(isolate, kRequireFacadeSource), origin);

  v8::TryCatch tc(isolate);
  v8::Local<v8::Module> facade;
  if (!v8::ScriptCompiler::CompileModule(isolate, &source).ToLocal(&facade)) {
    throw NativeScriptException(
        tc, "Cannot compile the require() facade for " + targetCanonicalPath);
  }

  bool linked = false;
  {
    // The slot must be clear again whichever way instantiation ends.
    struct PendingTargetScope {
      ModuleLoaderState* state;
      ~PendingTargetScope() { state->pendingFacadeTarget.Reset(); }
    } pendingScope{state};
    state->pendingFacadeTarget.Reset(isolate, target);
    linked = facade->InstantiateModule(context, &ResolveRequireFacadeTarget)
                 .FromMaybe(false);
  }
  if (!linked) {
    throw NativeScriptException(
        tc, "Cannot link the require() facade for " + targetCanonicalPath);
  }

  // Three re-export statements over an already-evaluated module: trivially
  // synchronous, so the strict policy's settled-promise requirement holds.
  ModuleEvaluationOptions evalOptions;
  evalOptions.policy = ModuleEvaluationPolicy::kSyncStrict;
  EvaluateModuleGraph(isolate, context, facade, facadeUrl, evalOptions);

  // The facade is deliberately absent from the registry: nothing resolves to
  // it by name, and its source has no import.meta or dynamic import, so no
  // host callback ever needs to find it.
  loader::AddRequireFacade(isolate, target, facade);

  return hs.Escape(facade);
}

// ─────────────────────────────────────────────────────────────
// AdoptThenable
//
// Turn any thenable value into a real v8::Promise. Promises returned by
// V8 itself (Module::Evaluate) are genuine and take the fast path;
// user-space thenables (e.g. Proxy'd Promises) fail v8::Value::IsPromise
// but adopting them via Promise::Resolver::New + Resolve preserves their
// state.
static v8::MaybeLocal<v8::Promise> AdoptThenable(v8::Isolate* isolate,
                                                 v8::Local<v8::Context> context,
                                                 v8::Local<v8::Value> value) {
  if (value.IsEmpty()) return v8::MaybeLocal<v8::Promise>();
  if (value->IsPromise()) return value.As<v8::Promise>();
  if (!value->IsObject()) return v8::MaybeLocal<v8::Promise>();

  v8::Local<v8::Value> thenVal;
  if (!value.As<v8::Object>()
           ->Get(context, ArgConverter::ConvertToV8String(isolate, "then"))
           .ToLocal(&thenVal) ||
      !thenVal->IsFunction()) {
    return v8::MaybeLocal<v8::Promise>();
  }

  v8::Local<v8::Promise::Resolver> adopter;
  if (!v8::Promise::Resolver::New(context).ToLocal(&adopter) ||
      adopter->Resolve(context, value).IsNothing()) {
    return v8::MaybeLocal<v8::Promise>();
  }
  return adopter->GetPromise();
}

// ─────────────────────────────────────────────────────────────
// Compile helpers

// "message (line L:C)" for a caught exception, or empty. The line/column are
// the part no caller can reconstruct from a failure code.
static std::string DescribeCaughtError(v8::Isolate* isolate,
                                       v8::Local<v8::Context> context,
                                       const v8::TryCatch& tc) {
  if (!tc.HasCaught()) return std::string();
  v8::Local<v8::Message> message = tc.Message();
  if (message.IsEmpty()) return std::string();
  v8::String::Utf8Value text(isolate, message->Get());
  std::string described = *text ? *text : "";
  int line = message->GetLineNumber(context).FromMaybe(0);
  if (line > 0) {
    described += " (line " + std::to_string(line) + ":" +
                 std::to_string(message->GetStartColumn()) + ")";
  }
  return described;
}

// Compile-only variant used inside ResolveModuleCallback. Compiles a
// v8::Module and registers it under urlStr but does NOT instantiate or
// evaluate. V8 is currently instantiating the importer and will handle
// instantiation of this dependency.
//
// On compile failure the exception is left PENDING, the same contract as
// ModuleInternal::CompileFileEsModule: it names the file, line and column,
// which nothing downstream can reconstruct. A caller that cannot let it
// propagate must consume it through its own TryCatch and route the text into
// its own failure channel — never drop it.
//
// `compile` produces the module for `origin`; it is not called when the key is
// already registered.
using ModuleCompileStep =
    std::function<v8::MaybeLocal<v8::Module>(const v8::ScriptOrigin& origin)>;

static v8::MaybeLocal<v8::Module> CompileAndRegisterModule(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    const std::string& urlStr, const ModuleCompileStep& compile) {
  v8::EscapableHandleScope hs(isolate);
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) {
    return v8::MaybeLocal<v8::Module>();
  }
  const std::string registryKey = loader::RegistryKeyFor(isolate, urlStr);

  // Checked before compiling: recompiling a key that is already registered
  // would mint a second module identity while importers hold the first.
  v8::Local<v8::Module> existing = loader::FindRegisteredModule(isolate, registryKey);
  if (!existing.IsEmpty()) {
    return hs.Escape(existing);
  }

  v8::Local<v8::String> urlV8;
  if (!v8::String::NewFromUtf8(isolate, urlStr.c_str(),
                               v8::NewStringType::kNormal)
           .ToLocal(&urlV8)) {
    return v8::MaybeLocal<v8::Module>();
  }
  v8::ScriptOrigin origin(urlV8, 0, 0, false, -1, v8::Local<v8::Value>(),
                          false, false, true /* is_module */);
  v8::Local<v8::Module> mod;
  {
    v8::TryCatch tcCompile(isolate);
    if (!compile(origin).ToLocal(&mod)) {
      TNS_DEBUG(Esm, "[http-esm][compile][fail] %s %s", urlStr.c_str(),
                     DescribeCaughtError(isolate, context, tcCompile).c_str());
      tcCompile.ReThrow();
      return v8::MaybeLocal<v8::Module>();
    }
  }
  loader::SetRegisteredModule(isolate, registryKey, mod);
  return hs.Escape(mod);
}

static v8::MaybeLocal<v8::Module> CompileModuleForResolveRegisterOnly(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    const std::string& code, const std::string& urlStr) {
  return CompileAndRegisterModule(
      isolate, context, urlStr,
      [isolate, &code](const v8::ScriptOrigin& origin) {
        v8::ScriptCompiler::Source src(
            ArgConverter::ConvertToV8String(isolate, code), origin);
        return v8::ScriptCompiler::CompileModule(isolate, &src);
      });
}

// A module body the isolate keeps as an external one-byte string. Valid only
// for pure-ASCII bodies: a one-byte string is Latin-1, which matches the
// UTF-8 bytes the streamed compile parsed only below 0x80. The bytes live
// outside the V8 heap, so they are charged as external memory for as long as
// the string holds them.
class OwnedAsciiSource : public v8::String::ExternalOneByteStringResource {
 public:
  OwnedAsciiSource(std::string body, v8::Isolate* isolate)
      : body_(std::move(body)), isolate_(isolate) {}
  const char* data() const override { return body_.data(); }
  size_t length() const override { return body_.size(); }

  // Under the isolate's Locker, with the string held by a handle: the
  // increase can run a collection before it returns.
  void Charge() {
    accounter_.Increase(isolate_, body_.size());
    charged_ = true;
  }

  // V8 calls this right before Dispose(), possibly on a GC worker thread or
  // during heap teardown; the decrease is a single atomic update.
  void Unaccount(v8::Isolate* isolate) override {
    if (charged_) {
      accounter_.Decrease(isolate, body_.size());
      charged_ = false;
    }
  }

 private:
  std::string body_;
  v8::Isolate* isolate_;
  v8::ExternalMemoryAccounter accounter_;
  bool charged_ = false;
};

// Finalizes a streamed compile whose ScriptStreamingTask::Run() has returned.
// `body` must be the exact bytes the stream was fed. The compile is discarded
// unfinalized when `urlStr` is registered already.
static v8::MaybeLocal<v8::Module> CompileStreamedModuleRegisterOnly(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    StreamedModuleCompile& streamed, std::string body, bool ascii,
    const std::string& urlStr) {
  bool finalized = false;
  v8::MaybeLocal<v8::Module> mod = CompileAndRegisterModule(
      isolate, context, urlStr,
      [isolate, context, &streamed, &body, ascii,
       &finalized](const v8::ScriptOrigin& origin) {
        finalized = true;
        v8::Local<v8::String> sourceText;
        if (ascii) {
          auto* resource = new OwnedAsciiSource(std::move(body), isolate);
          if (!v8::String::NewExternalOneByte(isolate, resource).ToLocal(&sourceText)) {
            delete resource;
            return v8::MaybeLocal<v8::Module>();
          }
          resource->Charge();
        } else {
          sourceText = ArgConverter::ConvertToV8String(isolate, body);
        }
        return v8::ScriptCompiler::CompileModule(context, streamed.source.get(),
                                                 sourceText, origin);
      });
  (finalized ? g_streamedCompileCounters.finalized
             : g_streamedCompileCounters.discarded)
      .fetch_add(1, std::memory_order_relaxed);
  return mod;
}

// Neutralize any in-flight async graph loads for `isolate`: their fetch
// completions check the dead flag before touching V8, and their context
// Globals are Reset here, while the isolate is still alive. Background compiles
// are waited out for the same reason. The rest of the loader state is
// destroyed with the isolate's RuntimeState.
void QuiesceModuleLoadsForIsolate(v8::Isolate* isolate) {
  loader::Quiesce(isolate);
  KillAsyncGraphLoadsForIsolate(isolate);
  DrainStreamedCompilesForIsolate(isolate);
}

// The registry key of the module or script whose origin is `origin`. A file's
// origin was written by ReportedModuleUrl and is read back as written, never
// as a URL from outside: under legacy origins a '#' or '%' in the path is part
// of the file name.
static std::string ReferrerKeyFromOrigin(v8::Isolate* isolate, const std::string& origin) {
  const std::optional<std::string> path =
      loader::OriginToPath(origin, loader::LoaderConfigFor(isolate));
  if (!path) return loader::RegistryKeyFor(isolate, origin);
  const size_t query = origin.find('?');
  return query == std::string::npos ? *path : *path + origin.substr(query);
}

v8::MaybeLocal<v8::Module> LoadHttpModuleForUrl(v8::Isolate* isolate,
                                                v8::Local<v8::Context> context,
                                                const std::string& requestedUrl) {
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) {
    return v8::MaybeLocal<v8::Module>();
  }
  const std::string registryKey = CanonicalizeNormalizedHttpUrlKey(requestedUrl);

  TNS_DEBUG(Esm, "[http-esm][load][begin] request=%s key=%s",
                 requestedUrl.c_str(), registryKey.c_str());

  if (loader::IsModuleRegistered(isolate, registryKey)) {
    v8::Local<v8::Module> existing = loader::FindRegisteredModule(isolate, registryKey);
    if (!existing.IsEmpty() && existing->GetStatus() != v8::Module::kErrored) {
      TNS_DEBUG(Esm, "[http-esm][load][cache-hit] key=%s", registryKey.c_str());
      return v8::MaybeLocal<v8::Module>(existing);
    }
    TNS_DEBUG(Esm, "[http-esm][load][drop-errored] key=%s", registryKey.c_str());
    RemoveModuleFromRegistry(isolate, registryKey);
  }

  // Reaching this point means the graph walk did not discover this URL, so the
  // module is about to be fetched synchronously, blocking the JS thread for a
  // whole round trip. That is an invariant violation, not a mode — always
  // visible, in every build, so it cannot hide behind a disabled trace
  // category. The fallback itself stays: correctness first, diagnosis loud.
  DEBUG_WRITE_FORCE(
      "NativeScript: module graph walk missed %s — falling back to a blocking "
      "synchronous fetch. This should not happen; please report it.",
      requestedUrl.c_str());

  ModuleFetchResult fetched;
  if (!HttpFetchModule(requestedUrl, fetched)) {
    TNS_DEBUG(Esm, "[http-esm][load][fetch-fail] request=%s key=%s status=%d",
                   requestedUrl.c_str(), registryKey.c_str(), fetched.status);
    // The classifier's reason names the URL and the cause (status, MIME or
    // transport); a generic message here would lose all of it. V8 requires an
    // exception whenever a resolve callback returns empty, so this is thrown
    // in every build.
    isolate->ThrowException(v8::Exception::Error(
        ArgConverter::ConvertToV8String(isolate, fetched.failureReason)));
    return v8::MaybeLocal<v8::Module>();
  }

  if (fetched.kind == ModuleResponseKind::kJson) {
    return CompileJsonTextAsEsModule(isolate, context, fetched.body, registryKey,
                                     std::string(), requestedUrl);
  }

  v8::Local<v8::Module> loaded;
  {
    v8::TryCatch tcCompile(isolate);
    if (!CompileModuleForResolveRegisterOnly(isolate, context, fetched.body,
                                             registryKey)
             .ToLocal(&loaded)) {
      TNS_DEBUG(Esm, "[http-esm][load][compile-fail] request=%s key=%s bytes=%zu",
                     requestedUrl.c_str(), registryKey.c_str(),
                     fetched.body.size());
      if (tcCompile.HasCaught()) {
        // The compile error names the module, line and column; replacing it
        // with a generic "compile failed" would strictly lose information.
        tcCompile.ReThrow();
      } else {
        std::string msg = "HTTP import compile failed: " + requestedUrl;
        isolate->ThrowException(v8::Exception::Error(
            ArgConverter::ConvertToV8String(isolate, msg)));
      }
      return v8::MaybeLocal<v8::Module>();
    }
  }

  TNS_DEBUG(Esm, "[http-esm][load][ok] request=%s key=%s type=%s bytes=%zu",
                 requestedUrl.c_str(), registryKey.c_str(),
                 fetched.contentType.c_str(), fetched.body.size());
  return loaded;
}

// Monotonic microseconds since some fixed epoch — matches iOS's
// CFAbsoluteTimeGetCurrent() semantic (used for internal timing only, never
// exposed to JS).
static uint64_t MonotonicUs() {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (uint64_t)ts.tv_sec * 1000000ull + (uint64_t)(ts.tv_nsec / 1000);
}

// ─────────────────────────────────────────────────────────────
// The module-graph walk
//
// See the contract comment in ModuleInternalCallbacks.h. Mechanically, per
// edge — local edges never leave the JS thread:
//
//   Enqueue(root)
//     → local: CompileFileEsModule + register under the canonical key
//     → http:  FetchModuleBodyAsync (background thread — see HttpLoader.cpp)
//              → JavaScript bodies of kStreamingCompileThresholdBytes or
//                more: parse + bytecode generation on a StreamCompilePool
//                thread (V8 streaming)
//              → back to the isolate's own event loop as a nestable v8 task
//              → CompileModuleForResolveRegisterOnly, or the streamed
//                compile's finalization (registers under the canonical URL
//                key — the exact entry the resolver looks up)
//     → GetModuleRequests() → loader::ResolveModuleSpecifier → Enqueue(…)
//     → when pendingFetches drains, onComplete fires on the JS thread.
//
// Thread discipline: `visited`, `pendingFetches`, `failed`, `completed` are
// touched ONLY on the isolate's JS thread (every fetch completion hops there
// first). Off-thread work is the I/O and ScriptStreamingTask::Run(). The one
// crossing signal is `dead`, an atomic set by isolate teardown so in-flight
// completions become no-ops instead of touching a disposed isolate.

namespace {
struct AsyncGraphLoad {
  v8::Isolate* isolate = nullptr;
  // Reset on the JS thread when the walk completes or teardown kills it: the
  // last reference to a load may drop on a transport or compile thread.
  v8::Global<v8::Context> context;
  std::string rootKey;                              // canonical registry key of the root
  robin_hood::unordered_set<std::string> visited;   // canonical keys (JS thread only)
  int pendingFetches = 0;                           // JS thread only
  int pendingHttpFetches = 0;                       // JS thread only; part of pendingFetches
  // Start order among this isolate's walks (ModuleLoaderState::parkedWalks).
  uint64_t seq = 0;
  bool failed = false;                              // JS thread only (root failure)
  bool completed = false;                           // JS thread only
  std::string failureMessage;
  size_t fetchedCount = 0;
  size_t compiledCount = 0;
  uint64_t startUs = 0;
  ModuleFetchDeadline fetchDeadline;
  std::atomic<bool> dead{false};                    // set by isolate teardown (any thread)
  std::function<void(bool ok, const std::string& errorMessage,
                     v8::Local<v8::Context> context)>
      onComplete;

  ~AsyncGraphLoad() {
    g_asyncGraphLoadsInFlightCounter().fetch_sub(1, std::memory_order_acq_rel);
  }

  static std::atomic<int>& g_asyncGraphLoadsInFlightCounter() {
    static std::atomic<int> counter{0};
    return counter;
  }
};

// Adapter so fetch completions ride the isolate's foreground task queue
// (EventLoop::PostV8Task) like any other v8 platform task.
class FetchCompletionTask : public v8::Task {
 public:
  explicit FetchCompletionTask(std::function<void()> fn) : fn_(std::move(fn)) {}
  void Run() override { fn_(); }

 private:
  std::function<void()> fn_;
};

// Registration and quiesce both run on the isolate's thread (the slot
// contract); background fetch completions only ever touch the AsyncGraphLoad
// they retain, never this list, so no lock is needed.
void RegisterAsyncGraphLoad(v8::Isolate* isolate,
                            const std::shared_ptr<AsyncGraphLoad>& load) {
  auto* state = ModuleLoaderStateFor(isolate);
  if (state == nullptr) return;
  auto& loads = state->asyncGraphLoads;
  // Prune expired entries opportunistically so the vector stays small.
  loads.erase(std::remove_if(loads.begin(), loads.end(),
                             [](const std::weak_ptr<AsyncGraphLoad>& w) {
                               return w.expired();
                             }),
              loads.end());
  loads.push_back(load);
}

// Smaller JavaScript bodies compile on the isolate thread: for them the round
// trip through a background thread costs more than the compile it moves.
constexpr size_t kStreamingCompileThresholdBytes = 32 * 1024;

// A file module with a fresh code cache moves off the isolate thread only from
// this size: deserializing costs ~1-2.5 ms/MB (~6 ms/MB minified) on the
// isolate thread, so below it the hop costs the walk more latency than the
// isolate thread saves.
constexpr size_t kOffThreadCacheConsumeThresholdBytes = 256 * 1024;

// Threads that run ScriptStreamingTask::Run(). The background parser checks
// for stack overflow against V8's --stack-size (984 KB on arm64) below the
// stack pointer at which Run() starts, so a thread with less stack than that
// overflows for real before the parser can report a RangeError. Bionic's
// default thread stack is just under 1 MB, hence dedicated threads sized from
// the applied --stack-size (g_streamCompileStackBytes). When such a thread
// cannot be started, the module compiles on the isolate thread instead. Run()
// needs no JNI, so the threads are not attached to the JVM.
class StreamCompilePool {
 public:
  static StreamCompilePool& Shared() {
    // Never destroyed: its threads wait on its members for the life of the
    // process.
    static StreamCompilePool* pool = new StreamCompilePool();
    return *pool;
  }

  // False when no thread could be started to run `job`, which is then
  // dropped without running.
  bool Post(std::function<void()> job) {
    {
      std::lock_guard<std::mutex> lock(mutex_);
      if (jobs_.size() >= idle_ && threads_ < maxThreads_ && StartThreadLocked()) {
        threads_++;
      }
      if (threads_ == 0) return false;
      jobs_.push_back(std::move(job));
    }
    cv_.notify_one();
    return true;
  }

 private:
  StreamCompilePool() {
    const unsigned cpus = std::thread::hardware_concurrency();
    maxThreads_ = std::clamp(cpus > 1 ? cpus - 1 : 1u, 1u, 4u);
  }

  bool StartThreadLocked() {
    pthread_attr_t attr;
    if (pthread_attr_init(&attr) != 0) return false;
    if (pthread_attr_setstacksize(&attr, g_streamCompileStackBytes) != 0) {
      pthread_attr_destroy(&attr);
      return false;
    }
    pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
    pthread_t thread;
    const bool started = pthread_create(&thread, &attr, &ThreadMain, this) == 0;
    pthread_attr_destroy(&attr);
    return started;
  }

  static void* ThreadMain(void* arg) {
    pthread_setname_np(pthread_self(), "ns-esm-compile");
    auto* pool = static_cast<StreamCompilePool*>(arg);
    for (;;) {
      std::function<void()> job;
      {
        std::unique_lock<std::mutex> lock(pool->mutex_);
        pool->idle_++;
        pool->cv_.wait(lock, [pool] { return !pool->jobs_.empty(); });
        pool->idle_--;
        job = std::move(pool->jobs_.front());
        pool->jobs_.pop_front();
      }
      job();
    }
    return nullptr;
  }

  std::mutex mutex_;
  std::condition_variable cv_;
  std::deque<std::function<void()>> jobs_;
  size_t idle_ = 0;
  unsigned threads_ = 0;
  unsigned maxThreads_ = 1;
};

// Isolate's Locker, at fetch issue. Null when V8 declines to stream; otherwise
// the compile is parked in the loader state, its stream empty until the
// transport feeds it.
std::shared_ptr<StreamTicket> BeginStreamedCompile(v8::Isolate* isolate,
                                                   ModuleLoaderState& state) {
  auto compile = std::make_unique<StreamedModuleCompile>();
  auto stream = std::make_unique<BodySourceStream>();
  BodySourceStream* streamPtr = stream.get();
  compile->source = std::make_unique<v8::ScriptCompiler::StreamedSource>(
      std::move(stream), v8::ScriptCompiler::StreamedSource::UTF8);
  // Streaming follows --lazy-streaming, not --lazy, so an app's --no-lazy has
  // to be passed explicitly.
  const auto options = g_eagerStreamedCompiles ? v8::ScriptCompiler::kEagerCompile
                                               : v8::ScriptCompiler::kNoCompileOptions;
  compile->task.reset(v8::ScriptCompiler::StartStreaming(
      isolate, compile->source.get(), v8::ScriptType::kModule, options));
  if (compile->task == nullptr) return nullptr;
  auto ticket = std::make_shared<StreamTicket>();
  ticket->id = state.nextStreamedCompileId++;
  ticket->gate = state.streamGate;
  ticket->stream = streamPtr;
  ticket->task = compile->task.get();
  state.streamedCompiles.emplace(ticket->id, std::move(compile));
  return ticket;
}

// The issuing isolate's compile for `ticket`, now owned by the caller.
// Isolate's Locker only.
std::unique_ptr<StreamedModuleCompile> TakeStreamedCompile(
    v8::Isolate* isolate, const StreamTicket* ticket) {
  auto* state = ticket != nullptr ? ModuleLoaderStateFor(isolate) : nullptr;
  if (state == nullptr) return nullptr;
  auto it = state->streamedCompiles.find(ticket->id);
  if (it == state->streamedCompiles.end()) return nullptr;
  std::unique_ptr<StreamedModuleCompile> compile = std::move(it->second);
  state->streamedCompiles.erase(it);
  return compile;
}

bool IsAscii(const std::string& bytes) {
  const unsigned char* p = reinterpret_cast<const unsigned char*>(bytes.data());
  const size_t n = bytes.size();
  size_t i = 0;
  for (; i + sizeof(uint64_t) <= n; i += sizeof(uint64_t)) {
    uint64_t word;
    memcpy(&word, p + i, sizeof(word));
    if (word & 0x8080808080808080ull) return false;
  }
  for (; i < n; i++) {
    if (p[i] & 0x80) return false;
  }
  return true;
}

bool IsStreamableBody(const ModuleFetchResult& result) {
  // The stream skips a leading UTF-8 BOM that the full source string would
  // keep, which would shift every position the finalized script reports.
  return result.ok && result.kind == ModuleResponseKind::kJavaScript &&
         result.body.size() >= kStreamingCompileThresholdBytes &&
         !StartsWith(result.body, "\xEF\xBB\xBF");
}

// Transport thread. Feeds `result` to the ticket's stream and runs the compile
// on the StreamCompilePool, which calls `postCompletion` once Run() has
// returned. Returns false, without running anything, when the body is not to
// be streamed; the caller then posts the completion itself.
bool DispatchStreamedCompile(const std::shared_ptr<AsyncGraphLoad>& load,
                             const std::shared_ptr<StreamTicket>& ticket,
                             const std::shared_ptr<ModuleFetchResult>& result,
                             std::function<void()> postCompletion) {
  if (!IsStreamableBody(*result)) return false;
  if (!ticket->gate->TryEnter()) return false;
  if (load->dead.load(std::memory_order_acquire)) {
    ticket->gate->Leave();
    return false;
  }
  const bool posted = StreamCompilePool::Shared().Post(
      [load = load, ticket = ticket, result = result,
       postCompletion = std::move(postCompletion)]() mutable {
        if (!load->dead.load(std::memory_order_acquire)) {
          const std::string& body = result->body;
          std::unique_ptr<uint8_t[]> chunk(new uint8_t[body.size()]);
          memcpy(chunk.get(), body.data(), body.size());
          ticket->ascii = IsAscii(body);
          ticket->stream->Feed(std::move(chunk), body.size());
          g_streamedCompileCounters.running.fetch_add(1, std::memory_order_relaxed);
          ticket->task->Run();
          g_streamedCompileCounters.running.fetch_sub(1, std::memory_order_relaxed);
          ticket->ran = true;
          // Posted before Leave(): teardown stops the event loop only after
          // the gate drains, so this post cannot be dropped off the isolate
          // thread.
          postCompletion();
        }
        // Released before Leave(): once the gate drains, teardown may drop the
        // runtime's own references, and the last one to the event loop must
        // not be released on this thread.
        postCompletion = nullptr;
        load.reset();
        result.reset();
        ticket->gate->Leave();
      });
  if (!posted) {
    ticket->gate->Leave();
    return false;
  }
  return true;
}
}  // namespace

void NoteAppliedV8Flags(const std::string& flags) {
  g_eagerStreamedCompiles = nativescript::common::V8FlagsDisableLazyCompile(flags);
  g_streamCompileStackBytes = nativescript::common::BackgroundCompileStackBytes(flags);
}

bool HasPendingAsyncModuleGraphWork() {
  return AsyncGraphLoad::g_asyncGraphLoadsInFlightCounter().load(
             std::memory_order_acquire) > 0;
}

// Isolate-teardown hook: mark every in-flight load owned by `isolate` dead
// (pending fetch completions become no-ops) and Reset their context Globals
// NOW, while the isolate is still alive — nothing may destroy a v8::Global
// after isolate disposal, and a pending background fetch completion can hold a
// load's shared_ptr past teardown, so the slot destructor alone cannot cover
// these. Called from QuiesceModuleLoadsForIsolate.
static void KillAsyncGraphLoadsForIsolate(v8::Isolate* isolate) {
  auto* state = ExistingModuleLoaderStateFor(isolate);
  if (state == nullptr) return;
  for (auto& weak : state->asyncGraphLoads) {
    if (auto load = weak.lock()) {
      load->dead.store(true, std::memory_order_release);
      load->context.Reset();
    }
  }
  state->asyncGraphLoads.clear();
  for (auto& entry : state->fileJobs) {
    // The teardown drain can still run a queued completion.
    entry.second->superseded = true;
    entry.second->waiters.clear();
  }
  state->fileJobs.clear();
  state->parkedWalks.clear();
}

// Isolate-teardown hook, after KillAsyncGraphLoadsForIsolate and before the
// event loop stops: closes the streaming gate, waits out every Run() in flight
// and destroys the compiles that will never be finalized, all while the
// isolate is alive and locked. A Run() parked on a GC request is released by
// running the loop's nestable v8 tasks, where V8 posted the request; that
// drain reads the loop's queues directly and never polls the looper, so it is
// safe from inside a looper callback.
//
// No JS may run in that drain: the runtime is half torn down (Java side
// detached, child workers terminated, loads killed). A terminated isolate can
// still hold microtasks, which the per-task checkpoint would run, so they are
// suppressed; a V8 task that calls into JS directly (a wasm start function
// run by an async instantiate) gets an exception instead.
static void DrainStreamedCompilesForIsolate(v8::Isolate* isolate) {
  auto* state = ExistingModuleLoaderStateFor(isolate);
  if (state == nullptr) return;
  Runtime* runtime = Runtime::TryGetRuntime(isolate);
  std::shared_ptr<EventLoop> loop =
      runtime != nullptr ? runtime->GetEventLoop() : nullptr;
  {
    v8::Isolate::SuppressMicrotaskExecutionScope noMicrotasks(isolate);
    v8::Isolate::DisallowJavascriptExecutionScope noJs(
        isolate, v8::Isolate::DisallowJavascriptExecutionScope::THROW_ON_FAILURE);
    const bool waited = state->streamGate->CloseAndDrain([&loop]() {
      if (loop != nullptr) {
        loop->RunNestableV8Tasks();
      }
    });
    if (waited) {
      g_streamedCompileCounters.teardownWaits.fetch_add(1, std::memory_order_relaxed);
    }
  }
  state->streamedCompiles.clear();
  state->fileCompiles.clear();
}

static void AsyncGraphEnqueue(const std::shared_ptr<AsyncGraphLoad>& load,
                              const ModuleResolution& resolution);

// A specifier's UTF-8, sized by length, or nullopt when it contains U+0000:
// the path and URL APIs behind resolution read C strings and would load
// whatever precedes it.
static std::optional<std::string> ModuleSpecifierUtf8(v8::Isolate* isolate,
                                                      v8::Local<v8::String> specifier) {
  v8::String::Utf8Value utf8(isolate, specifier);
  std::string spec = *utf8 ? std::string(*utf8, utf8.length()) : std::string();
  if (spec.find('\0') != std::string::npos) {
    return std::nullopt;
  }
  return spec;
}

static std::string NulSpecifierMessage(v8::Isolate* isolate, v8::Local<v8::String> specifier) {
  v8::String::Utf8Value utf8(isolate, specifier);
  std::string shown;
  if (*utf8) {
    for (int i = 0; i < utf8.length(); i++) {
      if ((*utf8)[i] == '\0') {
        shown += "\\u0000";
      } else {
        shown += (*utf8)[i];
      }
    }
  }
  return "Cannot resolve module specifier \"" + shown +
         "\": a module specifier must not contain U+0000";
}

// Walk `mod`'s static module requests and enqueue every edge the walk can
// resolve. JS thread only; `moduleKey` is the registry key the module was
// registered under, which is also the referrer for relative resolution.
static void AsyncGraphWalkModuleRequests(
    const std::shared_ptr<AsyncGraphLoad>& load, v8::Local<v8::Context> context,
    v8::Local<v8::Module> mod, const std::string& moduleKey) {
  v8::Isolate* isolate = load->isolate;
  v8::Local<v8::FixedArray> requests = mod->GetModuleRequests();
  const int length = requests->Length();
  for (int i = 0; i < length; i++) {
    v8::Local<v8::ModuleRequest> request =
        requests->Get(i).As<v8::ModuleRequest>();
    if (request.IsEmpty()) continue;
    // A specifier holding U+0000 is left for the resolver to refuse at link.
    const std::optional<std::string> spec =
        ModuleSpecifierUtf8(isolate, request->GetSpecifier());
    if (!spec.has_value()) continue;
    // Builtins are served by the resolver from the builtin registry, and an
    // unresolved specifier (typically a bare name with no import-map entry,
    // or one an HTTP importer may not use) stays on the resolver's lazy path —
    // where it either resolves later or fails with the resolver's own
    // message. An unmapped bare specifier's subtree is therefore not
    // discovered here; any HTTP edge inside it is pathological and lands on
    // the synchronous anomaly guard.
    const ModuleResolution resolution =
        loader::ResolveModuleSpecifier(isolate, *spec, moduleKey);
    if (resolution.kind != ModuleResolution::Kind::kHttp &&
        resolution.kind != ModuleResolution::Kind::kFile) {
      continue;
    }
    AsyncGraphEnqueue(load, resolution);
  }
}

// Fire onComplete exactly once, when the frontier has drained. JS thread only.
static void AsyncGraphMaybeComplete(const std::shared_ptr<AsyncGraphLoad>& load,
                                    v8::Local<v8::Context> context) {
  if (load->completed || load->pendingFetches > 0) return;
  load->completed = true;
  // No completion can arrive for this load any more, while transport and
  // compile threads may still hold references to it and drop the last one.
  load->context.Reset();
  if (LogCategoryEnabled(LogCategory::Esm)) {
    const uint64_t endUs = MonotonicUs();
    const uint64_t ms = endUs > load->startUs ? (endUs - load->startUs) / 1000ull : 0ull;
    TNS_DEBUG(
        Esm,
        "[graph][done] root=%s urls=%lu fetched=%lu compiled=%lu ms=%llu ok=%d",
        load->rootKey.c_str(), (unsigned long)load->visited.size(),
        (unsigned long)load->fetchedCount, (unsigned long)load->compiledCount,
        (unsigned long long)ms, load->failed ? 0 : 1);
  }
  auto onComplete = std::move(load->onComplete);
  load->onComplete = nullptr;
  if (onComplete) {
    v8::TryCatch tc(load->isolate);
    onComplete(!load->failed, load->failureMessage, context);
    (void)tc;  // swallow any pending exception; failures already surface as rejections
  }
}

static bool ShouldParkWalk(const ModuleLoaderState& state, const AsyncGraphLoad& load) {
  return state.syncLoadDepth > 0 && load.seq < state.parkWalksBefore;
}

// A fetch verdict arrived on the isolate's JS thread: compile + register the
// module, then walk its requests. Runs outside any V8 scope, so it enters the
// isolate the same way other cross-thread callbacks do.
static void AsyncGraphOnFetchCompleted(
    const std::shared_ptr<AsyncGraphLoad>& load, const std::string& url,
    const std::shared_ptr<ModuleFetchResult>& fetched,
    const std::shared_ptr<StreamTicket>& ticket) {
  // Dead loads leave their streamed compile to DrainStreamedCompilesForIsolate.
  if (load->dead.load(std::memory_order_acquire)) return;
  v8::Isolate* isolate = load->isolate;
  if (Runtime::TryGetRuntime(isolate) == nullptr) return;

  v8::Locker locker(isolate);
  v8::Isolate::Scope isolate_scope(isolate);
  v8::HandleScope handle_scope(isolate);
  if (auto* state = ModuleLoaderStateFor(isolate);
      state != nullptr && ShouldParkWalk(*state, *load)) {
    state->parkedWalks.emplace_back([load, url, fetched, ticket]() {
      AsyncGraphOnFetchCompleted(load, url, fetched, ticket);
    });
    return;
  }
  std::unique_ptr<StreamedModuleCompile> streamed =
      TakeStreamedCompile(isolate, ticket.get());
  const bool streamedRan = streamed != nullptr && ticket->ran;
  v8::Local<v8::Context> context = load->context.Get(isolate);
  if (context.IsEmpty()) return;
  v8::Context::Scope context_scope(context);

  load->pendingFetches--;
  load->pendingHttpFetches--;

  const std::string key = CanonicalizeNormalizedHttpUrlKey(url);
  const bool isRoot = (key == load->rootKey);

  if (!load->failed) {
    if (!fetched->ok) {
      if (isRoot) {
        load->failed = true;
        load->failureMessage = fetched->failureReason;
      } else {
        TNS_DEBUG(Esm, "[graph][dep-fetch-fail] %s (left to sync resolver)",
                       fetched->failureReason.c_str());
      }
    } else if (fetched->kind == ModuleResponseKind::kJson) {
      // JSON compiles, instantiates and evaluates in one step and carries no
      // module requests, so there is nothing further to walk from here.
      load->fetchedCount++;
      v8::TryCatch tcJson(isolate);
      if (CompileJsonTextAsEsModule(isolate, context, fetched->body, key, std::string(), url)
              .IsEmpty()) {
        std::string reason = DescribeCaughtError(isolate, context, tcJson);
        if (isRoot) {
          load->failed = true;
          load->failureMessage = "JSON module failed to compile: " + url;
          if (!reason.empty()) {
            load->failureMessage += " — " + reason;
          }
        } else {
          TNS_DEBUG(Esm, "[graph][dep-json-fail] %s %s (left to sync resolver)",
                         url.c_str(), reason.c_str());
        }
      } else {
        load->compiledCount++;
      }
    } else {
      load->fetchedCount++;
      v8::Local<v8::Module> mod;
      bool compiled = false;
      std::string compileError;
      {
        // This callback runs on to completion and a microtask checkpoint, so a
        // compile exception must be consumed here rather than left pending; its
        // text goes into the load's own failure channel instead.
        v8::TryCatch tcCompile(isolate);
        if (streamedRan) {
          compiled = CompileStreamedModuleRegisterOnly(
                         isolate, context, *streamed, std::move(fetched->body),
                         ticket->ascii, key)
                         .ToLocal(&mod);
          streamed.reset();
        } else {
          if (IsStreamableBody(*fetched)) {
            g_streamedCompileCounters.fellBack.fetch_add(1, std::memory_order_relaxed);
          }
          compiled = CompileModuleForResolveRegisterOnly(isolate, context,
                                                         fetched->body, key)
                         .ToLocal(&mod);
        }
        if (!compiled) {
          compileError = DescribeCaughtError(isolate, context, tcCompile);
        }
      }
      if (!compiled) {
        if (isRoot) {
          load->failed = true;
          load->failureMessage = "HTTP import compile failed: " + url;
          if (!compileError.empty()) {
            load->failureMessage += " — " + compileError;
          }
        } else {
          TNS_DEBUG(Esm, "[graph][dep-compile-fail] %s %s (left to sync resolver)",
                         url.c_str(), compileError.c_str());
        }
      } else {
        load->compiledCount++;
        AsyncGraphWalkModuleRequests(load, context, mod, key);
      }
    }
  }

  AsyncGraphMaybeComplete(load, context);
  isolate->PerformMicrotaskCheckpoint();
}

// A local edge below the off-thread thresholds (DispatchFileModuleJob): read +
// compile + register it inline, then keep walking. A compile failure is
// deliberately swallowed here: the walk is a discovery optimization, and the
// resolver (or LoadESModule, for the root) owns the error message for a module
// that will not compile. Leaving it unregistered is exactly what makes those
// paths run and report.
static void AsyncGraphCompileLocalModule(
    const std::shared_ptr<AsyncGraphLoad>& load, v8::Local<v8::Context> context,
    const ModuleResolution& resolution) {
  v8::Isolate* isolate = load->isolate;
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) return;
  const std::string& path = resolution.path;
  const std::string& key = resolution.key;

  v8::Local<v8::Module> mod;
  {
    v8::TryCatch tcCompile(isolate);
    bool compiled = false;
    try {
      compiled = tns::ModuleInternal::CompileFileEsModule(isolate, path,
                                                          resolution.query)
                     .ToLocal(&mod);
    } catch (NativeScriptException& ex) {
      TNS_DEBUG(Esm, "[graph][local-compile-fail] %s %s (left to the resolver)",
                     path.c_str(), ex.GetErrorMessage().c_str());
      return;
    } catch (nativescript::common::JsError& ex) {
      TNS_DEBUG(Esm, "[graph][local-compile-fail] %s %s (left to the resolver)",
                     path.c_str(), ex.what());
      return;
    } catch (nativescript::common::Terminated&) {
      return;
    }
    if (!compiled) {
      TNS_DEBUG(Esm, "[graph][local-compile-fail] %s (left to the resolver)",
                     path.c_str());
      return;
    }
  }

  loader::SetRegisteredModule(isolate, key, mod, path);
  load->compiledCount++;
  AsyncGraphWalkModuleRequests(load, context, mod, key);
}

// Pool thread, inside the gate. Reads the source, then consumes the code cache
// or runs the streamed compile. Leaves `ran` false when neither happened, and
// the isolate thread then compiles `body` itself.
static void RunFileModuleJob(FileModuleJob& job) {
  job.readOk = nativescript::common::platform::ReadFile(job.path, job.body);
  if (!job.readOk) {
    return;
  }
  job.ascii = IsAscii(job.body);
  FileModuleCompile& compile = *job.compile;
  if (job.mode == FileModuleJob::Mode::kConsume) {
    job.cacheMatchesBody =
        nativescript::common::loader::SourceUnchanged(job.path, job.cache->source);
    if (!job.cacheMatchesBody) {
      return;
    }
    std::optional<nativescript::common::loader::CodeCacheBytes> bytes =
        nativescript::common::loader::LoadCodeCache(*job.cache);
    if (!bytes) {
      return;
    }
    compile.consumeTask.reset(v8::ScriptCompiler::StartConsumingCodeCacheOnBackground(
        job.isolate, nativescript::common::loader::ToCachedData(std::move(*bytes))));
    if (compile.consumeTask != nullptr) {
      compile.consumeTask->Run();
      job.ran = true;
    }
    return;
  }
  // The stream skips a leading UTF-8 BOM that the full source string keeps,
  // which would shift every position the finalized module reports.
  if (compile.streamTask == nullptr || StartsWith(job.body, "\xEF\xBB\xBF")) {
    return;
  }
  std::unique_ptr<uint8_t[]> chunk(new uint8_t[job.body.size()]);
  memcpy(chunk.get(), job.body.data(), job.body.size());
  compile.stream->Feed(std::move(chunk), job.body.size());
  compile.streamTask->Run();
  job.ran = true;
}

static void OnFileModuleJobCompleted(const std::shared_ptr<FileModuleJob>& job);

// Whether a walk on the calling thread may wait for a file job. Without a loop
// the completion could not be delivered, and the walk would wait for it
// forever. Off the home thread (multithreaded JavaScript), a synchronous wait
// would hold the Locker the loop needs to deliver it.
static bool CanWaitForFileJobs(v8::Isolate* isolate) {
  Runtime* runtime = Runtime::TryGetRuntime(isolate);
  std::shared_ptr<EventLoop> loop = runtime != nullptr ? runtime->GetEventLoop() : nullptr;
  return loop != nullptr && loop->IsOnHomeThread();
}

// Isolate thread. Starts loading the file module `resolution` names on the
// StreamCompilePool and records the job under its key, or returns null when
// the file is to be compiled inline: too small to be worth the hop, not an
// .mjs file (other extensions go through the CommonJS reader), or no thread
// available. Callers check CanWaitForFileJobs first.
static std::shared_ptr<FileModuleJob> DispatchFileModuleJob(v8::Isolate* isolate,
                                                            ModuleLoaderState& state,
                                                            const ModuleResolution& resolution) {
  const std::string& path = resolution.path;
  if (!EndsWith(path, ".mjs")) {
    return nullptr;
  }
  const std::optional<nativescript::common::FileInfo> info =
      nativescript::common::platform::Stat(path);
  if (!info || !info->isFile || info->size < kStreamingCompileThresholdBytes) {
    return nullptr;
  }
  std::optional<nativescript::common::loader::CodeCacheEntry> cache =
      nativescript::common::loader::CodeCacheEntryFor(
          path, nativescript::common::loader::CodeCacheKind::kEsModule, *info,
          nativescript::common::loader::LoaderConfigFor(isolate));
  const bool freshCache = cache && nativescript::common::loader::HasFreshCodeCache(*cache);
  if (freshCache && info->size < kOffThreadCacheConsumeThresholdBytes) {
    return nullptr;
  }

  auto job = std::make_shared<FileModuleJob>();
  job->isolate = isolate;
  job->gate = state.streamGate;
  job->signal = state.fileJobSignal;
  job->path = path;
  job->key = resolution.key;
  job->query = resolution.query;
  job->cache = std::move(cache);

  auto compile = std::make_unique<FileModuleCompile>();
  if (freshCache) {
    job->mode = FileModuleJob::Mode::kConsume;
  } else {
    auto stream = std::make_unique<BodySourceStream>();
    compile->stream = stream.get();
    compile->source = std::make_unique<v8::ScriptCompiler::StreamedSource>(
        std::move(stream), v8::ScriptCompiler::StreamedSource::UTF8);
    // Streaming follows --lazy-streaming, not --lazy, so an app's --no-lazy has
    // to be passed explicitly. Null when V8 declines to stream; the read still
    // moves off-thread.
    const auto options = g_eagerStreamedCompiles ? v8::ScriptCompiler::kEagerCompile
                                                 : v8::ScriptCompiler::kNoCompileOptions;
    compile->streamTask.reset(v8::ScriptCompiler::StartStreaming(isolate, compile->source.get(),
                                                                 v8::ScriptType::kModule, options));
  }
  job->compile = compile.get();

  if (!job->gate->TryEnter()) {
    return nullptr;
  }
  job->id = state.nextFileJobId++;
  state.fileCompiles.emplace(job->id, std::move(compile));
  const bool posted = StreamCompilePool::Shared().Post([job]() mutable {
    const std::shared_ptr<StreamCompileGate> gate = job->gate;
    {
      // Teardown waits on the gate and nothing else, so everything the job
      // holds is released before Leave().
      const std::shared_ptr<FileModuleJob> jobRef = std::move(job);
      if (!gate->IsClosed()) {
        RunFileModuleJob(*jobRef);
        jobRef->ready.store(true, std::memory_order_release);
        // Posted before Leave(): teardown stops the event loop only after the
        // gate drains, so the isolate and its loop are still the job's own.
        auto* platform = NativeScriptPlatform::Instance();
        std::shared_ptr<EventLoop> loop =
            platform != nullptr ? platform->LookupEventLoop(jobRef->isolate) : nullptr;
        if (loop != nullptr) {
          loop->PostV8Task(std::make_unique<FetchCompletionTask>(
                               [jobRef]() { OnFileModuleJobCompleted(jobRef); }),
                           /*nestable=*/true, /*delaySeconds=*/0);
        }
        jobRef->signal->Notify();
      }
    }
    gate->Leave();
  });
  if (!posted) {
    state.fileCompiles.erase(job->id);
    job->gate->Leave();
    return nullptr;
  }
  state.fileJobs[job->key] = job;
  return job;
}

// Isolate thread, with the isolate entered and a HandleScope open; `job` has
// finished on the pool (`ready`). Compiles and registers its module, unless
// the key was invalidated meanwhile or something else registered it first.
// A compile failure is swallowed like the inline walk's: the resolver (or
// LoadESModule, for a root) compiles again and owns the error. Idempotent.
static void FinalizeFileModuleJob(v8::Isolate* isolate, v8::Local<v8::Context> context,
                                  ModuleLoaderState& state, FileModuleJob& job) {
  if (job.finalized) {
    return;
  }
  job.finalized = true;
  std::unique_ptr<FileModuleCompile> compile;
  auto compileIt = state.fileCompiles.find(job.id);
  if (compileIt != state.fileCompiles.end()) {
    compile = std::move(compileIt->second);
    state.fileCompiles.erase(compileIt);
  }
  auto jobIt = state.fileJobs.find(job.key);
  if (jobIt != state.fileJobs.end() && jobIt->second.get() == &job) {
    state.fileJobs.erase(jobIt);
  }
  if (job.superseded || compile == nullptr || !job.readOk) {
    return;
  }
  v8::Local<v8::Module> existing = loader::FindRegisteredModule(isolate, job.key);
  if (!existing.IsEmpty() && existing->GetStatus() != v8::Module::kErrored) {
    return;
  }

  v8::TryCatch tc(isolate);
  const std::string url =
      loader::ReportedModuleUrl(job.path + job.query, loader::LoaderConfigFor(isolate));
  v8::Local<v8::String> urlString;
  if (!v8::String::NewFromUtf8(isolate, url.c_str(), v8::NewStringType::kNormal)
           .ToLocal(&urlString)) {
    return;
  }
  v8::ScriptOrigin origin(urlString, 0, 0, false, -1, v8::Local<v8::Value>(), false, false, true);
  v8::Local<v8::String> sourceText;
  if (job.ascii) {
    auto* resource = new OwnedAsciiSource(std::move(job.body), isolate);
    if (!v8::String::NewExternalOneByte(isolate, resource).ToLocal(&sourceText)) {
      delete resource;
      return;
    }
    resource->Charge();
  } else {
    sourceText = ArgConverter::ConvertToV8String(isolate, job.body);
    job.body = std::string();
  }

  v8::Local<v8::Module> mod;
  bool compiled = false;
  bool cacheConsumed = false;
  if (job.ran && job.mode == FileModuleJob::Mode::kStream) {
    compiled = v8::ScriptCompiler::CompileModule(context, compile->source.get(), sourceText, origin)
                   .ToLocal(&mod);
  } else if (job.ran && job.mode == FileModuleJob::Mode::kConsume) {
    // V8 records the verdict in the Source's CachedData, so one is required
    // even though the task carries the bytes. A rejected cache falls back to a
    // full compile inside this call.
    v8::ScriptCompiler::Source source(sourceText, origin, new v8::ScriptCompiler::CachedData(),
                                      compile->consumeTask.release());
    compiled =
        v8::ScriptCompiler::CompileModule(isolate, &source, v8::ScriptCompiler::kConsumeCodeCache)
            .ToLocal(&mod);
    cacheConsumed = compiled && !source.GetCachedData()->rejected;
  } else {
    // A consume that did not run on the pool (no task from V8, or the read
    // failed there) still uses the fresh cache instead of recreating it.
    v8::ScriptCompiler::CachedData* cached = nullptr;
    if (job.mode == FileModuleJob::Mode::kConsume && job.cacheMatchesBody) {
      std::optional<nativescript::common::loader::CodeCacheBytes> bytes =
          nativescript::common::loader::LoadCodeCache(*job.cache);
      if (bytes) {
        cached = nativescript::common::loader::ToCachedData(std::move(*bytes)).release();
      }
    }
    // Owns `cached`.
    v8::ScriptCompiler::Source source(sourceText, origin, cached);
    compiled = v8::ScriptCompiler::CompileModule(isolate, &source,
                                                 cached != nullptr
                                                     ? v8::ScriptCompiler::kConsumeCodeCache
                                                     : v8::ScriptCompiler::kNoCompileOptions)
                   .ToLocal(&mod);
    cacheConsumed = compiled && cached != nullptr && !cached->rejected;
  }
  if (!compiled) {
    TNS_DEBUG(Esm, "[graph][file-job-compile-fail] %s %s (left to the resolver)",
              job.path.c_str(), DescribeCaughtError(isolate, context, tc).c_str());
    return;
  }
  loader::SetRegisteredModule(isolate, job.key, mod, job.path);
  if (!cacheConsumed && job.cache) {
    nativescript::common::loader::QueueCodeCache(isolate, mod->GetUnboundModuleScript(),
                                                 std::move(*job.cache));
  }
}

// Isolate thread, isolate entered: the file module `key` that `load` waited
// on has been finalized. Continues the walk through it.
static void ContinueWalkAfterFileJob(v8::Isolate* isolate,
                                     const std::shared_ptr<AsyncGraphLoad>& load,
                                     const std::string& key) {
  if (load->dead.load(std::memory_order_acquire) || load->completed) {
    return;
  }
  auto* state = ModuleLoaderStateFor(isolate);
  if (state == nullptr) {
    return;
  }
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = load->context.Get(isolate);
  if (context.IsEmpty()) {
    return;
  }
  v8::Context::Scope context_scope(context);
  load->pendingFetches--;
  if (!load->failed) {
    v8::Local<v8::Module> mod = loader::FindRegisteredModule(isolate, key);
    // Anything past kUninstantiated was linked by someone else, with its
    // closure already resolved.
    if (!mod.IsEmpty() && mod->GetStatus() == v8::Module::kUninstantiated) {
      load->compiledCount++;
      AsyncGraphWalkModuleRequests(load, context, mod, key);
    }
  }
  AsyncGraphMaybeComplete(load, context);
}

// Isolate thread, from the event loop or a synchronous wait's pump: the job's
// pool work is done. Finalizes it, then continues every walk waiting on it.
static void OnFileModuleJobCompleted(const std::shared_ptr<FileModuleJob>& job) {
  v8::Isolate* isolate = job->isolate;
  Runtime* runtime = Runtime::TryGetRuntime(isolate);
  if (runtime == nullptr) {
    return;
  }
  v8::Locker locker(isolate);
  v8::Isolate::Scope isolate_scope(isolate);
  v8::HandleScope handle_scope(isolate);
  auto* state = ModuleLoaderStateFor(isolate);
  // The gate tells this isolate's loader from a later one at the same address.
  if (state == nullptr || state->streamGate != job->gate) {
    return;
  }
  v8::Local<v8::Context> context = runtime->GetContext();
  if (context.IsEmpty()) {
    return;
  }
  v8::Context::Scope context_scope(context);
  FinalizeFileModuleJob(isolate, context, *state, *job);

  std::vector<std::shared_ptr<AsyncGraphLoad>> waiters = std::move(job->waiters);
  job->waiters.clear();
  for (const std::shared_ptr<AsyncGraphLoad>& load : waiters) {
    if (ShouldParkWalk(*state, *load)) {
      state->parkedWalks.emplace_back(
          [isolate, load, key = job->key]() { ContinueWalkAfterFileJob(isolate, load, key); });
      continue;
    }
    ContinueWalkAfterFileJob(isolate, load, job->key);
  }
}

// Isolate thread, as the outermost SyncModuleLoadScope exits: hands the walks
// parked during it back to the event loop, as nestable tasks like the
// completions they were parked from.
static void ReleaseParkedWalks(v8::Isolate* isolate, ModuleLoaderState& state) {
  if (state.parkedWalks.empty()) {
    return;
  }
  auto* platform = NativeScriptPlatform::Instance();
  std::shared_ptr<EventLoop> loop =
      platform != nullptr ? platform->LookupEventLoop(isolate) : nullptr;
  std::vector<std::function<void()>> parked = std::move(state.parkedWalks);
  state.parkedWalks.clear();
  if (loop == nullptr) {
    return;
  }
  for (std::function<void()>& walk : parked) {
    loop->PostV8Task(std::make_unique<FetchCompletionTask>([isolate, walk = std::move(walk)]() {
                       auto* current = ModuleLoaderStateFor(isolate);
                       if (current == nullptr) {
                         return;
                       }
                       // A scope opened since started after every parked walk.
                       if (current->syncLoadDepth > 0) {
                         current->parkedWalks.push_back(walk);
                         return;
                       }
                       walk();
                     }),
                     /*nestable=*/true, /*delaySeconds=*/0);
  }
}

// Enqueue one resolved edge into the walk frontier. JS thread only.
static void AsyncGraphEnqueue(const std::shared_ptr<AsyncGraphLoad>& load,
                              const ModuleResolution& resolution) {
  const bool isHttp = resolution.kind == ModuleResolution::Kind::kHttp;
  const std::string& target = isHttp ? resolution.url : resolution.path;
  // The key the resolver looks the module up by, so the walk registers every
  // module under it; a resolved URL is already spelled, so only its
  // vocabulary is applied.
  const std::string key = isHttp ? CanonicalizeNormalizedHttpUrlKey(target) : resolution.key;
  if (!load->visited.insert(key).second) return;

  v8::Isolate* isolate = load->isolate;
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) return;
  if (loader::IsModuleRegistered(isolate, key)) {
    v8::Local<v8::Module> existing = loader::FindRegisteredModule(isolate, key);
    if (!existing.IsEmpty() && existing->GetStatus() != v8::Module::kErrored) {
      if (existing->GetStatus() == v8::Module::kUninstantiated) {
        v8::Local<v8::Context> context = load->context.Get(isolate);
        if (!context.IsEmpty()) {
          AsyncGraphWalkModuleRequests(load, context, existing, key);
        }
      }
      return;  // instantiated/evaluated → its closure is already resolved
    }
    // Errored entry: drop and reload, mirroring LoadHttpModuleForUrl.
    RemoveModuleFromRegistry(isolate, key);
  }

  if (!isHttp) {
    // JSON carries no module requests, and it compiles through a different
    // path; there is nothing for the walk to discover in it.
    if (EndsWith(target, ".json")) return;
    // Off the home thread an in-flight job is not waited for either: the
    // inline compile registers first, and the job's finalize then defers to it.
    std::shared_ptr<FileModuleJob> job;
    if (CanWaitForFileJobs(isolate)) {
      auto jobIt = moduleState->fileJobs.find(key);
      job = jobIt != moduleState->fileJobs.end()
                ? jobIt->second
                : DispatchFileModuleJob(isolate, *moduleState, resolution);
    }
    if (job != nullptr) {
      load->pendingFetches++;
      job->waiters.push_back(load);
      return;
    }
    v8::Local<v8::Context> context = load->context.Get(isolate);
    if (!context.IsEmpty()) {
      AsyncGraphCompileLocalModule(load, context, resolution);
    }
    return;
  }

  load->pendingFetches++;
  load->pendingHttpFetches++;
  std::shared_ptr<AsyncGraphLoad> loadRef = load;
  const std::string url = target;
  std::shared_ptr<StreamTicket> ticket = BeginStreamedCompile(isolate, *moduleState);
  const ModuleFetchDeadline deadline = load->fetchDeadline;
  FetchModuleBodyAsync(url, deadline, [loadRef, url, ticket](ModuleFetchResult result) {
    // Arbitrary thread. Hop to the isolate's home thread as a nestable v8
    // foreground task — delivery is a property of the isolate, not of the
    // thread that started the fetch, and the pumped walk's
    // RunNestableV8Tasks can drain it with JS frames on the stack. A null
    // lookup means the isolate is gone; drop everything, and since teardown
    // quiesces the loads before shutting the loop down, a dropped post holds
    // only already-Reset state.
    if (loadRef->dead.load(std::memory_order_acquire)) return;
    auto* platform = NativeScriptPlatform::Instance();
    std::shared_ptr<EventLoop> loop =
        platform != nullptr ? platform->LookupEventLoop(loadRef->isolate)
                            : nullptr;
    if (loop == nullptr) return;
    auto resultPtr = std::make_shared<ModuleFetchResult>(std::move(result));
    auto postCompletion = [loop, loadRef, url, resultPtr, ticket]() {
      loop->PostV8Task(
          std::make_unique<FetchCompletionTask>([loadRef, url, resultPtr, ticket]() {
            AsyncGraphOnFetchCompleted(loadRef, url, resultPtr, ticket);
          }),
          /*nestable=*/true, /*delaySeconds=*/0);
    };
    if (ticket != nullptr &&
        DispatchStreamedCompile(loadRef, ticket, resultPtr, postCompletion)) {
      return;
    }
    postCompletion();
  });
}

// Classify a walk root. The root arrives already resolved — an absolute URL
// from the HTTP loader or a canonical path from LoadESModule — so it needs
// only scheme dispatch, not the full specifier resolution. A path is tried as
// it is first: a file name may itself contain '?'.
static ModuleResolution ResolutionForRoot(v8::Isolate* isolate, const std::string& root) {
  ModuleResolution resolution;
  resolution.specifier = root;
  const std::string httpUrl = NormalizeHttpModuleUrl(root);
  if (!httpUrl.empty()) {
    resolution.kind = ModuleResolution::Kind::kHttp;
    resolution.url = httpUrl;
    return resolution;
  }
  std::string path = FileKeyPath(root);
  if (!path.empty() && path != root && IsFile(root)) {
    path = root;
  }
  if (!path.empty() && IsFile(path)) {
    resolution.kind = ModuleResolution::Kind::kFile;
    resolution.path = path;
    resolution.key = loader::RegistryKeyFor(isolate, root);
    resolution.query = root.substr(path.size());
  }
  // Anything else stays kUnresolved: there is nothing to walk, and the
  // caller's own load path reports why.
  return resolution;
}

static std::shared_ptr<AsyncGraphLoad> BeginModuleGraphLoad(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    const ModuleResolution& rootResolution, ModuleFetchDeadline fetchDeadline,
    std::function<void(bool ok, const std::string& errorMessage,
                       v8::Local<v8::Context> context)>
        onComplete) {
  const std::string& root = rootResolution.specifier;
  auto load = std::make_shared<AsyncGraphLoad>();
  load->isolate = isolate;
  if (auto* state = ModuleLoaderStateFor(isolate)) {
    load->seq = state->nextWalkSeq++;
  }
  load->context.Reset(isolate, context);
  switch (rootResolution.kind) {
    case ModuleResolution::Kind::kHttp:
      load->rootKey = CanonicalizeNormalizedHttpUrlKey(rootResolution.url);
      break;
    case ModuleResolution::Kind::kFile:
      load->rootKey = rootResolution.key;
      break;
    default:
      load->rootKey = loader::RegistryKeyFor(isolate, root);
      break;
  }
  load->startUs = MonotonicUs();
  load->fetchDeadline = fetchDeadline;
  load->onComplete = std::move(onComplete);

  AsyncGraphLoad::g_asyncGraphLoadsInFlightCounter().fetch_add(
      1, std::memory_order_acq_rel);
  RegisterAsyncGraphLoad(isolate, load);

  TNS_DEBUG(Esm, "[graph][start] root=%s key=%s", root.c_str(),
                 load->rootKey.c_str());

  if (rootResolution.kind == ModuleResolution::Kind::kHttp ||
      rootResolution.kind == ModuleResolution::Kind::kFile) {
    AsyncGraphEnqueue(load, rootResolution);
  }
  // Nothing left pending (a graph of small local files finishes entirely
  // here): complete inline, so the pumped runner below never enters its wait
  // loop.
  AsyncGraphMaybeComplete(load, context);
  return load;
}

void StartModuleGraphLoad(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    const std::string& root, ModuleFetchDeadline fetchDeadline,
    std::function<void(bool ok, const std::string& errorMessage,
                       v8::Local<v8::Context> context)>
        onComplete) {
  BeginModuleGraphLoad(isolate, context, ResolutionForRoot(isolate, root), fetchDeadline,
                       std::move(onComplete));
}

SyncModuleLoadScope::SyncModuleLoadScope(v8::Isolate* isolate) : isolate_(isolate) {
  if (auto* state = ModuleLoaderStateFor(isolate)) {
    if (state->syncLoadDepth++ == 0) {
      state->parkWalksBefore = state->nextWalkSeq;
    }
  }
}

SyncModuleLoadScope::~SyncModuleLoadScope() {
  auto* state = ModuleLoaderStateFor(isolate_);
  if (state != nullptr && --state->syncLoadDepth == 0) {
    ReleaseParkedWalks(isolate_, *state);
  }
}

bool RunModuleGraphLoadPumped(v8::Isolate* isolate,
                              v8::Local<v8::Context> context,
                              const std::string& root, double timeoutSeconds) {
  if (timeoutSeconds <= 0.0) timeoutSeconds = kModuleEvaluateDeadlineSeconds;
  // Taken before the walk starts: local modules compile inline inside
  // StartModuleGraphLoad, and that time spends the same budget.
  const nativescript::common::Deadline deadline =
      nativescript::common::DeadlineAfterSeconds(timeoutSeconds);
  auto done = std::make_shared<bool>(false);
  SyncModuleLoadScope syncLoad(isolate);
  const std::shared_ptr<AsyncGraphLoad> load =
      BeginModuleGraphLoad(isolate, context, ResolutionForRoot(isolate, root), deadline,
                           [done](bool /*ok*/, const std::string& /*errorMessage*/,
                                  v8::Local<v8::Context>) { *done = true; });
  auto* moduleState = ModuleLoaderStateFor(isolate);
  const std::shared_ptr<FileJobSignal> fileJobSignal =
      moduleState != nullptr ? moduleState->fileJobSignal : nullptr;

  // Completions are nestable v8 foreground tasks on the isolate's event loop,
  // which the pumps drain directly. A graph of small local files is already
  // done here, so no pump runs. With an HTTP fetch outstanding the walk takes
  // the looper-equivalent drain — it stands where iOS pumps its runloop, so a
  // fetch that needs a timer or a worker reply to complete still progresses.
  // While only background file loads are outstanding it sleeps on their
  // signal instead, which keeps timers, promise jobs and other event-loop
  // work out of a synchronous require(). A landed file can reveal HTTP edges,
  // so the mode is chosen again each time the other one settles.
  Runtime* runtime = Runtime::TryGetRuntime(isolate);
  std::shared_ptr<EventLoop> eventLoop =
      runtime != nullptr ? runtime->GetEventLoop() : nullptr;
  while (!*done && eventLoop != nullptr) {
    nativescript::common::PumpResult result;
    if (load->pendingHttpFetches > 0 || fileJobSignal == nullptr) {
      result = eventLoop->PumpUntil(
          deadline, [&]() { return *done || load->pendingHttpFetches == 0; },
          nativescript::common::PumpMode::kPlatformWork);
    } else {
      // Taken before each drain, so a completion posted while the pump drains
      // ends the next wait at once.
      uint64_t seen = fileJobSignal->Generation();
      result = eventLoop->PumpUntil(
          deadline, [&]() { return *done || load->pendingHttpFetches > 0; },
          nativescript::common::PumpMode::kNestableOnly,
          [&fileJobSignal, &seen](int waitMs) {
            fileJobSignal->WaitForChange(seen, std::chrono::milliseconds(waitMs));
            seen = fileJobSignal->Generation();
          });
    }
    if (result == nativescript::common::PumpResult::kTerminated) {
      // terminating isolate or stopped loop: a walk that finished in the
      // same slice still counts as interrupted
      TNS_DEBUG(Esm, "[graph][pumped][terminated] root=%s", root.c_str());
      return false;
    }
    if (result == nativescript::common::PumpResult::kDeadline) {
      break;
    }
  }
  if (!*done) {
    TNS_DEBUG(
        Esm,
        "[graph][pumped][timeout] root=%s after %.1fs (sync loader takes over)",
        root.c_str(), timeoutSeconds);
  }
  return *done;
}

// ─────────────────────────────────────────────────────────────
// Registry mutation + diagnostics

static const char* ModuleStatusToString(v8::Module::Status status) {
  switch (status) {
    case v8::Module::kUninstantiated:
      return "Uninstantiated";
    case v8::Module::kInstantiating:
      return "Instantiating";
    case v8::Module::kInstantiated:
      return "Instantiated";
    case v8::Module::kEvaluating:
      return "Evaluating";
    case v8::Module::kEvaluated:
      return "Evaluated";
    case v8::Module::kErrored:
      return "Errored";
  }
  return "Unknown";
}

// A load in flight read its file before the module was dropped; its result
// must not be registered once it lands.
static void SupersedeFileJob(v8::Isolate* isolate, const std::string& key) {
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) return;
  auto jobIt = moduleState->fileJobs.find(key);
  if (jobIt != moduleState->fileJobs.end()) {
    jobIt->second->superseded = true;
    moduleState->fileJobs.erase(jobIt);
  }
}

void RemoveModuleFromRegistry(v8::Isolate* isolate, const std::string& keyOrUrl) {
  SupersedeFileJob(isolate, loader::RemoveModuleFromRegistry(isolate, keyOrUrl));
}

void InvalidateModules(v8::Isolate* isolate, v8::Local<v8::Context> context,
                       const std::vector<std::string>& urls) {
  loader::InvalidateModules(isolate, urls, [isolate, context](const std::string& key) {
    RejectAndClearInvalidatedModuleState(isolate, context, key);
    SupersedeFileJob(isolate, key);
  });
}

// ─────────────────────────────────────────────────────────────
// Resolver state
//
// The dynamic-import in-flight set and waiter lists live in ModuleLoaderState
// (per isolate, in a RuntimeState slot).

static bool IsModuleEvaluationInProgress(v8::Module::Status status) {
  return status == v8::Module::kInstantiating ||
         status == v8::Module::kEvaluating;
}

static void ResolveResolversWithModuleNamespace(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    std::vector<v8::Global<v8::Promise::Resolver>>& resolvers,
    v8::Local<v8::Module> module, const std::string& registryKey) {
  if (resolvers.empty()) return;
  if (module.IsEmpty() || module->GetStatus() != v8::Module::kEvaluated) {
    std::string msg = "Module did not finish evaluation: " + registryKey;
    v8::Local<v8::Value> errObj =
        v8::Exception::Error(ArgConverter::ConvertToV8String(isolate, msg));
    for (auto& resGlobal : resolvers) {
      v8::Local<v8::Promise::Resolver> resolver = resGlobal.Get(isolate);
      if (!resolver.IsEmpty()) {
        resolver->Reject(context, errObj).FromMaybe(false);
      }
      resGlobal.Reset();
    }
    return;
  }
  v8::Local<v8::Value> moduleNamespace = module->GetModuleNamespace();
  for (auto& resGlobal : resolvers) {
    v8::Local<v8::Promise::Resolver> resolver = resGlobal.Get(isolate);
    if (!resolver.IsEmpty()) {
      resolver->Resolve(context, moduleNamespace).FromMaybe(false);
    }
    resGlobal.Reset();
  }
}

static void RejectResolversWithReason(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    std::vector<v8::Global<v8::Promise::Resolver>>& resolvers,
    v8::Local<v8::Value> reason) {
  if (resolvers.empty()) return;
  for (auto& resGlobal : resolvers) {
    v8::Local<v8::Promise::Resolver> resolver = resGlobal.Get(isolate);
    if (!resolver.IsEmpty()) {
      resolver->Reject(context, reason).FromMaybe(false);
    }
    resGlobal.Reset();
  }
}

// Park `resolver` on `registryKey`'s waiter list when that key is mid-flight.
//
// A queued waiter is settled by exactly one thing: the top-level-await
// continuation the pass that began evaluating this key attached to the
// module's capability promise. Every site that queues a waiter and returns
// while the module is already kEvaluating therefore depends on such a pass
// existing for that key.
static bool QueueHttpDynamicWaiterIfInFlight(
    v8::Isolate* isolate, const std::string& registryKey,
    v8::Local<v8::Module> module, v8::Local<v8::Promise::Resolver> resolver) {
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) return false;
  auto& modulesInFlight = moduleState->modulesInFlight;
  if (registryKey.empty() || module.IsEmpty() ||
      !IsModuleEvaluationInProgress(module->GetStatus()) ||
      modulesInFlight.find(registryKey) == modulesInFlight.end()) {
    return false;
  }
  moduleState->httpDynamicWaiters[registryKey].emplace_back(isolate, resolver);
  TNS_DEBUG(Esm, "[dyn-import][http-await] queued waiter for %s status=%s",
                 registryKey.c_str(),
                 ModuleStatusToString(module->GetStatus()));
  return true;
}

// Build a rejection reason that PRESERVES the underlying V8 exception text.
static v8::Local<v8::Value> BuildModuleFailureReason(v8::Isolate* isolate,
                                                     v8::TryCatch& tc,
                                                     const char* stage,
                                                     const std::string& urlOrKey) {
  std::string message = std::string(stage) + ": " + urlOrKey;
  if (tc.HasCaught()) {
    v8::Local<v8::Message> excMessage = tc.Message();
    if (!excMessage.IsEmpty()) {
      v8::String::Utf8Value text(isolate, excMessage->Get());
      if (*text != nullptr && strlen(*text) > 0) {
        message += std::string(" — ") + *text;
      }
    } else {
      v8::Local<v8::Value> exception = tc.Exception();
      if (!exception.IsEmpty()) {
        v8::String::Utf8Value text(isolate, exception);
        if (*text != nullptr && strlen(*text) > 0) {
          message += std::string(" — ") + *text;
        }
      }
    }
  }
  TNS_DEBUG(Esm, "[dyn-import][failure] %s", message.c_str());
  return v8::Exception::Error(ArgConverter::ConvertToV8String(isolate, message));
}

static void ResolveHttpDynamicWaiters(v8::Isolate* isolate,
                                      v8::Local<v8::Context> context,
                                      const std::string& registryKey,
                                      v8::Local<v8::Module> module) {
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) return;
  // Settling a promise can run its reactions immediately: with the default
  // microtask policy, a Resolve/Reject issued from a plain platform task (no
  // JS on the stack) drains the queue as the API call unwinds. A reaction that
  // re-imports this URL would then see stale routing state and park on a
  // waiter list that was just flushed — a promise nothing would ever settle.
  // So every piece of state that can route a new import onto the waiter list
  // is cleared FIRST; a re-entrant import then takes the registry-hit path.
  std::vector<v8::Global<v8::Promise::Resolver>> resolvers;
  auto& httpDynamicWaiters = moduleState->httpDynamicWaiters;
  auto waitIt = httpDynamicWaiters.find(registryKey);
  if (waitIt != httpDynamicWaiters.end()) {
    resolvers.swap(waitIt->second);
    httpDynamicWaiters.erase(waitIt);
  }
  moduleState->modulesInFlight.erase(registryKey);

  ResolveResolversWithModuleNamespace(isolate, context, resolvers, module,
                                      registryKey);
}

static void RejectHttpDynamicWaiters(v8::Isolate* isolate,
                                     v8::Local<v8::Context> context,
                                     const std::string& registryKey,
                                     v8::Local<v8::Value> reason) {
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) return;
  // Cleared before rejecting, for the same reason as the resolve path: a
  // rejection handler that retries this URL must not join a flushed waiter
  // list.
  std::vector<v8::Global<v8::Promise::Resolver>> resolvers;
  auto& httpDynamicWaiters = moduleState->httpDynamicWaiters;
  auto waitIt = httpDynamicWaiters.find(registryKey);
  if (waitIt != httpDynamicWaiters.end()) {
    resolvers.swap(waitIt->second);
    httpDynamicWaiters.erase(waitIt);
  }
  moduleState->modulesInFlight.erase(registryKey);

  RejectResolversWithReason(isolate, context, resolvers, reason);
}

static void RejectResolversForInvalidation(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    std::vector<v8::Global<v8::Promise::Resolver>>& resolvers,
    const std::string& registryKey) {
  if (resolvers.empty()) return;
  std::string message = "Module invalidated during dev reload: " + registryKey;
  v8::Local<v8::Value> error =
      v8::Exception::Error(ArgConverter::ConvertToV8String(isolate, message));
  for (auto& resolverGlobal : resolvers) {
    v8::Local<v8::Promise::Resolver> resolver = resolverGlobal.Get(isolate);
    if (!resolver.IsEmpty()) {
      resolver->Reject(context, error).FromMaybe(false);
    }
    resolverGlobal.Reset();
  }
}

static void RejectAndClearInvalidatedModuleState(v8::Isolate* isolate,
                                                 v8::Local<v8::Context> context,
                                                 const std::string& registryKey) {
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) return;
  auto& httpDynamicWaiters = moduleState->httpDynamicWaiters;
  moduleState->modulesInFlight.erase(registryKey);

  auto dynamicWaitIt = httpDynamicWaiters.find(registryKey);
  if (dynamicWaitIt != httpDynamicWaiters.end()) {
    std::vector<v8::Global<v8::Promise::Resolver>> resolvers;
    resolvers.swap(dynamicWaitIt->second);
    httpDynamicWaiters.erase(dynamicWaitIt);
    RejectResolversForInvalidation(isolate, context, resolvers, registryKey);
  }
  TNS_DEBUG(Esm, "[resolver][invalidate-state] cleared in-flight state for %s",
                 registryKey.c_str());
}

// ─────────────────────────────────────────────────────────────
// JSON module → synthetic ES module

// Wrap JSON source as an ES module with the parsed value as its default
// export. Shared by the filesystem path and the HTTP path so a served JSON
// module and an imported .json file behave identically; `displayUrl` only
// names the module in stack traces. Handles registry insertion and eager
// evaluation.
static v8::MaybeLocal<v8::Module> CompileJsonTextAsEsModule(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    const std::string& jsonText, const std::string& registryAbsPath,
    const std::string& filePath, const std::string& displayUrl) {
  if (ModuleLoaderStateFor(isolate) == nullptr) {
    return v8::MaybeLocal<v8::Module>();
  }

  // JSON modules are compiled eagerly to kEvaluated, so a registered entry is
  // complete and must be reused — recompiling would mint a second module
  // identity (and namespace) for the same source on every resolve.
  if (loader::IsModuleRegistered(isolate, registryAbsPath)) {
    v8::Local<v8::Module> existing = loader::FindRegisteredModule(isolate, registryAbsPath);
    if (!existing.IsEmpty() && existing->GetStatus() == v8::Module::kEvaluated) {
      return v8::MaybeLocal<v8::Module>(existing);
    }
    loader::RemoveModuleFromRegistry(isolate, registryAbsPath);
  }

  TNS_DEBUG(Esm, "[json] wrapping %s", displayUrl.c_str());

  std::string moduleSource = "export default " + jsonText + ";";
  v8::Local<v8::String> sourceText =
      ArgConverter::ConvertToV8String(isolate, moduleSource);
  const std::string& url = displayUrl;

  v8::Local<v8::String> urlString;
  if (!v8::String::NewFromUtf8(isolate, url.c_str(),
                               v8::NewStringType::kNormal)
           .ToLocal(&urlString)) {
    isolate->ThrowException(v8::Exception::Error(ArgConverter::ConvertToV8String(
        isolate, "Failed to create URL string for JSON module")));
    return v8::MaybeLocal<v8::Module>();
  }

  v8::ScriptOrigin origin(urlString, 0, 0, false, -1, v8::Local<v8::Value>(),
                          false, false, true /* is_module */);
  v8::ScriptCompiler::Source src(sourceText, origin);

  v8::Local<v8::Module> jsonModule;
  if (!v8::ScriptCompiler::CompileModule(isolate, &src).ToLocal(&jsonModule)) {
    isolate->ThrowException(v8::Exception::SyntaxError(
        ArgConverter::ConvertToV8String(isolate, "Failed to compile JSON module")));
    return v8::MaybeLocal<v8::Module>();
  }

  if (!jsonModule->InstantiateModule(context, &ResolveModuleCallback)
           .FromMaybe(false)) {
    return v8::MaybeLocal<v8::Module>();
  }
  v8::MaybeLocal<v8::Value> evalResult = jsonModule->Evaluate(context);
  if (evalResult.IsEmpty()) return v8::MaybeLocal<v8::Module>();

  loader::SetRegisteredModule(isolate, registryAbsPath, jsonModule, filePath);
  return v8::MaybeLocal<v8::Module>(jsonModule);
}

// The filesystem entry point: read the file, then share the wrap.
static v8::MaybeLocal<v8::Module> CompileJsonAsEsModule(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    const std::string& absPath, const std::string& registryKey) {
  Runtime* runtime = Runtime::TryGetRuntime(isolate);
  if (runtime == nullptr) {
    // Resolve-callback contract: an empty return needs an exception scheduled,
    // and a C++ throw here would unwind through InstantiateModule.
    isolate->ThrowException(v8::Exception::Error(ArgConverter::ConvertToV8String(
        isolate, "Cannot read JSON module " + absPath + ": the isolate has no runtime")));
    return v8::MaybeLocal<v8::Module>();
  }
  const std::string jsonText = runtime->ReadFileText(absPath);
  return CompileJsonTextAsEsModule(
      isolate, context, jsonText, registryKey, absPath,
      loader::ReportedModuleUrl(registryKey, loader::LoaderConfigFor(isolate)));
}

// ─────────────────────────────────────────────────────────────
// ResolveModuleCallback — invoked by V8 to resolve `import X from '<spec>'`.
//
// Every resolution decision belongs to loader::ResolveModuleSpecifier, shared
// with the graph walk and import(); what stays here is the V8-facing half — serving builtins,
// delegating HTTP, and compiling + registering a file.

static v8::MaybeLocal<v8::Module> LoadResolvedModule(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    const ModuleResolution& resolution);

v8::MaybeLocal<v8::Module> ResolveModuleCallback(
    v8::Local<v8::Context> context, v8::Local<v8::String> specifier,
    v8::Local<v8::FixedArray> /*import_assertions*/,
    v8::Local<v8::Module> referrer) {
  v8::Isolate* isolate = v8::Isolate::GetCurrent();
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) {
    return v8::MaybeLocal<v8::Module>();
  }

  const std::optional<std::string> spec = ModuleSpecifierUtf8(isolate, specifier);
  if (!spec.has_value()) {
    isolate->ThrowException(v8::Exception::Error(
        ArgConverter::ConvertToV8String(isolate, NulSpecifierMessage(isolate, specifier))));
    return v8::MaybeLocal<v8::Module>();
  }
  const std::string& rawSpec = *spec;
  if (rawSpec.empty()) return v8::MaybeLocal<v8::Module>();

  const std::string referrerKey = loader::FindKeyForModule(isolate, referrer);
  return LoadResolvedModule(isolate, context,
                            loader::ResolveModuleSpecifier(isolate, rawSpec, referrerKey));
}

// The loading half of resolution: everything that happens once a specifier has
// become a ModuleResolution. Split out so dynamic import() can route an
// already-resolved specifier here instead of resolving the string a second
// time — resolving twice would apply the import map twice, and the second pass
// has no referrer, so the two passes need not even agree.
static v8::MaybeLocal<v8::Module> LoadResolvedModule(
    v8::Isolate* isolate, v8::Local<v8::Context> context,
    const ModuleResolution& resolution) {
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) {
    return v8::MaybeLocal<v8::Module>();
  }

  switch (resolution.kind) {
    case ModuleResolution::Kind::kBuiltin: {
      v8::Local<v8::Module> builtin;
      if (NsBuiltinModules::GetModule(context, resolution.specifier)
              .ToLocal(&builtin)) {
        return v8::MaybeLocal<v8::Module>(builtin);
      }
      if (!NsBuiltinModules::IsRegistered(resolution.specifier)) {
        isolate->ThrowException(
            v8::Exception::Error(ArgConverter::ConvertToV8String(
                isolate,
                NsBuiltinModules::NotFoundMessage(resolution.specifier))));
      }
      return v8::MaybeLocal<v8::Module>();
    }
    case ModuleResolution::Kind::kHttp:
      // Security: HttpFetchModule gates remote module access centrally.
      return LoadHttpModuleForUrl(isolate, context, resolution.url);
    case ModuleResolution::Kind::kUnresolved:
    case ModuleResolution::Kind::kBlob: {
      // Surfaced as an exception rather than left to ReadFileText, which would
      // abort trying to open a directory. Only import() serves a blob: URL.
      isolate->ThrowException(v8::Exception::Error(ArgConverter::ConvertToV8String(
          isolate, UnresolvedModuleMessage(resolution))));
      return v8::MaybeLocal<v8::Module>();
    }
    case ModuleResolution::Kind::kFile:
      break;
  }

  const std::string& absPath = resolution.path;
  const std::string& registryKey = resolution.key;

  // JSON module: compile a synthetic ESM.
  if (EndsWith(absPath, ".json")) {
    return CompileJsonAsEsModule(isolate, context, absPath, registryKey);
  }

  // Reuse any live, non-errored registry entry. The resolver never evaluates,
  // so an unfinished entry (kUninstantiated / kInstantiating / kEvaluating)
  // simply rejoins the graph V8 is currently linking — that is how import
  // cycles terminate, the same way Node/Blink break them with the module-map
  // self-insert.
  if (loader::IsModuleRegistered(isolate, registryKey)) {
    v8::Local<v8::Module> existing = loader::FindRegisteredModule(isolate, registryKey);
    if (!existing.IsEmpty() && existing->GetStatus() != v8::Module::kErrored) {
      TNS_DEBUG(Esm, "[resolver] cache hit %s (status=%s)", registryKey.c_str(),
                     ModuleStatusToString(existing->GetStatus()));
      return v8::MaybeLocal<v8::Module>(existing);
    }
    RemoveModuleFromRegistry(isolate, registryKey);
  }

  // A background load of this module that has finished is finalized here.
  // One still running is not waited for: this may be V8's resolve callback,
  // which cannot pump the loop, and a compile on the pool can block on a GC
  // only this thread performs. The module is compiled inline instead, and the
  // job's result is dropped in favor of this registration when it lands.
  auto jobIt = moduleState->fileJobs.find(registryKey);
  if (jobIt != moduleState->fileJobs.end() &&
      jobIt->second->ready.load(std::memory_order_acquire)) {
    const std::shared_ptr<FileModuleJob> job = jobIt->second;
    FinalizeFileModuleJob(isolate, context, *moduleState, *job);
    v8::Local<v8::Module> mod = loader::FindRegisteredModule(isolate, registryKey);
    if (!mod.IsEmpty() && mod->GetStatus() != v8::Module::kErrored) {
      return v8::MaybeLocal<v8::Module>(mod);
    }
  }

  // Compile + register only — never instantiate or evaluate here. V8 is
  // instantiating the importer and continues the graph walk by resolving this
  // module's own requests next; evaluating inside the resolver would run
  // dependencies in resolver order instead of the spec's evaluation order.
  TNS_DEBUG(Esm, "[resolver] -> compile-register %s", registryKey.c_str());
  try {
    v8::Local<v8::Module> mod;
    if (!tns::ModuleInternal::CompileFileEsModule(isolate, absPath, resolution.query)
             .ToLocal(&mod)) {
      // The compile exception is pending on the isolate; V8 fails the
      // importer's instantiation with it.
      return v8::MaybeLocal<v8::Module>();
    }
    loader::SetRegisteredModule(isolate, registryKey, mod, absPath);
    return v8::MaybeLocal<v8::Module>(mod);
  } catch (NativeScriptException& ex) {
    TNS_DEBUG(Esm, "[resolver] failed to compile '%s' -> '%s'",
              resolution.specifier.c_str(), absPath.c_str());
    ex.ReThrowToV8();
    return v8::MaybeLocal<v8::Module>();
  } catch (nativescript::common::JsError& ex) {
    TNS_DEBUG(Esm, "[resolver] failed to compile '%s' -> '%s'",
              resolution.specifier.c_str(), absPath.c_str());
    ex.ThrowToV8(isolate);
    return v8::MaybeLocal<v8::Module>();
  } catch (nativescript::common::Terminated& ex) {
    ex.ThrowToV8(isolate);
    return v8::MaybeLocal<v8::Module>();
  }
}

// ─────────────────────────────────────────────────────────────
// FinishHttpDynamicImport
//
// Called on the JS thread once the async graph walk has fetched (and
// registered as uninstantiated) the transitive closure for an HTTP dynamic
// import. Instantiates + evaluates the root and settles all queued
// dynamic-import waiters. Top-level await is fanned out to a Then handler so
// waiters only settle after the returned promise settles.
static void FinishHttpDynamicImport(v8::Isolate* isolate,
                                    v8::Local<v8::Context> context,
                                    const std::string& key,
                                    const std::string& requestUrl) {
  if (LogCategoryEnabled(LogCategory::Esm)) {
    if (ModuleLoaderStateFor(isolate) != nullptr && !loader::IsModuleRegistered(isolate, key)) {
      TNS_DEBUG(Esm, "[graph][fallback-sync-load] root missed walk: %s",
                     key.c_str());
    }
  }
  // The loader throws the classifier's reason (status, MIME or transport) on
  // failure; catch it here so it becomes the waiters' rejection instead of a
  // generic message left beside a pending exception.
  v8::TryCatch tcLoad(isolate);
  v8::MaybeLocal<v8::Module> modMaybe =
      LoadHttpModuleForUrl(isolate, context, requestUrl);
  if (!modMaybe.IsEmpty()) {
    v8::Local<v8::Module> mod;
    if (modMaybe.ToLocal(&mod)) {
      if (mod->GetStatus() == v8::Module::kUninstantiated) {
        v8::TryCatch tcInstantiate(isolate);
        if (!mod->InstantiateModule(context, &ResolveModuleCallback)
                 .FromMaybe(false)) {
          RemoveModuleFromRegistry(isolate, key);
          v8::Local<v8::Value> reason =
              BuildModuleFailureReason(isolate, tcInstantiate,
                                       "Instantiation failed (http-loader)",
                                       requestUrl);
          tcInstantiate.Reset();
          RejectHttpDynamicWaiters(isolate, context, key, reason);
          return;
        }
      }

      if (IsModuleEvaluationInProgress(mod->GetStatus())) {
        TNS_DEBUG(Esm,
               "[dyn-import][http-loader] waiting on existing evaluation for %s status=%s",
               key.c_str(), ModuleStatusToString(mod->GetStatus()));
        return;
      }

      if (mod->GetStatus() != v8::Module::kEvaluated) {
        v8::Local<v8::Value> evalResult;
        {
          v8::TryCatch tcEvaluate(isolate);
          if (!mod->Evaluate(context).ToLocal(&evalResult)) {
            RemoveModuleFromRegistry(isolate, key);
            v8::Local<v8::Value> reason =
                BuildModuleFailureReason(isolate, tcEvaluate,
                                         "Evaluation failed (http-loader)",
                                         requestUrl);
            tcEvaluate.Reset();
            RejectHttpDynamicWaiters(isolate, context, key, reason);
            return;
          }
        }
        if (!evalResult.IsEmpty() && evalResult->IsPromise()) {
          v8::Local<v8::Promise> p = evalResult.As<v8::Promise>();
          struct EvalWaitData2 {
            std::string key;
            v8::Global<v8::Context> ctx;
            v8::Global<v8::Module> mod;
          };
          auto* data2 = new EvalWaitData2{
              key, v8::Global<v8::Context>(isolate, context),
              v8::Global<v8::Module>(isolate, mod)};
          auto onFulfilled2 = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
            v8::Isolate* iso = info.GetIsolate();
            v8::HandleScope hs(iso);
            if (!info.Data()->IsExternal()) return;
            auto* d = static_cast<EvalWaitData2*>(
                info.Data().As<v8::External>()->Value(
                    v8::kExternalPointerTypeTagDefault));
            v8::Local<v8::Context> ctx = d->ctx.Get(iso);
            std::string keyLocal = d->key;
            v8::Local<v8::Module> modLocal = d->mod.Get(iso);
            ResolveHttpDynamicWaiters(iso, ctx, keyLocal, modLocal);
            delete d;
          };
          auto onRejected2 = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
            v8::Isolate* iso = info.GetIsolate();
            v8::HandleScope hs(iso);
            if (!info.Data()->IsExternal()) return;
            auto* d = static_cast<EvalWaitData2*>(
                info.Data().As<v8::External>()->Value(
                    v8::kExternalPointerTypeTagDefault));
            v8::Local<v8::Context> ctx = d->ctx.Get(iso);
            std::string keyLocal = d->key;
            v8::Local<v8::Value> reason =
                (info.Length() > 0)
                    ? info[0]
                    : v8::Exception::Error(ArgConverter::ConvertToV8String(
                          iso, "Evaluation failed (http-loader TLA)"));
            if (LogCategoryEnabled(LogCategory::Esm)) {
              v8::String::Utf8Value r(iso, reason);
              if (*r) {
                TNS_DEBUG(Esm, "[dyn-import][http-loader][tla] rejected: %s", *r);
              }
            }
            RejectHttpDynamicWaiters(iso, ctx, keyLocal, reason);
            delete d;
          };
          v8::Local<v8::FunctionTemplate> thenFulfillTpl2 =
              v8::FunctionTemplate::New(
                  isolate, onFulfilled2,
                  v8::External::New(isolate, data2,
                                    v8::kExternalPointerTypeTagDefault));
          v8::Local<v8::Function> thenFulfill2 =
              thenFulfillTpl2->GetFunction(context).ToLocalChecked();
          v8::Local<v8::FunctionTemplate> thenRejectTpl2 =
              v8::FunctionTemplate::New(
                  isolate, onRejected2,
                  v8::External::New(isolate, data2,
                                    v8::kExternalPointerTypeTagDefault));
          v8::Local<v8::Function> thenReject2 =
              thenRejectTpl2->GetFunction(context).ToLocalChecked();
          p->Then(context, thenFulfill2, thenReject2)
              .FromMaybe(v8::Local<v8::Promise>());
          return;
        }
      }
      ResolveHttpDynamicWaiters(isolate, context, key, mod);
      return;
    }
  }
  v8::Local<v8::Value> reason =
      tcLoad.HasCaught()
          ? tcLoad.Exception()
          : v8::Exception::Error(ArgConverter::ConvertToV8String(
                isolate, "HTTP fetch/compile failed: " + requestUrl));
  tcLoad.Reset();
  RejectHttpDynamicWaiters(isolate, context, key, reason);
}

// Links and evaluates the module `resolution` names for an import() and
// settles `resolver` with the outcome. For a file module this runs once its
// graph walk has ended; the walk leaves JSON, and any module it could not
// compile, to the load below, which also replaces an errored registry entry,
// and a compile failure is what the promise rejects with.
static void SettleDynamicImport(v8::Isolate* isolate, v8::Local<v8::Context> context,
                                const ModuleResolution& resolution,
                                v8::Local<v8::Promise::Resolver> resolver,
                                const std::string& rawSpec,
                                const std::string& normalizedSpec) {
  v8::HandleScope handleScope(isolate);
  try {
    v8::TryCatch resolveTc(isolate);
    v8::MaybeLocal<v8::Module> maybeModule =
        LoadResolvedModule(isolate, context, resolution);
    TNS_DEBUG(Esm, "[dyn-import][resolver-call] raw=%s resolved=%s",
                   rawSpec.c_str(), normalizedSpec.c_str());
    if (maybeModule.IsEmpty()) {
      if (resolveTc.HasCaught()) {
        v8::Local<v8::Value> resolveError = resolveTc.Exception();
        resolveTc.Reset();
        resolver->Reject(context, resolveError).FromMaybe(false);
        return;
      } else {
        std::string msg = "Module resolution failed for dynamic import: ";
        msg += normalizedSpec.empty() ? "<empty>" : normalizedSpec;
        resolver
            ->Reject(context, v8::Exception::Error(
                                  ArgConverter::ConvertToV8String(isolate, msg)))
            .FromMaybe(false);
        return;
      }
    }

    v8::Local<v8::Module> module = maybeModule.ToLocalChecked();

    if (module->GetStatus() == v8::Module::kUninstantiated) {
      v8::TryCatch ictc(isolate);
      if (!module->InstantiateModule(context, &ResolveModuleCallback)
               .FromMaybe(false)) {
        TNS_DEBUG(Esm, "[dyn-import] instantiate failed %s",
                       normalizedSpec.c_str());
        std::string msg =
            std::string("Failed to instantiate module: ") + normalizedSpec;
        if (ictc.HasCaught()) {
          std::string exStr = ArgConverter::ToString(isolate, ictc.Exception());
          if (!exStr.empty()) {
            msg.append(" — ");
            msg.append(exStr);
          }
        }
        ictc.Reset();
        resolver
            ->Reject(context, v8::Exception::Error(
                                  ArgConverter::ConvertToV8String(isolate, msg)))
            .FromMaybe(false);
        return;
      }
    }

    // Evaluate() even when V8 reports kEvaluated: a module whose top-level
    // await is still pending reports that too, and Evaluate() hands back its
    // existing top-level capability, so this import settles with the
    // in-flight evaluation rather than ahead of it.
    {
      v8::Local<v8::Value> evalResult;
      if (!module->Evaluate(context).ToLocal(&evalResult)) {
        TNS_DEBUG(Esm, "[dyn-import] evaluation failed %s",
                       normalizedSpec.c_str());
        v8::Local<v8::Value> ex = BuildModuleFailureReason(
            isolate, resolveTc, "Evaluation failed for module", normalizedSpec);
        resolveTc.Reset();
        resolver->Reject(context, ex).FromMaybe(false);
        return;
      }
      if (!evalResult.IsEmpty() && evalResult->IsPromise()) {
        v8::Local<v8::Promise> p = evalResult.As<v8::Promise>();
        struct DynEvalData {
          v8::Global<v8::Context> ctx;
          v8::Global<v8::Module> mod;
          v8::Global<v8::Promise::Resolver> res;
        };
        auto* d = new DynEvalData{
            v8::Global<v8::Context>(isolate, context),
            v8::Global<v8::Module>(isolate, module),
            v8::Global<v8::Promise::Resolver>(isolate, resolver)};
        auto onFulfilled = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
          v8::Isolate* iso = info.GetIsolate();
          v8::HandleScope hs(iso);
          if (!info.Data()->IsExternal()) return;
          auto* d = static_cast<DynEvalData*>(
              info.Data().As<v8::External>()->Value(
                  v8::kExternalPointerTypeTagDefault));
          v8::Local<v8::Context> ctx = d->ctx.Get(iso);
          v8::Local<v8::Module> modLocal = d->mod.Get(iso);
          v8::Local<v8::Promise::Resolver> res = d->res.Get(iso);
          TNS_DEBUG(Esm, "[dyn-import][tla] fulfilled, resolving namespace");
          if (!res.IsEmpty())
            res->Resolve(ctx, modLocal->GetModuleNamespace()).FromMaybe(false);
          delete d;
        };
        auto onRejected = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
          v8::Isolate* iso = info.GetIsolate();
          v8::HandleScope hs(iso);
          if (!info.Data()->IsExternal()) return;
          auto* d = static_cast<DynEvalData*>(
              info.Data().As<v8::External>()->Value(
                  v8::kExternalPointerTypeTagDefault));
          v8::Local<v8::Context> ctx = d->ctx.Get(iso);
          v8::Local<v8::Promise::Resolver> res = d->res.Get(iso);
          v8::Local<v8::Value> reason =
              (info.Length() > 0)
                  ? info[0]
                  : v8::Exception::Error(ArgConverter::ConvertToV8String(
                        iso, "Evaluation failed (TLA)"));
          if (LogCategoryEnabled(LogCategory::Esm)) {
            v8::String::Utf8Value r(iso, reason);
            if (*r) {
              TNS_DEBUG(Esm, "[dyn-import][tla] rejected: %s", *r);
            }
          }
          if (!res.IsEmpty()) res->Reject(ctx, reason).FromMaybe(false);
          delete d;
        };
        v8::Local<v8::FunctionTemplate> fulfillTpl = v8::FunctionTemplate::New(
            isolate, onFulfilled,
            v8::External::New(isolate, d, v8::kExternalPointerTypeTagDefault));
        v8::Local<v8::Function> fulfill =
            fulfillTpl->GetFunction(context).ToLocalChecked();
        v8::Local<v8::FunctionTemplate> rejectTpl = v8::FunctionTemplate::New(
            isolate, onRejected,
            v8::External::New(isolate, d, v8::kExternalPointerTypeTagDefault));
        v8::Local<v8::Function> reject =
            rejectTpl->GetFunction(context).ToLocalChecked();
        p->Then(context, fulfill, reject).FromMaybe(v8::Local<v8::Promise>());
        return;
      }
    }

    // Final verify before resolving for non-HTTP paths.
    v8::Local<v8::Value> nsFinal = module->GetModuleNamespace();
    if (nsFinal->IsObject()) {
      v8::Local<v8::Object> o = nsFinal.As<v8::Object>();
      v8::TryCatch tc3(isolate);
      v8::Local<v8::Value> defVal;
      if (!o->Get(context, ArgConverter::ConvertToV8String(isolate, "default"))
               .ToLocal(&defVal)) {
        TNS_DEBUG(Esm,
               "[dyn-import][verify] ns.default threw after eval (generic) %s",
               normalizedSpec.c_str());
        v8::Local<v8::Value> tdzError =
            tc3.HasCaught()
                ? tc3.Exception()
                : v8::Exception::Error(ArgConverter::ConvertToV8String(
                      isolate, "TDZ on default after eval (generic)"));
        tc3.Reset();
        resolver->Reject(context, tdzError).FromMaybe(false);
        return;
      }
    }
    {
      // Resolving reads `then` off the namespace; a module exporting `then`
      // can make that read throw (TDZ in a cycle) — that is the importer's
      // rejection, never a CHECK.
      v8::TryCatch tcResolve(isolate);
      if (resolver->Resolve(context, module->GetModuleNamespace()).IsNothing()) {
        v8::Local<v8::Value> reason =
            tcResolve.HasCaught()
                ? tcResolve.Exception()
                : v8::Exception::Error(ArgConverter::ConvertToV8String(
                      isolate,
                      "Cannot resolve the namespace of " + normalizedSpec));
        tcResolve.Reset();
        resolver->Reject(context, reason).FromMaybe(false);
        return;
      }
    }
    TNS_DEBUG(Esm, "[dyn-import] resolved %s", normalizedSpec.c_str());
  } catch (NativeScriptException& ex) {
    TNS_DEBUG(Esm, "[dyn-import] native failed %s", normalizedSpec.c_str());
    // The failure is delivered through the promise, so it must not also be
    // left pending on the isolate: the exception is caught back out of
    // ReThrowToV8 and becomes the rejection reason instead.
    v8::TryCatch nativeTc(isolate);
    ex.ReThrowToV8();
    v8::Local<v8::Value> error =
        nativeTc.HasCaught()
            ? nativeTc.Exception()
            : v8::Exception::Error(ArgConverter::ConvertToV8String(
                  isolate, "Native error during dynamic import"));
    nativeTc.Reset();
    resolver->Reject(context, error).FromMaybe(false);
  } catch (nativescript::common::JsError& ex) {
    TNS_DEBUG(Esm, "[dyn-import] native failed %s", normalizedSpec.c_str());
    v8::Local<v8::Value> error = ex.ToV8(isolate);
    if (!error.IsEmpty()) {
      resolver->Reject(context, error).FromMaybe(false);
    }
  } catch (nativescript::common::Terminated& ex) {
    v8::TryCatch terminatedTc(isolate);
    ex.ThrowToV8(isolate);
    if (terminatedTc.HasCaught()) {
      v8::Local<v8::Value> error = terminatedTc.Exception();
      terminatedTc.Reset();
      resolver->Reject(context, error).FromMaybe(false);
    }
  }
}

// ─────────────────────────────────────────────────────────────
// ImportModuleDynamicallyCallback — host callback for `import()` expressions.
//
// Structure: builtins → one pass through the shared resolution seam → blob URL
// path → HTTP fast path (with coalescing + cache) → local module load →
// instantiate/evaluate/TLA settle.
v8::MaybeLocal<v8::Promise> ImportModuleDynamicallyCallback(
    v8::Local<v8::Context> context, v8::Local<v8::Data> /*host_defined_options*/,
    v8::Local<v8::Value> resource_name, v8::Local<v8::String> specifier,
    v8::Local<v8::FixedArray> /*import_assertions*/) {
  v8::Isolate* isolate = v8::Isolate::GetCurrent();
  auto* moduleState = ModuleLoaderStateFor(isolate);
  if (moduleState == nullptr) {
    return v8::MaybeLocal<v8::Promise>();
  }
  auto& modulesInFlight = moduleState->modulesInFlight;
  auto& httpDynamicWaiters = moduleState->httpDynamicWaiters;

  const std::optional<std::string> specUtf8 = ModuleSpecifierUtf8(isolate, specifier);
  if (!specUtf8.has_value()) {
    v8::EscapableHandleScope nulScope(isolate);
    v8::Local<v8::Promise::Resolver> nulResolver;
    if (!v8::Promise::Resolver::New(context).ToLocal(&nulResolver)) {
      return v8::MaybeLocal<v8::Promise>();
    }
    nulResolver
        ->Reject(context, v8::Exception::Error(ArgConverter::ConvertToV8String(
                              isolate, NulSpecifierMessage(isolate, specifier))))
        .FromMaybe(false);
    return nulScope.Escape(nulResolver->GetPromise());
  }
  std::string rawSpec = *specUtf8;
  TNS_DEBUG(Esm, "[dyn-import] -> %s", rawSpec.c_str());
  if (LogCategoryEnabled(LogCategory::Esm)) {
    v8::Local<v8::Value> resName = resource_name;
    if (!resName.IsEmpty() && resName->IsString()) {
      v8::String::Utf8Value rn(isolate, resName);
      if (*rn) {
        TNS_DEBUG(Esm, "[dyn-import][referrer] %s", *rn);
      }
    }
  }

  // Builtin modules never touch the loader below; the namespace comes straight
  // from the realm's synthetic module.
  if (loader::IsBuiltinModuleSpecifier(rawSpec)) {
    v8::EscapableHandleScope builtinScope(isolate);
    v8::Local<v8::Promise::Resolver> builtinResolver;
    if (!v8::Promise::Resolver::New(context).ToLocal(&builtinResolver)) {
      return v8::MaybeLocal<v8::Promise>();
    }
    v8::TryCatch tc(isolate);
    v8::Local<v8::Module> builtin;
    if (NsBuiltinModules::GetModule(context, rawSpec).ToLocal(&builtin)) {
      builtinResolver->Resolve(context, builtin->GetModuleNamespace())
          .FromMaybe(false);
    } else {
      v8::Local<v8::Value> error =
          tc.HasCaught()
              ? tc.Exception()
              : v8::Exception::Error(ArgConverter::ConvertToV8String(
                    isolate, NsBuiltinModules::NotFoundMessage(rawSpec)));
      // Reject must not run with a pending exception on the isolate.
      tc.Reset();
      builtinResolver->Reject(context, error).FromMaybe(false);
    }
    return builtinScope.Escape(builtinResolver->GetPromise());
  }

  // The specifier reaches the shared seam verbatim. Whether its query is
  // identity (a served module) or noise (a file) is the seam's decision, made
  // the same way for a static import and an import().
  std::string normalizedSpec = rawSpec;

  v8::EscapableHandleScope scope(isolate);

  v8::Local<v8::Promise::Resolver> resolver;
  if (!v8::Promise::Resolver::New(context).ToLocal(&resolver)) {
    return v8::MaybeLocal<v8::Promise>();
  }

  // ── Resolution for dynamic import() ──
  // The specifier goes through the shared seam exactly once, with the referrer
  // key taken from the host-supplied resource name and canonicalized the way
  // the registry keys it: a scope matches an import() exactly as it matches a
  // static import from the same module. Everything below routes THIS
  // resolution — re-resolving the string further down would run the import map
  // a second time, and that pass would have no referrer.
  std::string dynamicReferrerKey;
  if (!resource_name.IsEmpty() && resource_name->IsString()) {
    v8::String::Utf8Value resourceUtf8(isolate, resource_name);
    if (*resourceUtf8) {
      dynamicReferrerKey = ReferrerKeyFromOrigin(isolate, *resourceUtf8);
    }
  }
  const ModuleResolution dynamicResolution =
      loader::ResolveModuleSpecifier(isolate, normalizedSpec, dynamicReferrerKey);
  if (!dynamicResolution.blocked.empty()) {
    resolver
        ->Reject(context, v8::Exception::Error(ArgConverter::ConvertToV8String(
                              isolate, UnresolvedModuleMessage(dynamicResolution))))
        .FromMaybe(false);
    return scope.Escape(resolver->GetPromise());
  }
  if (!dynamicResolution.specifier.empty() &&
      dynamicResolution.specifier != normalizedSpec) {
    normalizedSpec = dynamicResolution.specifier;
    TNS_DEBUG(Esm, "[dyn-import][import-map] rewrite: %s -> %s",
                   rawSpec.c_str(), normalizedSpec.c_str());
  }
  // Whatever resolves to an http(s) URL continues as the URL the resolver
  // spelled, through the HTTP path.
  if (dynamicResolution.kind == ModuleResolution::Kind::kHttp &&
      !dynamicResolution.url.empty() &&
      dynamicResolution.url != normalizedSpec) {
    TNS_DEBUG(Esm, "[dyn-import][http-rel] %s -> %s", normalizedSpec.c_str(),
                   dynamicResolution.url.c_str());
    normalizedSpec = dynamicResolution.url;
  }

  // A blob URL is looked up, and keyed, the way the File API resolves it:
  // without its fragment, with its query.
  if (dynamicResolution.kind == ModuleResolution::Kind::kBlob) {
    normalizedSpec = dynamicResolution.url;
  }

  try {
    // ── Blob URL support (e.g. blob:nativescript/<uuid>) ──
    // Retrieve the blob content from the global BLOB_STORE via
    // URL.InternalAccessor.getData() (installed by Android's blob-url.js) and
    // compile it as an ES module.
    if (dynamicResolution.kind == ModuleResolution::Kind::kBlob &&
        StartsWith(normalizedSpec, "blob:nativescript/")) {
      const std::string blobRegistryKey = loader::RegistryKeyFor(isolate, normalizedSpec);
      TNS_DEBUG(Esm, "[dyn-import][blob] trying blob URL %s key=%s",
                     normalizedSpec.c_str(), blobRegistryKey.c_str());

      if (loader::IsModuleRegistered(isolate, blobRegistryKey)) {
        v8::Local<v8::Module> existing = loader::FindRegisteredModule(isolate, blobRegistryKey);
        if (!existing.IsEmpty()) {
          v8::Module::Status existingStatus = existing->GetStatus();
          TNS_DEBUG(Esm, "[dyn-import][blob-cache] hit %s status=%s",
                         blobRegistryKey.c_str(),
                         ModuleStatusToString(existingStatus));
          if (existingStatus == v8::Module::kErrored) {
            RemoveModuleFromRegistry(isolate, blobRegistryKey);
          } else if (IsModuleEvaluationInProgress(existingStatus)) {
            modulesInFlight.insert(blobRegistryKey);
            httpDynamicWaiters[blobRegistryKey].emplace_back(isolate, resolver);
            TNS_DEBUG(Esm,
                   "[dyn-import][blob-await] queued waiter for %s status=%s",
                   blobRegistryKey.c_str(), ModuleStatusToString(existingStatus));
            return scope.Escape(resolver->GetPromise());
          } else {
            resolver->Resolve(context, existing->GetModuleNamespace())
                .FromMaybe(false);
            return scope.Escape(resolver->GetPromise());
          }
        } else {
          RemoveModuleFromRegistry(isolate, blobRegistryKey);
        }
      }

      if (modulesInFlight.find(blobRegistryKey) != modulesInFlight.end()) {
        TNS_DEBUG(Esm, "[dyn-import][blob] coalesce in-flight %s",
                       blobRegistryKey.c_str());
        httpDynamicWaiters[blobRegistryKey].emplace_back(isolate, resolver);
        return scope.Escape(resolver->GetPromise());
      }

      modulesInFlight.insert(blobRegistryKey);
      httpDynamicWaiters[blobRegistryKey].emplace_back(isolate, resolver);

      v8::TryCatch tc(isolate);
      v8::Local<v8::Object> globalObj = context->Global();

      v8::Local<v8::Value> urlCtorVal;
      if (!globalObj
               ->Get(context, ArgConverter::ConvertToV8String(isolate, "URL"))
               .ToLocal(&urlCtorVal) ||
          !urlCtorVal->IsFunction()) {
        TNS_DEBUG(Esm, "[dyn-import][blob] URL constructor not found");
        RejectHttpDynamicWaiters(
            isolate, context, blobRegistryKey,
            v8::Exception::Error(ArgConverter::ConvertToV8String(
                isolate, "URL constructor not available")));
        return scope.Escape(resolver->GetPromise());
      }
      v8::Local<v8::Object> urlCtor = urlCtorVal.As<v8::Object>();

      v8::Local<v8::Value> internalAccessorVal;
      if (!urlCtor
               ->Get(context, ArgConverter::ConvertToV8String(isolate,
                                                              "InternalAccessor"))
               .ToLocal(&internalAccessorVal) ||
          !internalAccessorVal->IsObject()) {
        TNS_DEBUG(Esm, "[dyn-import][blob] URL.InternalAccessor not found");
        RejectHttpDynamicWaiters(
            isolate, context, blobRegistryKey,
            v8::Exception::Error(ArgConverter::ConvertToV8String(
                isolate, "URL.InternalAccessor not available")));
        return scope.Escape(resolver->GetPromise());
      }
      v8::Local<v8::Object> internalAccessor =
          internalAccessorVal.As<v8::Object>();

      v8::Local<v8::Value> getDataVal;
      if (!internalAccessor
               ->Get(context,
                     ArgConverter::ConvertToV8String(isolate, "getData"))
               .ToLocal(&getDataVal) ||
          !getDataVal->IsFunction()) {
        TNS_DEBUG(Esm, "[dyn-import][blob] URL.InternalAccessor.getData not found");
        RejectHttpDynamicWaiters(
            isolate, context, blobRegistryKey,
            v8::Exception::Error(ArgConverter::ConvertToV8String(
                isolate, "URL.InternalAccessor.getData not available")));
        return scope.Escape(resolver->GetPromise());
      }
      v8::Local<v8::Function> getDataFn = getDataVal.As<v8::Function>();

      v8::Local<v8::Value> urlArg =
          ArgConverter::ConvertToV8String(isolate, normalizedSpec);
      v8::Local<v8::Value> blobDataVal;
      if (!getDataFn->Call(context, internalAccessor, 1, &urlArg)
               .ToLocal(&blobDataVal) ||
          blobDataVal->IsNullOrUndefined()) {
        TNS_DEBUG(Esm, "[dyn-import][blob] blob not found in BLOB_STORE: %s",
                       normalizedSpec.c_str());
        std::string msg = "Blob not found: " + normalizedSpec;
        RejectHttpDynamicWaiters(
            isolate, context, blobRegistryKey,
            v8::Exception::Error(ArgConverter::ConvertToV8String(isolate, msg)));
        return scope.Escape(resolver->GetPromise());
      }

      if (!blobDataVal->IsObject()) {
        TNS_DEBUG(Esm, "[dyn-import][blob] blob data is not an object");
        RejectHttpDynamicWaiters(
            isolate, context, blobRegistryKey,
            v8::Exception::Error(
                ArgConverter::ConvertToV8String(isolate, "Invalid blob data")));
        return scope.Escape(resolver->GetPromise());
      }
      v8::Local<v8::Object> blobData = blobDataVal.As<v8::Object>();

      v8::Local<v8::Value> blobVal;
      if (!blobData
               ->Get(context, ArgConverter::ConvertToV8String(isolate, "blob"))
               .ToLocal(&blobVal) ||
          !blobVal->IsObject()) {
        TNS_DEBUG(Esm, "[dyn-import][blob] blob property not found");
        RejectHttpDynamicWaiters(
            isolate, context, blobRegistryKey,
            v8::Exception::Error(ArgConverter::ConvertToV8String(
                isolate, "Blob object not found")));
        return scope.Escape(resolver->GetPromise());
      }
      v8::Local<v8::Object> blobObj = blobVal.As<v8::Object>();

      v8::Local<v8::Value> textFnVal;
      if (!blobObj
               ->Get(context, ArgConverter::ConvertToV8String(isolate, "text"))
               .ToLocal(&textFnVal) ||
          !textFnVal->IsFunction()) {
        TNS_DEBUG(Esm, "[dyn-import][blob] Blob.text() not available");
        RejectHttpDynamicWaiters(
            isolate, context, blobRegistryKey,
            v8::Exception::Error(ArgConverter::ConvertToV8String(
                isolate, "Blob.text() not available")));
        return scope.Escape(resolver->GetPromise());
      }
      v8::Local<v8::Function> textFn = textFnVal.As<v8::Function>();

      // Keep the two failure modes distinct — a throw out of text() and a
      // non-thenable return — and carry the thrown value's text into the
      // rejection to preserve diagnostics.
      v8::Local<v8::Value> textResultVal;
      std::string textFailure;
      {
        v8::TryCatch textTc(isolate);
        if (!textFn->Call(context, blobObj, 0, nullptr)
                 .ToLocal(&textResultVal)) {
          textFailure = "Blob.text() threw";
          if (textTc.HasCaught()) {
            v8::String::Utf8Value thrown(isolate, textTc.Exception());
            if (*thrown) {
              textFailure += std::string(": ") + *thrown;
            }
          }
        }
      }

      v8::Local<v8::Promise> textPromise;
      if (textFailure.empty() &&
          !AdoptThenable(isolate, context, textResultVal).ToLocal(&textPromise)) {
        textFailure = "Blob.text() did not return a thenable";
      }
      if (!textFailure.empty()) {
        TNS_DEBUG(Esm, "[dyn-import][blob] %s", textFailure.c_str());
        RejectHttpDynamicWaiters(
            isolate, context, blobRegistryKey,
            v8::Exception::Error(
                ArgConverter::ConvertToV8String(isolate, textFailure)));
        return scope.Escape(resolver->GetPromise());
      }

      struct BlobImportData {
        v8::Global<v8::Context> ctx;
        std::string blobUrl;
        std::string registryKey;
      };
      auto* data = new BlobImportData{v8::Global<v8::Context>(isolate, context),
                                       normalizedSpec, blobRegistryKey};

      auto onFulfilled = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
        v8::Isolate* iso = info.GetIsolate();
        v8::HandleScope hs(iso);
        if (!info.Data()->IsExternal()) return;
        auto* d = static_cast<BlobImportData*>(
            info.Data().As<v8::External>()->Value(
                v8::kExternalPointerTypeTagDefault));
        v8::Local<v8::Context> ctx = d->ctx.Get(iso);

        if (info.Length() < 1 || !info[0]->IsString()) {
          RejectHttpDynamicWaiters(iso, ctx, d->registryKey,
                                   v8::Exception::Error(
                                       ArgConverter::ConvertToV8String(
                                           iso, "Blob text is not a string")));
          delete d;
          return;
        }

        v8::String::Utf8Value codeUtf8(iso, info[0]);
        std::string code = *codeUtf8 ? *codeUtf8 : "";

        TNS_DEBUG(Esm, "[dyn-import][blob] compiling blob module, code length=%zu",
                       code.size());

        v8::Local<v8::Module> mod;
        bool compiled = false;
        std::string compileError;
        {
          // A pending exception would escape this callback into V8's promise
          // machinery; the waiters are this path's failure channel.
          v8::TryCatch tcCompile(iso);
          compiled = CompileModuleForResolveRegisterOnly(iso, ctx, code, d->blobUrl)
                         .ToLocal(&mod);
          if (!compiled) {
            compileError = DescribeCaughtError(iso, ctx, tcCompile);
          }
        }
        if (!compiled) {
          std::string msg = "Failed to compile blob module";
          if (!compileError.empty()) {
            msg += ": " + compileError;
          }
          RejectHttpDynamicWaiters(
              iso, ctx, d->registryKey,
              v8::Exception::Error(ArgConverter::ConvertToV8String(iso, msg)));
          delete d;
          return;
        }

        if (mod->GetStatus() == v8::Module::kUninstantiated) {
          v8::TryCatch tcInstantiate(iso);
          if (!mod->InstantiateModule(ctx, &ResolveModuleCallback)
                   .FromMaybe(false)) {
            RemoveModuleFromRegistry(iso, d->registryKey);
            v8::Local<v8::Value> reason = BuildModuleFailureReason(
                iso, tcInstantiate, "Failed to instantiate blob module",
                d->registryKey);
            tcInstantiate.Reset();
            RejectHttpDynamicWaiters(iso, ctx, d->registryKey, reason);
            delete d;
            return;
          }
        }

        if (IsModuleEvaluationInProgress(mod->GetStatus())) {
          TNS_DEBUG(Esm,
                 "[dyn-import][blob] waiting on existing evaluation for %s status=%s",
                 d->registryKey.c_str(), ModuleStatusToString(mod->GetStatus()));
          delete d;
          return;
        }

        if (mod->GetStatus() != v8::Module::kEvaluated) {
          v8::Local<v8::Value> evalResult;
          {
            v8::TryCatch tcEvaluate(iso);
            if (!mod->Evaluate(ctx).ToLocal(&evalResult)) {
              RemoveModuleFromRegistry(iso, d->registryKey);
              v8::Local<v8::Value> reason = BuildModuleFailureReason(
                  iso, tcEvaluate, "Failed to evaluate blob module",
                  d->registryKey);
              tcEvaluate.Reset();
              RejectHttpDynamicWaiters(iso, ctx, d->registryKey, reason);
              delete d;
              return;
            }
          }

          if (!evalResult.IsEmpty() && evalResult->IsPromise()) {
            struct BlobEvalData {
              std::string registryKey;
              v8::Global<v8::Context> ctx;
              v8::Global<v8::Module> mod;
            };
            auto* evalData = new BlobEvalData{
                d->registryKey, v8::Global<v8::Context>(iso, ctx),
                v8::Global<v8::Module>(iso, mod)};

            auto onEvalFulfilled =
                [](const v8::FunctionCallbackInfo<v8::Value>& info) {
                  v8::Isolate* iso = info.GetIsolate();
                  v8::HandleScope hs(iso);
                  if (!info.Data()->IsExternal()) return;
                  auto* d = static_cast<BlobEvalData*>(
                      info.Data().As<v8::External>()->Value(
                          v8::kExternalPointerTypeTagDefault));
                  v8::Local<v8::Context> ctx = d->ctx.Get(iso);
                  v8::Local<v8::Module> mod = d->mod.Get(iso);
                  ResolveHttpDynamicWaiters(iso, ctx, d->registryKey, mod);
                  delete d;
                };

            auto onEvalRejected =
                [](const v8::FunctionCallbackInfo<v8::Value>& info) {
                  v8::Isolate* iso = info.GetIsolate();
                  v8::HandleScope hs(iso);
                  if (!info.Data()->IsExternal()) return;
                  auto* d = static_cast<BlobEvalData*>(
                      info.Data().As<v8::External>()->Value(
                          v8::kExternalPointerTypeTagDefault));
                  v8::Local<v8::Context> ctx = d->ctx.Get(iso);
                  v8::Local<v8::Value> reason =
                      info.Length() > 0
                          ? info[0]
                          : v8::Exception::Error(
                                ArgConverter::ConvertToV8String(
                                    iso, "Blob module evaluation failed"));
                  RemoveModuleFromRegistry(iso, d->registryKey);
                  RejectHttpDynamicWaiters(iso, ctx, d->registryKey, reason);
                  delete d;
                };

            v8::Local<v8::Promise> evalPromise = evalResult.As<v8::Promise>();
            v8::Local<v8::Function> onEvalFulfilledFn =
                v8::Function::New(
                    ctx, onEvalFulfilled,
                    v8::External::New(iso, evalData,
                                      v8::kExternalPointerTypeTagDefault))
                    .ToLocalChecked();
            v8::Local<v8::Function> onEvalRejectedFn =
                v8::Function::New(
                    ctx, onEvalRejected,
                    v8::External::New(iso, evalData,
                                      v8::kExternalPointerTypeTagDefault))
                    .ToLocalChecked();
            evalPromise->Then(ctx, onEvalFulfilledFn, onEvalRejectedFn)
                .FromMaybe(v8::Local<v8::Promise>());
            delete d;
            return;
          }
        }

        ResolveHttpDynamicWaiters(iso, ctx, d->registryKey, mod);
        delete d;
      };

      auto onRejected = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
        v8::Isolate* iso = info.GetIsolate();
        v8::HandleScope hs(iso);
        if (!info.Data()->IsExternal()) return;
        auto* d = static_cast<BlobImportData*>(
            info.Data().As<v8::External>()->Value(
                v8::kExternalPointerTypeTagDefault));
        v8::Local<v8::Context> ctx = d->ctx.Get(iso);
        v8::Local<v8::Value> reason =
            info.Length() > 0
                ? info[0]
                : v8::Exception::Error(ArgConverter::ConvertToV8String(
                      iso, "Blob text() failed"));
        RejectHttpDynamicWaiters(iso, ctx, d->registryKey, reason);
        delete d;
      };

      v8::Local<v8::Function> onFulfilledFn =
          v8::Function::New(
              context, onFulfilled,
              v8::External::New(isolate, data,
                                v8::kExternalPointerTypeTagDefault))
              .ToLocalChecked();
      v8::Local<v8::Function> onRejectedFn =
          v8::Function::New(
              context, onRejected,
              v8::External::New(isolate, data,
                                v8::kExternalPointerTypeTagDefault))
              .ToLocalChecked();

      textPromise->Then(context, onFulfilledFn, onRejectedFn)
          .FromMaybe(v8::Local<v8::Promise>());

      return scope.Escape(resolver->GetPromise());
    }

    // ── HTTP(S) fast path ──
    // Security: HttpFetchModule gates remote module access centrally.
    if (dynamicResolution.kind == ModuleResolution::Kind::kHttp) {
      TNS_DEBUG(Esm, "[dyn-import][http-loader] trying URL %s",
                     normalizedSpec.c_str());
      std::string key = CanonicalizeNormalizedHttpUrlKey(normalizedSpec);

      // Volatile-pattern eviction: if the URL matches any configured volatile
      // pattern, evict the registered module so every import requests it
      // again. Policy is supplied exclusively by JS via ns:module `configureLoader({
      // volatilePatterns })` — the runtime carries no framework or server URL
      // vocabulary of its own.
      bool isVolatile = loader::IsVolatileModuleUrl(isolate, normalizedSpec);
      if (isVolatile) {
        if (loader::IsModuleRegistered(isolate, key)) {
          TNS_DEBUG(Esm, "[dyn-import][http-cache] drop volatile %s", key.c_str());
          RemoveModuleFromRegistry(isolate, key);
        }
      }
      // Coalesce concurrent dynamic imports for the same HTTP key.
      auto inflight = modulesInFlight.find(key) != modulesInFlight.end();
      if (inflight) {
        TNS_DEBUG(Esm, "[dyn-import][http] coalesce in-flight %s", key.c_str());
        httpDynamicWaiters[key].emplace_back(isolate, resolver);
        return scope.Escape(resolver->GetPromise());
      }
      // If module was already compiled, resolve immediately.
      if (loader::IsModuleRegistered(isolate, key)) {
        v8::Local<v8::Module> existing = loader::FindRegisteredModule(isolate, key);
        if (!existing.IsEmpty()) {
          TNS_DEBUG(Esm, "[dyn-import][http-cache] hit %s status=%s", key.c_str(),
                         ModuleStatusToString(existing->GetStatus()));
          v8::Module::Status st = existing->GetStatus();
          if (st == v8::Module::kErrored) {
            TNS_DEBUG(Esm, "[dyn-import][http-cache] dropping errored module for %s",
                           key.c_str());
            RemoveModuleFromRegistry(isolate, key);
          } else if (IsModuleEvaluationInProgress(st)) {
            if (QueueHttpDynamicWaiterIfInFlight(isolate, key, existing,
                                                 resolver)) {
              return scope.Escape(resolver->GetPromise());
            }
            TNS_DEBUG(Esm,
                   "[dyn-import][http-cache] avoiding re-entrant Evaluate for %s status=%s",
                   key.c_str(), ModuleStatusToString(st));
            resolver->Resolve(context, existing->GetModuleNamespace())
                .FromMaybe(false);
            return scope.Escape(resolver->GetPromise());
          } else {
            if (st != v8::Module::kEvaluated) {
              modulesInFlight.insert(key);
              TNS_DEBUG(Esm, "[dyn-import][http-cache] awaiting evaluation %s",
                             key.c_str());
              httpDynamicWaiters[key].emplace_back(isolate, resolver);
              if (st == v8::Module::kUninstantiated) {
                v8::TryCatch tcInstantiate(isolate);
                if (!existing->InstantiateModule(context, &ResolveModuleCallback)
                         .FromMaybe(false)) {
                  RemoveModuleFromRegistry(isolate, key);
                  v8::Local<v8::Value> reason = BuildModuleFailureReason(
                      isolate, tcInstantiate,
                      "Instantiation failed (http-cache hit)", key);
                  tcInstantiate.Reset();
                  RejectHttpDynamicWaiters(isolate, context, key, reason);
                  return scope.Escape(resolver->GetPromise());
                }
              }

              if (IsModuleEvaluationInProgress(existing->GetStatus())) {
                return scope.Escape(resolver->GetPromise());
              }

              v8::Local<v8::Value> evalResult;
              {
                v8::TryCatch tcEvaluate(isolate);
                if (!existing->Evaluate(context).ToLocal(&evalResult)) {
                  RemoveModuleFromRegistry(isolate, key);
                  v8::Local<v8::Value> reason = BuildModuleFailureReason(
                      isolate, tcEvaluate, "Evaluation failed (http-cache hit)",
                      key);
                  tcEvaluate.Reset();
                  RejectHttpDynamicWaiters(isolate, context, key, reason);
                  return scope.Escape(resolver->GetPromise());
                }
              }
              if (!evalResult.IsEmpty() && evalResult->IsPromise()) {
                v8::Local<v8::Promise> p = evalResult.As<v8::Promise>();
                struct EvalWaitData {
                  std::string key;
                  v8::Global<v8::Context> ctx;
                  v8::Global<v8::Module> mod;
                };
                auto* data = new EvalWaitData{
                    key, v8::Global<v8::Context>(isolate, context),
                    v8::Global<v8::Module>(isolate, existing)};
                auto onFulfilled =
                    [](const v8::FunctionCallbackInfo<v8::Value>& info) {
                      v8::Isolate* iso = info.GetIsolate();
                      v8::HandleScope hs(iso);
                      if (!info.Data()->IsExternal()) return;
                      auto* d = static_cast<EvalWaitData*>(
                          info.Data().As<v8::External>()->Value(
                              v8::kExternalPointerTypeTagDefault));
                      v8::Local<v8::Context> ctx = d->ctx.Get(iso);
                      std::string keyLocal = d->key;
                      v8::Local<v8::Module> modLocal = d->mod.Get(iso);
                      ResolveHttpDynamicWaiters(iso, ctx, keyLocal, modLocal);
                      delete d;
                    };
                auto onRejected =
                    [](const v8::FunctionCallbackInfo<v8::Value>& info) {
                      v8::Isolate* iso = info.GetIsolate();
                      v8::HandleScope hs(iso);
                      if (!info.Data()->IsExternal()) return;
                      auto* d = static_cast<EvalWaitData*>(
                          info.Data().As<v8::External>()->Value(
                              v8::kExternalPointerTypeTagDefault));
                      v8::Local<v8::Context> ctx = d->ctx.Get(iso);
                      std::string keyLocal = d->key;
                      v8::Local<v8::Value> reason =
                          (info.Length() > 0)
                              ? info[0]
                              : v8::Exception::Error(
                                    ArgConverter::ConvertToV8String(
                                        iso, "Evaluation failed (http-cache TLA)"));
                      if (LogCategoryEnabled(LogCategory::Esm)) {
                        v8::String::Utf8Value r(iso, reason);
                        if (*r) {
                          TNS_DEBUG(Esm,
                                    "[dyn-import][http-cache][tla] rejected: %s",
                                    *r);
                        }
                      }
                      RejectHttpDynamicWaiters(iso, ctx, keyLocal, reason);
                      delete d;
                    };
                v8::Local<v8::FunctionTemplate> thenFulfillTpl =
                    v8::FunctionTemplate::New(
                        isolate, onFulfilled,
                        v8::External::New(isolate, data,
                                          v8::kExternalPointerTypeTagDefault));
                v8::Local<v8::Function> thenFulfill =
                    thenFulfillTpl->GetFunction(context).ToLocalChecked();
                v8::Local<v8::FunctionTemplate> thenRejectTpl =
                    v8::FunctionTemplate::New(
                        isolate, onRejected,
                        v8::External::New(isolate, data,
                                          v8::kExternalPointerTypeTagDefault));
                v8::Local<v8::Function> thenReject =
                    thenRejectTpl->GetFunction(context).ToLocalChecked();
                p->Then(context, thenFulfill, thenReject)
                    .FromMaybe(v8::Local<v8::Promise>());
                return scope.Escape(resolver->GetPromise());
              }
              ResolveHttpDynamicWaiters(isolate, context, key, existing);
              return scope.Escape(resolver->GetPromise());
            }
            resolver->Resolve(context, existing->GetModuleNamespace())
                .FromMaybe(false);
            return scope.Escape(resolver->GetPromise());
          }
        }
      }
      // Mark in-flight and start the async graph load.
      modulesInFlight.insert(key);
      httpDynamicWaiters[key].emplace_back(isolate, resolver);
      const std::string requestUrl = normalizedSpec;
      StartModuleGraphLoad(
          isolate, context, requestUrl, /*fetchDeadline=*/std::nullopt,
          [key, requestUrl, isolate](bool ok, const std::string& errorMessage,
                                      v8::Local<v8::Context> completionContext) {
            v8::Isolate* iso = isolate;
            if (!ok) {
              RejectHttpDynamicWaiters(
                  iso, completionContext, key,
                  v8::Exception::Error(
                      ArgConverter::ConvertToV8String(iso, errorMessage)));
              return;
            }
            FinishHttpDynamicImport(iso, completionContext, key, requestUrl);
          });
      return scope.Escape(resolver->GetPromise());
    }

    // ── Local path ──
    // A file module goes through the discovery pre-pass, the same one the
    // static path runs: it loads modules of kStreamingCompileThresholdBytes or
    // more off-thread, and reaches the HTTP edges a local graph can have, which
    // would otherwise meet the resolver cold and fetch serially. A graph of
    // small local files settles inside this call, and the import is linked and
    // evaluated before it returns; otherwise that happens on the event loop
    // once the walk ends.
    if (dynamicResolution.kind == ModuleResolution::Kind::kFile) {
      const uint64_t importId = moduleState->nextFileDynamicImportId++;
      moduleState->fileDynamicImports[importId].Reset(isolate, resolver);
      const auto deadline =
          std::chrono::steady_clock::now() +
          std::chrono::duration_cast<std::chrono::steady_clock::duration>(
              std::chrono::duration<double>(kModuleEvaluateDeadlineSeconds));
      BeginModuleGraphLoad(
          isolate, context, dynamicResolution, deadline,
          [isolate, importId, dynamicResolution, rawSpec, normalizedSpec](
              bool ok, const std::string& errorMessage,
              v8::Local<v8::Context> completionContext) {
            auto* state = ModuleLoaderStateFor(isolate);
            if (state == nullptr) {
              return;
            }
            auto pending = state->fileDynamicImports.find(importId);
            if (pending == state->fileDynamicImports.end()) {
              return;
            }
            v8::HandleScope handleScope(isolate);
            v8::Local<v8::Promise::Resolver> pendingResolver = pending->second.Get(isolate);
            state->fileDynamicImports.erase(pending);
            if (!ok) {
              pendingResolver
                  ->Reject(completionContext,
                           v8::Exception::Error(
                               ArgConverter::ConvertToV8String(isolate, errorMessage)))
                  .FromMaybe(false);
              return;
            }
            SettleDynamicImport(isolate, completionContext, dynamicResolution, pendingResolver,
                                rawSpec, normalizedSpec);
          });
      return scope.Escape(resolver->GetPromise());
    }

    SettleDynamicImport(isolate, context, dynamicResolution, resolver, rawSpec, normalizedSpec);
  } catch (NativeScriptException& ex) {
    TNS_DEBUG(Esm, "[dyn-import] native failed %s", normalizedSpec.c_str());
    // v8-callbacks.h: this callback must reject the promise it returns and
    // leave nothing scheduled on the isolate, so the exception is caught back
    // out of ReThrowToV8 and becomes the rejection reason instead.
    v8::TryCatch nativeTc(isolate);
    ex.ReThrowToV8();
    v8::Local<v8::Value> error =
        nativeTc.HasCaught()
            ? nativeTc.Exception()
            : v8::Exception::Error(ArgConverter::ConvertToV8String(
                  isolate, "Native error during dynamic import"));
    nativeTc.Reset();
    resolver->Reject(context, error).FromMaybe(false);
  } catch (nativescript::common::JsError& ex) {
    TNS_DEBUG(Esm, "[dyn-import] native failed %s", normalizedSpec.c_str());
    v8::Local<v8::Value> error = ex.ToV8(isolate);
    if (!error.IsEmpty()) {
      resolver->Reject(context, error).FromMaybe(false);
    }
  } catch (nativescript::common::Terminated& ex) {
    v8::TryCatch terminatedTc(isolate);
    ex.ThrowToV8(isolate);
    if (terminatedTc.HasCaught()) {
      v8::Local<v8::Value> error = terminatedTc.Exception();
      terminatedTc.Reset();
      resolver->Reject(context, error).FromMaybe(false);
    }
  }

  return scope.Escape(resolver->GetPromise());
}

// ─────────────────────────────────────────────────────────────
// InitializeImportMetaObject — populates `import.meta.url` and, for a module
// loaded from the file system, `import.meta.dirname` (and `filename` once
// origins are not legacy). `import.meta.hot` is JS policy and is deliberately
// NOT set here (matches the port spec).
void InitializeImportMetaObject(v8::Local<v8::Context> context,
                                v8::Local<v8::Module> module,
                                v8::Local<v8::Object> meta) {
  v8::Isolate* isolate = v8::Isolate::GetCurrent();
  if (ModuleLoaderStateFor(isolate) == nullptr) return;

  const std::string moduleKey = loader::FindKeyForModule(isolate, module);
  const loader::ImportMetaStrings strings =
      loader::ImportMetaFor(moduleKey, loader::ModuleFilePathForKey(isolate, moduleKey),
                            loader::LoaderConfigFor(isolate));

  auto set = [&](const char* name, const std::string& value) {
    meta->CreateDataProperty(context,
                             ArgConverter::ConvertToV8String(isolate, name),
                             ArgConverter::ConvertToV8String(isolate, value))
        .FromMaybe(false);
  };
  set("url", strings.url);
  if (strings.filename) set("filename", *strings.filename);
  if (strings.dirname) set("dirname", *strings.dirname);
}


// ─────────────────────────────────────────────────────────────
// The `ns:module` dev surface
//
// The runtime's dev surface is deliberately small: it exposes *mechanism*
// only (resolution config, registry eviction, registry introspection). All
// HMR *policy* — boot orchestration, `import.meta.hot`, full reload, CSS
// apply, WebSocket protocol, worker teardown — lives in the JS dev client
// (`@nativescript/vite`). The surface is reachable exclusively through the
// `ns:module` builtin module (require / static import / import()); there is
// no global.

namespace {

void InstallDevFunction(v8::Isolate* isolate, v8::Local<v8::Context> context,
                        v8::Local<v8::Object> target, const char* name,
                        v8::FunctionCallback callback) {
    v8::Local<v8::FunctionTemplate> fnTpl = v8::FunctionTemplate::New(isolate, callback);
    v8::Local<v8::Function> fn = fnTpl->GetFunction(context).ToLocalChecked();
    fn->SetName(ToV8String(isolate, name));
    target->CreateDataProperty(context, ToV8String(isolate, name), fn).Check();
}

// The only sections configureLoader understands. An unlisted key is a typo the
// caller hears about rather than a setting that silently does nothing.
constexpr const char* kLoaderConfigKeys[] = {"importMap", "volatilePatterns", "canonicalization"};

void ConfigureLoaderCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    v8::HandleScope scope(isolate);
    v8::Local<v8::Context> ctx = isolate->GetCurrentContext();

    try {
        auto throwTypeError = [&](const std::string& message) {
            isolate->ThrowException(v8::Exception::TypeError(ToV8String(isolate, message)));
        };

        if (info.Length() < 1 || !info[0]->IsObject()) {
            throwTypeError("configureLoader expects a config object");
            return;
        }

        v8::Local<v8::Object> config = info[0].As<v8::Object>();

        // ── Validation phase ─────────────────────────────────────────────
        // Nothing below mutates the vocabulary. The whole config is checked first
        // so a rejected call leaves every section exactly as it was — the
        // atomicity the import map alone used to have, now covering the entire
        // call.

        // Unknown top-level keys.
        v8::Local<v8::Array> configKeys;
        if (!config->GetOwnPropertyNames(ctx, v8::PropertyFilter::ONLY_ENUMERABLE,
                                         v8::KeyConversionMode::kConvertToString)
                     .ToLocal(&configKeys)) {
            return;  // pending exception
        }
        for (uint32_t i = 0; i < configKeys->Length(); i++) {
            v8::Local<v8::Value> keyVal;
            if (!configKeys->Get(ctx, i).ToLocal(&keyVal)) {
                return;
            }
            std::string key = ArgConverter::ToString(isolate, keyVal);
            bool known = false;
            for (const char* candidate : kLoaderConfigKeys) {
                if (key == candidate) {
                    known = true;
                    break;
                }
            }
            if (!known) {
                throwTypeError("configureLoader: unknown option '" + key + "'");
                return;
            }
        }

        // Reads `obj[key]` as an array of strings into `out`. `label` names the
        // section in any error. Returns false with an exception pending on a type
        // failure; `present` distinguishes "absent" from "present and valid".
        auto readStringArray = [&](v8::Local<v8::Object> obj, const char* key,
                                   const std::string& label, std::vector<std::string>& out,
                                   bool* present) -> bool {
            *present = false;
            v8::Local<v8::Value> val;
            if (!obj->Get(ctx, ToV8String(isolate, key)).ToLocal(&val)) {
                return false;
            }
            if (val->IsUndefined()) {
                return true;
            }
            if (!val->IsArray()) {
                throwTypeError("configureLoader: " + label + " must be an array of strings");
                return false;
            }
            v8::Local<v8::Array> arr = val.As<v8::Array>();
            for (uint32_t i = 0; i < arr->Length(); i++) {
                v8::Local<v8::Value> elem;
                if (!arr->Get(ctx, i).ToLocal(&elem)) {
                    return false;
                }
                if (!elem->IsString()) {
                    throwTypeError("configureLoader: " + label + "[" + std::to_string(i) +
                                   "] must be a string");
                    return false;
                }
                out.push_back(ArgConverter::ToString(isolate, elem));
            }
            *present = true;
            return true;
        };

        // importMap: an object or a JSON string. Parsed here, installed below.
        loader::ParsedImportMap parsedMap;
        bool haveImportMap = false;
        size_t importMapBytes = 0;
        v8::Local<v8::Value> importMapVal;
        if (!config->Get(ctx, ToV8String(isolate, "importMap")).ToLocal(&importMapVal)) {
            return;
        }
        if (!importMapVal->IsUndefined()) {
            std::string jsonStr;
            if (importMapVal->IsString()) {
                jsonStr = ArgConverter::ToString(isolate, importMapVal);
            } else if (importMapVal->IsObject() && !importMapVal->IsFunction()) {
                // A function is an object to V8, and JSON::Stringify hands one back
                // as the literal text "undefined" rather than failing — so it is
                // excluded here and falls through to the TypeError below.
                v8::Local<v8::String> stringified;
                if (!v8::JSON::Stringify(ctx, importMapVal).ToLocal(&stringified)) {
                    return;  // a throwing toJSON / getter propagates unchanged
                }
                std::string text = ArgConverter::ToString(isolate, stringified);
                // The same "undefined" answer reaches a plain object whose toJSON
                // returns undefined; leaving jsonStr empty routes it to the same
                // TypeError.
                if (text != "undefined") {
                    jsonStr = std::move(text);
                }
            }
            if (jsonStr.empty()) {
                throwTypeError("configureLoader: importMap must be an object or a JSON string");
                return;
            }
            std::string importMapError;
            if (!loader::ParseImportMap(isolate, jsonStr, &parsedMap, &importMapError)) {
                // The previous map is still installed: a rejected update changes
                // nothing, so a typo cannot empty a live session's vocabulary.
                throwTypeError("configureLoader: " + importMapError);
                return;
            }
            haveImportMap = true;
            importMapBytes = jsonStr.size();
        }

        // volatilePatterns: array of strings. Presence of the array decides, not
        // its contents — an empty one is explicit policy meaning "nothing is
        // volatile any more", the same rule canonicalization follows, and the only
        // reading under which a present section replaces its state wholesale.
        std::vector<std::string> patterns;
        bool havePatterns = false;
        if (!readStringArray(config, "volatilePatterns", "volatilePatterns", patterns,
                             &havePatterns)) {
            return;
        }

        // canonicalization: { stripParams, forPathPrefixes, preserveQueryFor } —
        // the URL vocabulary CanonicalizeHttpUrlKey applies (see its doc block).
        // Presence of the object marks the vocabulary as configured, replacing the
        // built-in fallback entirely (empty arrays are honored as explicit policy).
        CanonicalizationConfig canon;
        bool haveCanon = false;
        v8::Local<v8::Value> canonVal;
        if (!config->Get(ctx, ToV8String(isolate, "canonicalization")).ToLocal(&canonVal)) {
            return;
        }
        if (!canonVal->IsUndefined()) {
            if (!canonVal->IsObject()) {
                throwTypeError("configureLoader: canonicalization must be an object");
                return;
            }
            v8::Local<v8::Object> canonObj = canonVal.As<v8::Object>();
            bool ignored = false;
            if (!readStringArray(canonObj, "stripParams", "canonicalization.stripParams",
                                 canon.stripParams, &ignored) ||
                !readStringArray(canonObj, "forPathPrefixes", "canonicalization.forPathPrefixes",
                                 canon.devPathPrefixes, &ignored) ||
                !readStringArray(canonObj, "preserveQueryFor", "canonicalization.preserveQueryFor",
                                 canon.preserveQueryPrefixes, &ignored)) {
                return;
            }
            haveCanon = true;
        }

        // ── Apply phase ──────────────────────────────────────────────────
        // Everything validated; from here nothing can fail on the caller's input.

        if (haveImportMap) {
            std::string installError;
            if (!loader::InstallImportMap(isolate, std::move(parsedMap), &installError)) {
                throwTypeError("configureLoader: " + installError);
                return;
            }
            TNS_DEBUG(Esm, "[ns:module configureLoader] import map set (%zu bytes)",
                           importMapBytes);
        }

        if (havePatterns) {
            TNS_DEBUG(Esm, "[ns:module configureLoader] %zu volatile patterns set",
                           patterns.size());
            loader::SetVolatilePatterns(isolate, std::move(patterns));
        }

        if (haveCanon) {
            loader::SetCanonicalizationConfig(isolate, std::move(canon));
        }
    } catch (NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (nativescript::common::JsError& e) {
        e.ThrowToV8(isolate);
    } catch (nativescript::common::Terminated& e) {
        e.ThrowToV8(isolate);
    } catch (std::exception& e) {
        NativeScriptException nsEx(std::string("Error: c++ exception: ") + e.what() + "\n");
        nsEx.ReThrowToV8();
    } catch (...) {
        NativeScriptException nsEx(std::string("Error: c++ exception!"));
        nsEx.ReThrowToV8();
    }
}

void InvalidateModulesCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    v8::HandleScope scope(isolate);
    v8::Local<v8::Context> ctx = isolate->GetCurrentContext();

    try {
        if (info.Length() < 1 || !info[0]->IsArray()) {
            isolate->ThrowException(v8::Exception::TypeError(
                    ToV8String(isolate, "invalidateModules expects an array of URL strings")));
            return;
        }

        v8::Local<v8::Array> urlsArray = info[0].As<v8::Array>();
        std::vector<std::string> urls;
        urls.reserve(urlsArray->Length());
        for (uint32_t index = 0; index < urlsArray->Length(); index++) {
            v8::Local<v8::Value> value;
            if (!urlsArray->Get(ctx, index).ToLocal(&value)) {
                return;
            }
            if (!value->IsString()) {
                isolate->ThrowException(v8::Exception::TypeError(ToV8String(
                        isolate,
                        "invalidateModules: urls[" + std::to_string(index) +
                                "] must be a string")));
                return;
            }
            urls.push_back(ArgConverter::ToString(isolate, value));
        }

        if (tns::LogCategoryEnabled(tns::LogCategory::Registry)) {
            TNS_DEBUG(Registry, "invalidate called urls.count=%zu", urls.size());
            size_t shown = 0;
            for (const auto& u : urls) {
                if (shown >= 32) break;
                TNS_DEBUG(Registry, "invalidate url[%zu]=%s", shown, u.c_str());
                shown++;
            }
            if (urls.size() > shown) {
                TNS_DEBUG(Registry, "invalidate (hidden %zu more URL(s))", urls.size() - shown);
            }
        }

        tns::InvalidateModules(isolate, ctx, urls);
    } catch (NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (nativescript::common::JsError& e) {
        e.ThrowToV8(isolate);
    } catch (nativescript::common::Terminated& e) {
        e.ThrowToV8(isolate);
    } catch (std::exception& e) {
        NativeScriptException nsEx(std::string("Error: c++ exception: ") + e.what() + "\n");
        nsEx.ReThrowToV8();
    } catch (...) {
        NativeScriptException nsEx(std::string("Error: c++ exception!"));
        nsEx.ReThrowToV8();
    }
}

void GetLoadedModuleUrlsCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    v8::HandleScope scope(isolate);
    v8::Local<v8::Context> ctx = isolate->GetCurrentContext();

    try {
        std::vector<std::string> urls = loader::GetLoadedModuleUrls(isolate);
        v8::Local<v8::Array> result = v8::Array::New(isolate, static_cast<int>(urls.size()));

        for (uint32_t index = 0; index < urls.size(); index++) {
            result->Set(ctx, index, ToV8String(isolate, urls[index])).FromMaybe(false);
        }

        info.GetReturnValue().Set(result);
    } catch (NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (nativescript::common::JsError& e) {
        e.ThrowToV8(isolate);
    } catch (nativescript::common::Terminated& e) {
        e.ThrowToV8(isolate);
    } catch (std::exception& e) {
        NativeScriptException nsEx(std::string("Error: c++ exception: ") + e.what() + "\n");
        nsEx.ReThrowToV8();
    } catch (...) {
        NativeScriptException nsEx(std::string("Error: c++ exception!"));
        nsEx.ReThrowToV8();
    }
}

// Debug-only: how the loader would fetch `url` — the active transport, the
// URL's host class and that class's concurrency cap.
void HttpFetchDiagnosticsCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    v8::Local<v8::Context> context = isolate->GetCurrentContext();
    if (info.Length() < 1 || !info[0]->IsString()) {
        isolate->ThrowException(v8::Exception::TypeError(
                ToV8String(isolate, "httpFetchDiagnostics expects a URL string")));
        return;
    }
    const ModuleFetchHostClass hostClass =
            ModuleFetchHostClassOf(ArgConverter::ToString(isolate, info[0]));
    v8::Local<v8::Object> result = v8::Object::New(isolate);
    if (!result->CreateDataProperty(context, ToV8String(isolate, "transport"),
                                    ToV8String(isolate, nativescript::common::platform::HttpTransport().Name()))
                 .FromMaybe(false) ||
        !result->CreateDataProperty(context, ToV8String(isolate, "hostClass"),
                                    ToV8String(isolate, ModuleFetchHostClassName(hostClass)))
                 .FromMaybe(false) ||
        !result->CreateDataProperty(
                        context, ToV8String(isolate, "concurrency"),
                        v8::Number::New(isolate, (double) ModuleFetchConcurrency(hostClass)))
                 .FromMaybe(false)) {
        return;
    }
    info.GetReturnValue().Set(result);
}

// Debug-only: forcePlatformHttpTransport(force) — process-wide, for every
// isolate, from the next fetch on.
void ForcePlatformHttpTransportCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    if (info.Length() < 1 || !info[0]->IsBoolean()) {
        isolate->ThrowException(v8::Exception::TypeError(
                ToV8String(isolate, "forcePlatformHttpTransport expects a boolean")));
        return;
    }
    SetForcePlatformModuleTransport(info[0]->BooleanValue(isolate));
}

void SetHttpCacheEnabledCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    v8::Isolate* isolate = info.GetIsolate();
    if (info.Length() < 1 || !info[0]->IsBoolean()) {
        isolate->ThrowException(v8::Exception::TypeError(
                ToV8String(isolate, "setHttpCacheEnabled expects a boolean")));
        return;
    }
    SetModuleHttpCacheEnabled(info[0]->BooleanValue(isolate));
}

void ClearHttpCacheCallback(const v8::FunctionCallbackInfo<v8::Value>& info) {
    const CacheOpResult cleared = ClearModuleHttpCache();
    if (!cleared.ok) {
        v8::Isolate* isolate = info.GetIsolate();
        isolate->ThrowException(v8::Exception::Error(ToV8String(
                isolate, cleared.error.empty() ? "Could not clear the HTTP module cache"
                                               : cleared.error)));
    }
}

}  // namespace

bool BuildNsModuleBinding(v8::Local<v8::Context> context, v8::Local<v8::Object> binding) {
    v8::Isolate* isolate = v8::Isolate::GetCurrent();

    InstallDevFunction(isolate, context, binding, "configureLoader", ConfigureLoaderCallback);
    InstallDevFunction(isolate, context, binding, "invalidateModules", InvalidateModulesCallback);
    InstallDevFunction(isolate, context, binding, "getLoadedModuleUrls",
                       GetLoadedModuleUrlsCallback);
    InstallDevFunction(isolate, context, binding, "setHttpCacheEnabled",
                       SetHttpCacheEnabledCallback);
    InstallDevFunction(isolate, context, binding, "clearHttpCache", ClearHttpCacheCallback);

    if (!ModuleInternal::InstallCreateRequireBinding(context, binding)) {
        return false;
    }

    if (IsDebuggable()) {
        InstallDevFunction(isolate, context, binding, "httpFetchDiagnostics",
                           HttpFetchDiagnosticsCallback);
        InstallDevFunction(isolate, context, binding, "forcePlatformHttpTransport",
                           ForcePlatformHttpTransportCallback);

        auto canonicalizeCb = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
            v8::Isolate* iso = info.GetIsolate();
            try {
                if (info.Length() < 1 || !info[0]->IsString()) {
                    iso->ThrowException(v8::Exception::TypeError(
                            ToV8String(iso, "canonicalizeHttpUrlKey expects a URL string")));
                    return;
                }
                std::string key = CanonicalizeHttpUrlKey(ArgConverter::ToString(iso, info[0]));
                info.GetReturnValue().Set(ToV8String(iso, key));
            } catch (NativeScriptException& e) {
                e.ReThrowToV8();
            } catch (nativescript::common::JsError& e) {
                e.ThrowToV8(iso);
            } catch (nativescript::common::Terminated& e) {
                e.ThrowToV8(iso);
            } catch (std::exception& e) {
                NativeScriptException nsEx(std::string("Error: c++ exception: ") + e.what() +
                                           "\n");
                nsEx.ReThrowToV8();
            } catch (...) {
                NativeScriptException nsEx(std::string("Error: c++ exception!"));
                nsEx.ReThrowToV8();
            }
        };
        v8::Local<v8::Function> fn;
        if (!v8::Function::New(context, canonicalizeCb).ToLocal(&fn)) {
            // The member is absent-by-design in release, but a debug build
            // must not report the binding built with a pending exception.
            return false;
        }
        {
            fn->SetName(ToV8String(isolate, "canonicalizeHttpUrlKey"));
            if (!binding
                         ->CreateDataProperty(context, ToV8String(isolate, "canonicalizeHttpUrlKey"),
                                              fn)
                         .FromMaybe(false)) {
                return false;
            }
        }

        // The release allowlist rule, which debug builds never apply to
        // fetches. `url` is spelled as the loader spells the URL it fetches,
        // and `entries` goes through the same loading as the
        // `security.remoteModuleAllowlist` config array.
        auto allowlistCb = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
            v8::Isolate* iso = info.GetIsolate();
            v8::Local<v8::Context> ctx = iso->GetCurrentContext();
            std::vector<std::optional<std::string>> entries;
            bool valid = info.Length() >= 2 && info[0]->IsString() && info[1]->IsArray();
            if (valid) {
                v8::Local<v8::Array> list = info[1].As<v8::Array>();
                for (uint32_t i = 0; valid && i < list->Length(); i++) {
                    v8::Local<v8::Value> item;
                    if (!list->Get(ctx, i).ToLocal(&item)) {
                        return;  // the element getter threw
                    }
                    valid = item->IsString();
                    if (valid) {
                        entries.push_back(ToExactUtf8(iso, item.As<v8::String>()));
                    }
                }
            }
            if (!valid) {
                iso->ThrowException(v8::Exception::TypeError(ToV8String(
                        iso,
                        "remoteUrlMatchesAllowlist expects a URL string and an array of strings")));
                return;
            }
            const std::string raw = ArgConverter::ToString(iso, info[0]);
            const std::string url = NormalizeHttpModuleUrl(raw);
            info.GetReturnValue().Set(RemoteUrlAllowedByAllowlist(
                    url.empty() ? raw : url, RemoteModuleAllowlistFromConfig(entries)));
        };
        v8::Local<v8::Function> allowlistFn;
        if (!v8::Function::New(context, allowlistCb).ToLocal(&allowlistFn)) {
            return false;
        }
        allowlistFn->SetName(ToV8String(isolate, "remoteUrlMatchesAllowlist"));
        if (!binding
                     ->CreateDataProperty(context,
                                          ToV8String(isolate, "remoteUrlMatchesAllowlist"),
                                          allowlistFn)
                     .FromMaybe(false)) {
            return false;
        }

        auto statsCb = [](const v8::FunctionCallbackInfo<v8::Value>& info) {
            v8::Isolate* iso = info.GetIsolate();
            v8::Local<v8::Context> ctx = iso->GetCurrentContext();
            const std::pair<const char*, double> fields[] = {
                    {"finalized", (double) g_streamedCompileCounters.finalized.load()},
                    {"discarded", (double) g_streamedCompileCounters.discarded.load()},
                    {"fellBack", (double) g_streamedCompileCounters.fellBack.load()},
                    {"running", (double) g_streamedCompileCounters.running.load()},
                    {"teardownWaits", (double) g_streamedCompileCounters.teardownWaits.load()},
            };
            v8::Local<v8::Object> stats = v8::Object::New(iso);
            for (const auto& field : fields) {
                if (!stats->CreateDataProperty(ctx, ToV8String(iso, field.first),
                                               v8::Number::New(iso, field.second))
                             .FromMaybe(false)) {
                    return;
                }
            }
            info.GetReturnValue().Set(stats);
        };
        v8::Local<v8::Function> statsFn;
        if (!v8::Function::New(context, statsCb).ToLocal(&statsFn)) {
            return false;
        }
        statsFn->SetName(ToV8String(isolate, "streamedCompileStats"));
        if (!binding
                     ->CreateDataProperty(context, ToV8String(isolate, "streamedCompileStats"),
                                          statsFn)
                     .FromMaybe(false)) {
            return false;
        }
    }

    return true;
}

}  // namespace tns

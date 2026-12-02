#pragma once

#include <chrono>
#include <functional>
#include <optional>
#include <string>
#include <vector>

namespace tns {

// HttpLoader: the native half of the NativeScript HTTP module-loader
// contract.
//
// The runtime deliberately exposes *mechanism* only:
//   - the synchronous HTTP text fetch backing the HTTP ESM loader's
//     fallback path (V8's ResolveModuleCallback is synchronous — still
//     true as of 14.9.207.39 — so the fallback must be native),
//   - the async background-thread fetch behind the phase-1 module-graph
//     walk (StartModuleGraphLoad), which is how module bodies
//     normally arrive,
//   - the remote-module security gate, seeded once from nativescript.config
//     at boot and never exposed on ns:runtime getConfig/setConfig.

// ─────────────────────────────────────────────────────────────
// HTTP loader helpers (used by dev/HMR and general-purpose HTTP module loading)
//
// The canonical-key *mechanism* (fragment strip, cache-buster param drop,
// param sort) must be native because it keys the module registry inside V8's
// synchronous resolve walk. The *vocabulary* — which query params are pure
// cache busters, which path prefixes identify dev endpoints whose queries may
// be normalized, and which paths must keep their query verbatim because the
// query IS the identity — is server/framework policy, supplied by the dev
// client via ns:module `configureLoader({ canonicalization: {...} })`. It is
// per-isolate loader vocabulary — installed through SetCanonicalizationConfig
// in ModuleInternalCallbacks.h — so CanonicalizeHttpUrlKey runs on the
// isolate's own thread only. The transport never canonicalizes.
//
// When unconfigured, canonicalization is purely mechanical (fragment strip).
struct CanonicalizationConfig {
    std::vector<std::string> stripParams;            // query param names to drop
    std::vector<std::string> devPathPrefixes;        // StartsWith → normalize query
    std::vector<std::string> preserveQueryPrefixes;  // contains → keep query
};

// Normalize an HTTP(S) URL into a stable module registry/cache key.
// - Anything that is not HTTP(S) comes back unchanged; an http(s) URL is
//   first spelled by NormalizeHttpModuleUrl.
// - The fragment is always stripped.
// - The query survives unless the isolate's canonicalization vocabulary says
//   otherwise: a path matching `preserveQueryFor` keeps its query verbatim;
//   a path under a `forPathPrefixes` prefix drops every `stripParams` name and
//   sorts what remains, for stability. Unconfigured, every query is kept.
// Module identity IS the (canonical) URL — the dev server serves every
// module under exactly one URL and never varies it for freshness.
std::string CanonicalizeHttpUrlKey(const std::string& url);

// CanonicalizeHttpUrlKey for a URL already spelled by NormalizeHttpModuleUrl.
std::string CanonicalizeNormalizedHttpUrlKey(const std::string& normalizedUrl);

// What a module response turned out to be. Decided once, by the shared
// classifier, for whichever transport produced the response.
enum class ModuleResponseKind {
    kJavaScript,
    kJson,
};

// The outcome of fetching one module over HTTP. Both transports produce this
// same verdict, so the synchronous fallback and the async graph walk cannot
// drift apart on what counts as a usable module.
struct ModuleFetchResult {
    bool ok = false;
    int status = 0;
    ModuleResponseKind kind = ModuleResponseKind::kJavaScript;
    // Normalized: an empty 2xx JavaScript body becomes the canonical empty
    // module. Meaningful only when `ok`.
    std::string body;
    std::string contentType;  // as received, parameters included
    // Reader-facing explanation, non-empty exactly when `!ok`. This is the text
    // that reaches the importer's rejection, so it names the URL and the cause.
    std::string failureReason;
};

// Synchronous module fetch with one retry on transport error — the fallback
// path for anything the module-graph walk missed. Blocks the calling thread.
// Returns `result.ok`.
bool HttpFetchModule(const std::string& url, ModuleFetchResult& result);

// An absolute bound on an async module fetch, retries included; nullopt =
// unbounded.
using ModuleFetchDeadline = std::optional<std::chrono::steady_clock::time_point>;

// Asynchronous single-URL module fetch — the I/O primitive behind the
// module-graph walk (see StartModuleGraphLoad in ModuleInternalCallbacks.h).
// Same response policy as HttpFetchModule, minus the JS-thread block:
//   - security gate (IsRemoteUrlAllowed) checked up front,
//   - a GET on a background thread through the active transport (see
//     ActiveModuleTransportName) with the same request shape as the sync
//     path, over persistent connections, and one retry on transport error.
// `fetchDeadline` is the enclosing graph load's fetch budget: each attempt
// clamps its connect and read timeouts to the time remaining, the
// transport-error retry is skipped once the budget cannot fit it, and an
// attempt that would start with no budget left fails instead. Time spent
// queued behind the concurrency cap counts against it. The timeouts bound one
// connect and each read, not the whole response, so a body that keeps
// trickling in can still finish past the deadline.
// `completion(result)` is invoked exactly once, on an arbitrary thread —
// callers must hop to their JS thread before touching V8.
//
// Concurrency is capped per host class (ModuleFetchConcurrency), process-wide
// rather than per host as NSURLSession does on iOS: the fetch threads are a
// process resource, and a dev session's modules all come from one origin. Over
// the cap the request is queued and picked up by a fetch thread of its class
// as one frees — the CALLER never blocks, so this stays safe to call from the
// JS thread.
void FetchModuleBodyAsync(
    const std::string& url, ModuleFetchDeadline fetchDeadline,
    std::function<void(ModuleFetchResult result)> completion);

// The transport both fetch paths use: "okhttp" when the app ships OkHttp
// (com.tns.OkHttpModuleFetcher: a dedicated client with an on-disk HTTP cache
// under <cacheDir>/ns-module-http-cache), otherwise "platform"
// (HttpURLConnection, uncached). Request headers, timeouts, redirects, the
// security gate and response classification are the same on both.
const char* ActiveModuleTransportName();

// Debug builds only (ns:module forcePlatformHttpTransport): fetch through the
// platform transport even when OkHttp is available, so that fallback stays
// testable in an app that ships OkHttp.
void SetForcePlatformModuleTransport(bool force);

// The HTTP module cache switch, process-wide: every isolate and both fetch
// paths. A fetch reads it once, when it is issued. Off, a fetch neither reads
// nor writes the cache and sends `Cache-Control: no-cache` and
// `Pragma: no-cache`, on either transport.
//
// Enabled = the setting (app config `moduleHttpCache`, the
// nativescript-no-module-cache launch option, then ns:module
// setHttpCacheEnabled) AND no inspector client has the cache disabled.
bool ModuleHttpCacheEnabled();
void SetModuleHttpCacheEnabled(bool enabled);
// +1 when an inspector client disables the cache, -1 when it re-enables it or
// disconnects.
void AddModuleHttpCacheInspectorDisable(int delta);

// Wipes the module cache (ModuleHttpCache.clear()), durably, before returning.
// Throws NativeScriptException when Java reports a failure.
void ClearModuleHttpCache();

// Which concurrency cap a module URL's fetches share.
//   kLoopback: the host is 127.0.0.1, [::1] or localhost. On a device that
//     is almost always `adb reverse`, whose listener overflows under a burst
//     of connects; every overflow costs the client a ~1 s SYN retry.
//   kRemote: any other host, where a fetch is bound by its round trip and
//     more connections in flight hide more of it.
enum class ModuleFetchHostClass { kLoopback, kRemote };

ModuleFetchHostClass ModuleFetchHostClassOf(const std::string& url);

const char* ModuleFetchHostClassName(ModuleFetchHostClass hostClass);

// How many fetches of `hostClass` run at once: `android.moduleFetchConcurrency`
// from the app config when set (validated by AppConfig.java), otherwise the
// built-in default for the class. Read from the config once per process.
size_t ModuleFetchConcurrency(ModuleFetchHostClass hostClass);

// ─────────────────────────────────────────────────────────────
// Remote-module security gate
//
// Seeded once from nativescript.config / package.json (`security.allowRemoteModules`,
// `security.remoteModuleAllowlist`) the first time a fetch is gated. Debug
// apps always allow. These values are not readable or writable through
// ns:runtime getConfig/setConfig — only nativescript.config at boot.

// In debug mode (Runtime.isDebuggable()): always returns true.
// Otherwise returns the boot-time `security.allowRemoteModules` value.
bool IsRemoteModulesAllowed();

// Whether `url` may be fetched as a remote ES module. Debug apps always
// allow. Production requires allowRemoteModules, then RemoteUrlAllowedByAllowlist.
bool IsRemoteUrlAllowed(const std::string& url);

// The allowlist IsRemoteUrlAllowed applies once remote modules are enabled.
struct RemoteModuleAllowlist {
    // False only when `security.remoteModuleAllowlist` is absent, not an
    // array, or an empty array: then every URL is allowed.
    bool inForce = false;
    // The usable items, each spelled the way the loader spells the URLs it
    // fetches (NormalizeHttpModuleUrl) so path-scoped entries compare against
    // resolved paths, or kept verbatim when it is not an http(s) URL. An item
    // that is not a string, is empty or has no exact UTF-8 form is not here:
    // it matches nothing but still keeps the list in force.
    std::vector<std::string> entries;
};

// The allowlist for the `security.remoteModuleAllowlist` config value: nullopt
// when it is absent or not an array, otherwise its items in order, each
// nullopt when it is not a string or has no exact UTF-8 form.
RemoteModuleAllowlist RemoteModuleAllowlistFromConfig(
        const std::optional<std::vector<std::optional<std::string>>>& items);

// Whether `url` (as fetched) passes `allowlist`: always when it is not in
// force, otherwise when one entry matches it by prefix with the match ending
// at a URL-component boundary.
bool RemoteUrlAllowedByAllowlist(const std::string& url, const RemoteModuleAllowlist& allowlist);

// Mirrors com.tns.Runtime.isDebuggable(), cached once via the security
// config init. Fail-safe false until initialized.
bool IsDebuggable();

}  // namespace tns

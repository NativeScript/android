#pragma once

#include <string>

#include "ns/http/ModuleFetch.h"

namespace tns {

// The HTTP module loader's policy and orchestration (gate, allowlist, request
// headers, timeouts, retry, fetch threads, classification, the cache switch,
// Clear-Site-Data) live in the shared core, ns/http/ModuleFetch.h. This
// runtime supplies the transport (OkHttp when the app ships it, otherwise
// HttpURLConnection), the platform config read, and the per-isolate
// canonicalization vocabulary.

using nativescript::common::http::CacheOpResult;
using nativescript::common::http::CanonicalizationConfig;
using nativescript::common::http::ClearModuleHttpCache;
using nativescript::common::http::FetchModuleBodyAsync;
using nativescript::common::http::HttpFetchModule;
using nativescript::common::http::IsRemoteModulesAllowed;
using nativescript::common::http::IsRemoteUrlAllowed;
using nativescript::common::http::ModuleFetchConcurrency;
using nativescript::common::http::ModuleFetchDeadline;
using nativescript::common::http::ModuleFetchHostClass;
using nativescript::common::http::ModuleFetchHostClassName;
using nativescript::common::http::ModuleFetchHostClassOf;
using nativescript::common::http::ModuleFetchResult;
using nativescript::common::http::ModuleHttpCacheEnabled;
using nativescript::common::http::ModuleResponseKind;
using nativescript::common::http::RemoteModuleAllowlist;
using nativescript::common::http::RemoteModuleAllowlistFromConfig;
using nativescript::common::http::RemoteUrlAllowedByAllowlist;
using nativescript::common::http::SetModuleHttpCacheDisabledBy;
using nativescript::common::http::SetModuleHttpCacheEnabled;

// The module registry key of an HTTP(S) URL: anything that is not HTTP(S)
// comes back unchanged; an http(s) URL is spelled by NormalizeHttpModuleUrl,
// then canonicalized with the calling isolate's vocabulary (ns:module
// `configureLoader({ canonicalization })`, see loader::SetCanonicalizationConfig in
// ns/loader/LoaderState.h). Isolate thread only.
std::string CanonicalizeHttpUrlKey(const std::string& url);

// CanonicalizeHttpUrlKey for a URL already spelled by NormalizeHttpModuleUrl.
std::string CanonicalizeNormalizedHttpUrlKey(const std::string& normalizedUrl);

// Debug builds only (ns:module forcePlatformHttpTransport): fetch through the
// platform transport even when OkHttp is available, so that fallback stays
// testable in an app that ships OkHttp.
void SetForcePlatformModuleTransport(bool force);

// com.tns.Runtime.isDebuggable(), read once. False when it cannot be read.
bool IsDebuggable();

}  // namespace tns

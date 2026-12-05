#pragma once

#include <string>

namespace tns {

// Whether `key` is spelled the way the loader keys an HTTP module: a lowercase
// `http://` or `https://` prefix, file modules being keyed by absolute paths.
// Deliberately not a URL parse: it gates the rule that an HTTP importer never
// reaches the filesystem implicitly, so a key the URL parser would reject (an
// IPv6 zone id, say) must still count as HTTP.
bool IsHttpRegistryKey(const std::string& key);

struct ModuleUrl {
  bool parsed = false;
  bool http = false;  // the scheme is http or https
  std::string href;
};

// `input` parsed with the WHATWG URL parser (the one behind JS `new URL()`):
// as an absolute URL when `base` is empty, otherwise as a path- or
// scheme-relative reference against `base`.
//
// An http(s) result keeps its authority as written by whichever string
// supplied it: tooling compares module URLs against the origin string it was
// configured with, so that spelling is part of a module's identity. The
// parser's own href is used whenever the written authority would not name the
// same URL.
ModuleUrl ParseModuleUrl(const std::string& input, const std::string& base);

// The spelling the loader gives `input` as an absolute http(s) module URL:
// ParseModuleUrl's href; `input` itself when the parser rejects it but it is
// spelled as an HTTP key (fail closed: it stays HTTP); empty when `input` is
// not an http(s) URL.
std::string NormalizeHttpModuleUrl(const std::string& input);

// The WHATWG origin (`scheme://host[:port]`, default port omitted, host
// lowercased) of an absolute http(s) URL; empty for anything else. Never part
// of a module's identity, which keeps the authority as written.
std::string HttpUrlOrigin(const std::string& url);

// The key the blob URL store is looked up by for `input`, per the File API's
// blob URL resolution: the URL serialized without its fragment, a query kept.
// Empty when `input` is not an absolute blob: URL.
std::string BlobStoreUrl(const std::string& input);

// Whether `s` starts with a URL scheme and ':' (`node:fs`, `blob:…`,
// `http://…`) rather than being a filesystem path.
bool HasUrlScheme(const std::string& s);

// The URL a module or script is reported under (script origin,
// import.meta.url, inspector target), from its registry key or path: an
// http(s) URL as NormalizeHttpModuleUrl spells it; any other string that
// carries a URL scheme unchanged; a filesystem path, or a file module key, as
// `file://` plus the absolute path verbatim (not percent-encoded) and then the
// key's query, `file:///app/` for an empty one. The only place a `file://` URL
// is built from a path.
std::string ReportedModuleUrl(const std::string& keyOrPath);

// The query of `specifier` as the URL parser serializes it, '?' included, the
// fragment dropped: what a file module's registry key carries after its path.
// "?" for an empty query, which the URL standard keeps distinct from none;
// empty when there is no query.
std::string ModuleQuery(const std::string& specifier);

// The filesystem path a file module's registry key, or a `file://` URL as
// ReportedModuleUrl spells it, names: everything before the first '?'. Empty
// for an empty string and for a key or URL with any other scheme. The one way
// a module key or script URL is read as a path; a file whose name contains
// '?' is read as path plus query.
std::string FileModulePath(const std::string& keyOrUrl);

}  // namespace tns

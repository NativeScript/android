#pragma once

#include <string>

namespace tns {

// The spelling the loader gives `input` as an absolute http(s) module URL:
// platform::ParseModuleUrl's href; `input` itself when the parser rejects it but it is
// spelled as an HTTP key (loader::IsHttpRegistryKey; fail closed: it stays
// HTTP); empty when `input` is not an http(s) URL.
std::string NormalizeHttpModuleUrl(const std::string& input);

// The WHATWG origin (`scheme://host[:port]`, default port omitted, host
// lowercased) of an absolute http(s) URL; empty for anything else. Never part
// of a module's identity, which keeps the authority as written.
std::string HttpUrlOrigin(const std::string& url);

}  // namespace tns

#include "ModuleUrl.h"

#include <string>
#include <string_view>
#include <utility>

#include "ada/ada.h"
#include "ns/Platform.h"
#include "ns/loader/ModuleIdentity.h"

// platform::ParseModuleUrl and BlobStoreUrl follow the core's reference
// implementation (runtime-common tests/AdaUrl.cpp) over this runtime's ada.

namespace {

bool HasHttpScheme(const ada::url_aggregator& url) {
  return url.type == ada::scheme::type::HTTP ||
         url.type == ada::scheme::type::HTTPS;
}

// The authority (userinfo, host, port) of an absolute or scheme-relative URL
// exactly as written, or empty when `url` does not spell one plainly.
std::string_view WrittenAuthority(std::string_view url) {
  size_t start = 0;
  if (url.substr(0, 2) == "//") {
    start = 2;
  } else {
    const size_t colon = url.find(':');
    if (colon == std::string_view::npos || url.substr(colon, 3) != "://") {
      return std::string_view();
    }
    start = colon + 3;
  }
  const size_t end = url.find_first_of("/?#", start);
  const std::string_view authority =
      url.substr(start, end == std::string_view::npos ? end : end - start);
  for (const char c : authority) {
    if (static_cast<unsigned char>(c) <= 0x20 || c == '\\') {
      return std::string_view();
    }
  }
  return authority;
}

}  // namespace

namespace nativescript::common::platform {

ModuleUrl ParseModuleUrl(std::string_view input, std::string_view base) {
  ModuleUrl result;
  ada::result<ada::url_aggregator> url;
  if (base.empty()) {
    url = ada::parse<ada::url_aggregator>(input, nullptr);
  } else {
    auto baseUrl = ada::parse<ada::url_aggregator>(base, nullptr);
    if (!baseUrl) {
      return result;
    }
    url = ada::parse<ada::url_aggregator>(input, &baseUrl.value());
  }
  if (!url) {
    return result;
  }
  result.parsed = true;
  result.http = HasHttpScheme(*url);
  result.href = std::string(url->get_href());
  if (!result.http) {
    return result;
  }

  const std::string_view authority = WrittenAuthority(
      base.empty() || input.substr(0, 2) == "//" ? input : base);
  if (authority.empty()) {
    return result;
  }
  const std::string_view href = url->get_href();
  const size_t authorityStart = url->get_protocol().size() + 2;
  const size_t pathnameStart = url->get_components().pathname_start;
  if (href.substr(authorityStart, pathnameStart - authorityStart) ==
      authority) {
    return result;
  }
  // Everything after the authority comes from the parser's own href: its
  // getters drop an empty query's '?' and an empty fragment's '#'.
  std::string written(url->get_protocol());
  written.append("//").append(authority).append(href.substr(pathnameStart));
  auto reparsed = ada::parse<ada::url_aggregator>(written, nullptr);
  if (reparsed && reparsed->get_href() == href) {
    result.href = std::move(written);
  }
  return result;
}

std::string BlobStoreUrl(std::string_view input) {
  // Fast reject only: the parser drops leading C0 controls and spaces.
  size_t first = 0;
  while (first < input.size() &&
         static_cast<unsigned char>(input[first]) <= 0x20) {
    first++;
  }
  if (first == input.size() || (input[first] != 'b' && input[first] != 'B')) {
    return std::string();
  }
  auto url = ada::parse<ada::url_aggregator>(input, nullptr);
  if (!url || url->get_protocol() != "blob:") {
    return std::string();
  }
  url->set_hash("");
  return std::string(url->get_href());
}

}  // namespace nativescript::common::platform

namespace tns {

std::string HttpUrlOrigin(const std::string& url) {
  auto parsed = ada::parse<ada::url_aggregator>(url, nullptr);
  if (!parsed || !HasHttpScheme(*parsed)) {
    return std::string();
  }
  return parsed->get_origin();
}

std::string NormalizeHttpModuleUrl(const std::string& input) {
  // Fast reject only: the parser drops leading C0 controls and spaces, after
  // which an http(s) URL (or an HTTP key) starts with 'h' or 'H'.
  size_t first = 0;
  while (first < input.size() &&
         static_cast<unsigned char>(input[first]) <= 0x20) {
    first++;
  }
  if (first == input.size() || (input[first] != 'h' && input[first] != 'H')) {
    return std::string();
  }
  const nativescript::common::platform::ModuleUrl url =
      nativescript::common::platform::ParseModuleUrl(input, std::string_view());
  if (url.parsed) {
    return url.http ? url.href : std::string();
  }
  return nativescript::common::loader::IsHttpRegistryKey(input) ? input
                                                              : std::string();
}

}  // namespace tns

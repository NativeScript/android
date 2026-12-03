#ifndef EXACT_UTF8_H_
#define EXACT_UTF8_H_

#include <jni.h>

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

#include "v8.h"

namespace tns {

// The exact UTF-8 bytes of a UTF-16 string, sized by length so an embedded
// U+0000 is kept; nullopt for a string with a lone surrogate, which has no
// UTF-8 spelling. JNI's GetStringUTFChars and V8's Utf8Value are not exact:
// the first writes modified UTF-8 (U+0000 as C0 80, supplementary characters
// as surrogate pairs), the second replaces a lone surrogate with U+FFFD.
inline std::optional<std::string> Utf16ToExactUtf8(const uint16_t* units, size_t length) {
    std::string out;
    out.reserve(length);
    for (size_t i = 0; i < length; i++) {
        uint32_t cp = units[i];
        if (cp >= 0xD800 && cp <= 0xDBFF) {
            if (i + 1 >= length || units[i + 1] < 0xDC00 || units[i + 1] > 0xDFFF) {
                return std::nullopt;
            }
            cp = 0x10000 + ((cp - 0xD800) << 10) + (units[i + 1] - 0xDC00);
            i++;
        } else if (cp >= 0xDC00 && cp <= 0xDFFF) {
            return std::nullopt;
        }
        if (cp < 0x80) {
            out.push_back(static_cast<char>(cp));
        } else if (cp < 0x800) {
            out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else if (cp < 0x10000) {
            out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else {
            out.push_back(static_cast<char>(0xF0 | (cp >> 18)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        }
    }
    return out;
}

inline std::optional<std::string> ToExactUtf8(v8::Isolate* isolate, v8::Local<v8::String> value) {
    std::vector<uint16_t> units(value->Length());
    value->WriteV2(isolate, 0, value->Length(), units.data());
    return Utf16ToExactUtf8(units.data(), units.size());
}

// nullopt for a null jstring too.
inline std::optional<std::string> ToExactUtf8(JNIEnv* env, jstring value) {
    if (value == nullptr) {
        return std::nullopt;
    }
    const jsize length = env->GetStringLength(value);
    std::vector<jchar> units(length);
    env->GetStringRegion(value, 0, length, units.data());
    return Utf16ToExactUtf8(reinterpret_cast<const uint16_t*>(units.data()), units.size());
}

}  // namespace tns

#endif  // EXACT_UTF8_H_

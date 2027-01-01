#ifndef NATIVENAMESPACES_H_
#define NATIVENAMESPACES_H_

#include <string>

#include "v8.h"

namespace tns {

/*
 * The `ns:native` builtin (docs/ns-builtin-modules.md, rfcs#58): lazy views of
 * one JVM package each, `ns:native/android/<package>`, over the same
 * per-runtime constructor cache the global package objects read, so a class is
 * the same object however it is reached; and of one C library each,
 * `ns:native/shared/<library>` and `ns:native/android/lib<name>`, which no
 * global gives access to.
 */
class NativeNamespaces {
public:
    // Every specifier under `ns:native/`, well-formed or not. The base
    // `ns:native` module is an ordinary registry row.
    static bool IsNamespaceSpecifier(const std::string& specifier);

    /*
     * The ES module for an `ns:native/<platform>/<namespace>` specifier: one
     * `default` export, the namespace object, so it never enumerates the
     * namespace. Throws and returns empty for any other `ns:native/` form.
     */
    static v8::MaybeLocal<v8::Module> GetModule(v8::Local<v8::Context> context,
                                                const std::string& specifier);

    // The natives ns-native.js exports: namespace, resolve and tryResolve.
    static v8::MaybeLocal<v8::Object> Binding(v8::Local<v8::Context> context);
};

}  // namespace tns

#endif /* NATIVENAMESPACES_H_ */

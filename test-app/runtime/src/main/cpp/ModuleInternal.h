/*
 * Module.h
 *
 *  Created on: Jun 24, 2015
 *      Author: gatanasov
 */

#ifndef JNI_MODULE_H_
#define JNI_MODULE_H_

#include "JEnv.h"
#include "v8.h"
#include "ns/loader/EvaluationPolicy.h"

#include <ctime>
#include <string>
#include <map>

namespace tns {

using nativescript::common::loader::ModuleEvaluationOptions;
using nativescript::common::loader::ModuleEvaluationPolicy;

class ModuleInternal {
    public:
        ModuleInternal();

        ~ModuleInternal();

        void Init(v8::Isolate* isolate, const std::string& baseDir = "");

        /*
         * Runs the module at `path` to completion: CommonJS through require(),
         * an ES module through a pumping load that waits for its top-level
         * await (Java needs what it defines as soon as this returns).
         */
        void Load(v8::Local<v8::Context> context, const std::string& path);

        /*
         * A worker's entry. Failures go to the worker scope's `onerror`
         * handler (if implemented before the exception was thrown). Returns
         * an ES module entry's evaluation promise while its top-level await
         * is still running, for the worker's own loop to settle; otherwise
         * empty.
         */
        v8::MaybeLocal<v8::Promise> LoadWorker(v8::Local<v8::Context> context, const std::string& path);

        /*
         * Resolves `path` against `baseDir` through the Java module resolver and returns the
         * canonical resolved path - extension (.js then .mjs) and directory/index resolution
         * included. Throws when nothing resolves.
         * Used before initializing workers, both to ensure a thread will not be created when the
         * file doesn't exist and to hand the worker the very file that was validated here.
         */
        static std::string CheckFileExists(v8::Isolate* isolate, const std::string& path, const std::string& baseDir);

        /*
         * Whether `path` names a module the HTTP loader owns. Classifies the
         * NORMALIZED form: a scheme separator collapsed by a path normalizer
         * (`http:/host/...`) must still route to the HTTP loader, or the same
         * string classifies as a filesystem path and repairs itself only after
         * taking the wrong branch.
         */
        static bool IsHttpModulePath(const std::string& path);

        /*
         * Installs `createRequire` on the `ns:module` binding object. Kept here rather
         * than with the dev-loader members because it hands out the very require the
         * CommonJS loader builds for every module.
         */
        static bool InstallCreateRequireBinding(v8::Local<v8::Context> context,
                                                v8::Local<v8::Object> binding);

        /*
         * platform::RequireFileForImport: module.exports of the file at canonical
         * `path`, through require()'s cache. Any extension but `.so` loads as a
         * CommonJS script. Empty, with an exception pending, on failure.
         */
        v8::MaybeLocal<v8::Value> RequireFileForImport(v8::Local<v8::Context> context,
                                                       const std::string& path);

        static int MODULE_PROLOGUE_LENGTH;
    private:
        enum class ModulePathKind {
            Global,
            Relative,
            Absolute
        };

        struct ModuleCacheEntry {
            ModuleCacheEntry(v8::Persistent<v8::Object>* _obj)
                    : obj(_obj), isData(false) {
            }

            ModuleCacheEntry(v8::Persistent<v8::Object>* _obj, bool _isData)
                    : obj(_obj), isData(_isData) {
            }

            bool isData;
            v8::Persistent<v8::Object>* obj;
        };

        /*
         * The require the require factory is handed. It honours the evaluation
         * options the factory forwards as trailing arguments, so it must never be
         * reachable from app code — see RequirePublicCallback.
         */
        static void RequireCallback(const v8::FunctionCallbackInfo<v8::Value>& args);

        /*
         * The require installed on the global. Reads the specifier and the calling
         * directory only, and always evaluates under the strict defaults.
         */
        static void RequirePublicCallback(const v8::FunctionCallbackInfo<v8::Value>& args);

        // Argument validation and the C++/V8 exception boundary shared by both.
        static void DispatchRequire(const v8::FunctionCallbackInfo<v8::Value>& args,
                                    bool honorEvaluationOptions);

        static void RequireNativeCallback(const v8::FunctionCallbackInfo<v8::Value>& args);

        static void CreateRequireCallback(const v8::FunctionCallbackInfo<v8::Value>& args);

        void RequireCallbackImpl(const v8::FunctionCallbackInfo<v8::Value>& args,
                                 bool honorEvaluationOptions);

        v8::Local<v8::Object> LoadImpl(v8::Isolate* isolate, const std::string& moduleName,
                                       const std::string& baseDir, bool& isData,
                                       const ModuleEvaluationOptions& options);

        v8::Local<v8::Object> LoadModule(v8::Isolate* isolate, const std::string& path,
                                         const std::string& moduleCacheKey,
                                         const ModuleEvaluationOptions& options,
                                         bool anyExtensionAsScript = false);

        v8::Local<v8::Object> LoadData(v8::Isolate* isolate, const std::string& path);

        v8::Local<v8::Script> LoadScript(v8::Isolate* isolate, const std::string& modulePath, const v8::Local<v8::String>& fullRequiredModulePath);

        /*
         * A require bound to `dirName`, whose ES module loads evaluate under `options`.
         * The options ride along as trailing arguments to the require factory, so
         * nothing about them is ambient — and they are resolved once at mint time,
         * never per require() call.
         *
         * Empty when minting was interrupted - the isolate is terminating - in
         * which case nothing is cached and the termination is left pending.
         */
        v8::MaybeLocal<v8::Function> GetRequireFunction(v8::Isolate* isolate,
                                                        const std::string& dirName,
                                                        const ModuleEvaluationOptions& options);

        ModulePathKind GetModulePathKind(const std::string& path);

    public:
        static jclass MODULE_CLASS;
        static jmethodID RESOLVE_PATH_METHOD_ID;
        static jmethodID GET_APPLICATION_FILES_PATH_METHOD_ID;
        static const char* MODULE_PROLOGUE;
        static const char* MODULE_EPILOGUE;

        v8::Isolate* m_isolate;
        v8::Persistent<v8::Function>* m_requireFunction;
        v8::Persistent<v8::Function>* m_requireFactoryFunction;
        robin_hood::unordered_map<std::string, v8::Persistent<v8::Function>*> m_requireCache;
        robin_hood::unordered_map<std::string, ModuleCacheEntry> m_loadedModules;

        class TempModule {
            public:
                TempModule(ModuleInternal* module, const std::string& modulePath, const std::string& cacheKey, v8::Persistent<v8::Object>* poModuleObj)
                    :m_module(module), m_dispose(true), m_modulePath(modulePath), m_cacheKey(cacheKey), m_poModuleObj(poModuleObj) {
                    m_module->m_loadedModules.emplace(m_modulePath, ModuleCacheEntry(m_poModuleObj));
                    m_module->m_loadedModules.emplace(m_cacheKey, ModuleCacheEntry(m_poModuleObj));
                }

                ~TempModule() {
                    if (m_dispose) {
                        m_module->m_loadedModules.erase(m_modulePath);
                        m_module->m_loadedModules.erase(m_cacheKey);
                        // The isolate is alive on this path, so the handle is
                        // released rather than left for isolate disposal.
                        m_poModuleObj->Reset();
                        delete m_poModuleObj;
                    }
                }

                void SaveToCache() {
                    m_dispose = false;
                }

            private:
                bool m_dispose;
                ModuleInternal* m_module;
                std::string m_modulePath;
                std::string m_cacheKey;
                v8::Persistent<v8::Object>* m_poModuleObj;
        };

};
}

#endif /* JNI_MODULE_H_ */

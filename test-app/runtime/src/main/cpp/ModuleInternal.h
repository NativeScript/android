/*
 * Module.h
 *
 *  Created on: Jun 24, 2015
 *      Author: gatanasov
 */

#ifndef JNI_MODULE_H_
#define JNI_MODULE_H_

#include "v8.h"

#include <string>

namespace tns {

class ModuleInternal {
    public:
        ModuleInternal();

        void Init(v8::Isolate* isolate);

        /*
         * Runs the module at absolute `path` to completion: a CommonJS file as
         * require() runs it, an ES module through a pumping load that waits for
         * its top-level await (Java needs what it defines as soon as this
         * returns).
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
         * Whether `path` names a module the HTTP loader owns. Classifies the
         * NORMALIZED form: a scheme separator collapsed by a path normalizer
         * (`http:/host/...`) must still route to the HTTP loader, or the same
         * string classifies as a filesystem path and repairs itself only after
         * taking the wrong branch.
         */
        static bool IsHttpModulePath(const std::string& path);

    private:
        v8::Isolate* m_isolate;
};
}

#endif /* JNI_MODULE_H_ */

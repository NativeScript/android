/*
 * Module.cpp
 *
 *  Created on: Jun 24, 2015
 *      Author: gatanasov
 */
#include "ModuleInternal.h"
#include "ManualInstrumentation.h"
#include "ModuleUrl.h"
#include "NativeScriptException.h"
#include "CallbackHandlers.h"
#include "ns/JsError.h"
#include "ns/loader/Boot.h"
#include "ns/loader/CommonJs.h"
#include "ns/loader/Evaluate.h"
#include "ns/loader/ModuleIdentity.h"

using namespace v8;
using namespace std;
using namespace tns;

using nativescript::common::loader::ModuleEvaluationOptions;
using nativescript::common::loader::ModuleEvaluationPolicy;

bool ModuleInternal::IsHttpModulePath(const std::string& path) {
    return !NormalizeHttpModuleUrl(path).empty();
}

ModuleInternal::ModuleInternal()
    : m_isolate(nullptr) {
}

void ModuleInternal::Init(Isolate* isolate) {
    m_isolate = isolate;
    nativescript::common::loader::InstallCommonJs(isolate->GetCurrentContext());
}

void ModuleInternal::Load(Local<Context> context, const string& path) {
    TNSPERF();
    // The ES module branch compiles and links against
    // isolate->GetCurrentContext(); a caller that enters the isolate through a
    // fresh Isolate::Scope has no current context, and CompileModule would
    // dereference a null native context.
    Context::Scope context_scope(context);
    const ModuleEvaluationOptions waitForTopLevelAwait =
            ModuleEvaluationOptions::Require(ModuleEvaluationPolicy::kSyncPumping);
    if (nativescript::common::loader::IsEsModuleEntry(path)) {
        nativescript::common::loader::LoadEsModule(context, path, waitForTopLevelAwait);
        return;
    }
    // A .js file with ES module syntax comes back still evaluating when its
    // top-level await is pending; loading it again waits for that evaluation.
    if (!nativescript::common::loader::RunCommonJsEntry(context, path).IsEmpty()) {
        nativescript::common::loader::LoadEsModule(context, path, waitForTopLevelAwait);
    }
}

MaybeLocal<Promise> ModuleInternal::LoadWorker(Local<Context> context, const string& path) {
    TNSPERF();
    auto isolate = m_isolate;
    TryCatch tc(isolate);
    MaybeLocal<Promise> pendingEntry;

    try {
        Context::Scope contextScope(context);
        pendingEntry = nativescript::common::loader::IsEsModuleEntry(path)
                               ? nativescript::common::loader::RunEsModuleEntry(context, path)
                               : nativescript::common::loader::RunCommonJsEntry(context, path);
    } catch (NativeScriptException& e) {
        e.ReThrowToV8();
    } catch (nativescript::common::JsError& e) {
        e.ThrowToV8(isolate);
    } catch (nativescript::common::Terminated&) {
        // A terminating worker reports nothing to its onerror.
    }

    if (tc.HasCaught()) {
        // This will handle any errors that occur when first loading a script (new worker)
        // exceptions include: syntax errors, throw statements, access of properties of undefined objects
        // Check if `onerror` handle is implemented
        // Web behaviour - if onerror handle comes before exception throw - execute it, else - bubble up to main's worker object
        CallbackHandlers::CallWorkerScopeOnErrorHandle(isolate, tc);
        return MaybeLocal<Promise>();
    }
    return pendingEntry;
}

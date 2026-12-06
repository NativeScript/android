#include "Base64.h"

#include "BuiltinLoader.h"
#include "Util.h"
#include "ns/Base64Binding.h"

using namespace v8;

namespace tns {

namespace {

MaybeLocal<Object> CreateBinding(Local<Context> context) {
    Isolate* isolate = v8::Isolate::GetCurrent();
    Local<Object> binding = Object::New(isolate);
    tns::SetMethodNoSideEffect(context, binding, "btoa", nativescript::common::base64::Btoa);
    tns::SetMethodNoSideEffect(context, binding, "atob", nativescript::common::base64::Atob);
    return binding;
}

}  // namespace

MaybeLocal<Object> Base64::GetExports(Local<Context> context) {
    return BuiltinLoader::GetExports(context, BuiltinId::kBase64, CreateBinding);
}

}  // namespace tns

#ifndef INSPECTORMODULE_H_
#define INSPECTORMODULE_H_

#include "v8.h"

namespace tns {

// The natives of the ns:inspector builtin module (js/ns-inspector.js). Built
// in every isolate and build; `available` is false where no frontend can
// attach: release builds, workers, and apps that are not debuggable.
v8::MaybeLocal<v8::Object> NsInspectorBinding(v8::Local<v8::Context> context);

}  // namespace tns

#endif /* INSPECTORMODULE_H_ */

#include "JEnv.h"
#include "NativeScriptException.h"
#include <sstream>
#include "JsV8InspectorClient.h"
#include "ArgConverter.h"

using namespace tns;
using namespace std;

JNIEXPORT extern "C" void Java_com_tns_AndroidJsV8Inspector_init(JNIEnv* env, jobject object) {
    JsV8InspectorClient::GetInstance()->init();
}

JNIEXPORT extern "C" void Java_com_tns_AndroidJsV8Inspector_waitForFrontends(JNIEnv* env, jobject instance, jboolean shouldBreak) {
    JsV8InspectorClient::GetInstance()->waitForDebugger(shouldBreak == JNI_TRUE);
}

// The three below run on a frontend's websocket thread, and must never
// propagate a native exception into it.

JNIEXPORT extern "C" void Java_com_tns_AndroidJsV8Inspector_frontendConnected(JNIEnv* env, jclass clazz, jlong connectionId, jobject socket) {
    try {
        if (JsV8InspectorClient* client = JsV8InspectorClient::GetInstanceIfCreated()) {
            client->onFrontendConnected(static_cast<uint64_t>(connectionId), socket);
        }
    } catch (...) {
    }
}

JNIEXPORT extern "C" void Java_com_tns_AndroidJsV8Inspector_frontendDisconnected(JNIEnv* env, jclass clazz, jlong connectionId) {
    try {
        if (JsV8InspectorClient* client = JsV8InspectorClient::GetInstanceIfCreated()) {
            client->onFrontendDisconnected(static_cast<uint64_t>(connectionId));
        }
    } catch (...) {
    }
}

JNIEXPORT extern "C" void Java_com_tns_AndroidJsV8Inspector_frontendMessage(JNIEnv* env, jclass clazz, jlong connectionId, jstring jMessage) {
    try {
        if (JsV8InspectorClient* client = JsV8InspectorClient::GetInstanceIfCreated()) {
            client->onFrontendMessageReceived(static_cast<uint64_t>(connectionId), ArgConverter::jstringToString(jMessage));
        }
    } catch (...) {
    }
}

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

JNIEXPORT extern "C" void Java_com_tns_AndroidJsV8Inspector_connect(JNIEnv* env, jobject instance, jobject connection) {
    JsV8InspectorClient::GetInstance()->disconnect();
    JsV8InspectorClient::GetInstance()->connect(connection);
}

JNIEXPORT extern "C" void Java_com_tns_AndroidJsV8Inspector_scheduleBreak(JNIEnv* env, jobject instance) {
    JsV8InspectorClient::GetInstance()->scheduleBreak();
}

JNIEXPORT extern "C" void Java_com_tns_AndroidJsV8Inspector_disconnect(JNIEnv* env, jclass clazz, jobject socket) {
    JsV8InspectorClient::GetInstance()->disconnect(socket);
}

JNIEXPORT extern "C" void Java_com_tns_AndroidJsV8Inspector_socketClosed(JNIEnv* env, jclass clazz, jobject socket) {
    try {
        JsV8InspectorClient::GetInstance()->SocketClosed(socket);
    } catch (...) {
        // must never propagate a native exception into the websocket thread
    }
}

JNIEXPORT extern "C" void Java_com_tns_AndroidJsV8Inspector_dispatchMessage(JNIEnv* env, jobject instance, jstring jMessage) {
    std::string message = ArgConverter::jstringToString(jMessage);
    JsV8InspectorClient::GetInstance()->dispatchMessage(message);
}

JNIEXPORT extern "C" jstring Java_com_tns_AndroidJsV8Inspector_handleMessageOnSocketThread(JNIEnv* env, jobject instance, jstring jMessage, jobject socket) {
    try {
        std::string message = ArgConverter::jstringToString(jMessage);
        std::string response;
        if (JsV8InspectorClient::GetInstance()->handleMessageOnSocketThread(message, socket, response)) {
            // Handled; an empty string means any replies were already sent.
            return env->NewStringUTF(response.c_str());
        }
    } catch (...) {
        // must never propagate a native exception into the websocket thread
    }

    // Not handled -> Java queues it to the main-thread dispatcher.
    return nullptr;
}

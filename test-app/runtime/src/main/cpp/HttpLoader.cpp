#include "HttpLoader.h"

#include <algorithm>
#include <atomic>
#include <mutex>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "ArgConverter.h"
#include "ExactUtf8.h"
#include "JEnv.h"
#include "ModuleUrl.h"
#include "NativeScriptException.h"
#include "Runtime.h"
#include "TraceLog.h"
#include "ns/http/ModuleTransport.h"
// CanonicalizeHttpUrlKey reads the calling isolate's canonicalization
// vocabulary — the one loader dependency here.
#include "ns/loader/LoaderState.h"

namespace tns {

namespace http = nativescript::common::http;

bool IsDebuggable() {
    static std::once_flag once;
    static bool debuggable = false;
    std::call_once(once, [] {
        JEnv env;
        try {
            jclass runtimeClass = env.FindClass("com/tns/Runtime");
            if (runtimeClass != nullptr) {
                jmethodID mid = env.GetStaticMethodID(runtimeClass, "isDebuggable", "()Z");
                debuggable = env.CallStaticBooleanMethod(runtimeClass, mid) == JNI_TRUE;
            }
        } catch (...) {
            // Not debuggable.
        }
        static_cast<JNIEnv*>(env)->ExceptionClear();
    });
    return debuggable;
}

// ─────────────────────────────────────────────────────────────
// Canonical module keys

std::string CanonicalizeHttpUrlKey(const std::string& url) {
    const std::string normalizedUrl = NormalizeHttpModuleUrl(url);
    return normalizedUrl.empty() ? url : CanonicalizeNormalizedHttpUrlKey(normalizedUrl);
}

std::string CanonicalizeNormalizedHttpUrlKey(const std::string& normalizedUrl) {
    return http::CanonicalizeNormalizedHttpUrlKey(
            normalizedUrl,
            nativescript::common::loader::CanonicalizationConfigFor(v8::Isolate::TryGetCurrent()));
}

// ─────────────────────────────────────────────────────────────
// The transport: one attempt over OkHttp or HttpURLConnection

namespace {

// Describes and clears a pending Java exception. The introspection calls go
// through the raw JNIEnv: JEnv's wrappers turn a pending Java exception into a
// thrown NativeScriptException, which here would replace the exception being
// described with the failure to describe it.
bool DrainPendingJniException(JEnv& env, std::string& outClassName, std::string& outMessage) {
    outClassName.clear();
    outMessage.clear();
    JNIEnv* raw = env;
    jthrowable th = raw->ExceptionOccurred();
    if (!th) return false;
    raw->ExceptionClear();

    jclass clsThrowable = env.GetObjectClass(th);
    if (clsThrowable) {
        jclass clsClass = env.FindClass("java/lang/Class");
        if (clsClass) {
            jmethodID getName = env.GetMethodID(clsClass, "getName", "()Ljava/lang/String;");
            if (getName) {
                jstring jName = static_cast<jstring>(raw->CallObjectMethod(clsThrowable, getName));
                raw->ExceptionClear();
                if (jName) {
                    outClassName = ArgConverter::jstringToString(jName);
                }
            }
        }
        jmethodID toString = env.GetMethodID(clsThrowable, "toString", "()Ljava/lang/String;");
        if (toString) {
            jstring jMsg = static_cast<jstring>(raw->CallObjectMethod(th, toString));
            raw->ExceptionClear();
            if (jMsg) {
                outMessage = ArgConverter::jstringToString(jMsg);
            }
        }
    }
    raw->ExceptionClear();
    return true;
}

// A blocking network call on the JS thread is exactly what StrictMode is meant
// to flag, so the fetch relaxes the thread policy — but the policy belongs to
// the app, not to this request: whatever runs next on this thread must get its
// own policy back, including when the fetch leaves through an exception.
// Restoring uses the raw JNIEnv (JEnv's wrappers throw, and a destructor may
// run mid-unwind).
struct StrictModeScope {
    JNIEnv* jni = nullptr;
    jclass clsStrict = nullptr;
    jmethodID setThreadPolicy = nullptr;
    jobject savedPolicy = nullptr;

    explicit StrictModeScope(JEnv& env) {
        // Every bail must clear: FindClass/GetMethodID return null WITH an
        // exception pending, and leaving one armed makes the caller's next
        // JNI call illegal.
        JNIEnv* raw = env;
        clsStrict = env.FindClass("android/os/StrictMode");
        jclass clsPolicyBuilder = env.FindClass("android/os/StrictMode$ThreadPolicy$Builder");
        if (!clsStrict || !clsPolicyBuilder) {
            raw->ExceptionClear();
            return;
        }
        jmethodID getThreadPolicy = env.GetStaticMethodID(
                clsStrict, "getThreadPolicy", "()Landroid/os/StrictMode$ThreadPolicy;");
        jmethodID setter = env.GetStaticMethodID(
                clsStrict, "setThreadPolicy", "(Landroid/os/StrictMode$ThreadPolicy;)V");
        if (!getThreadPolicy || !setter) {
            raw->ExceptionClear();
            return;
        }
        // No captured policy means no way back, so leave the thread alone
        // rather than relaxing it permanently.
        jobject captured = env.CallStaticObjectMethod(clsStrict, getThreadPolicy);
        if (!captured) {
            raw->ExceptionClear();
            return;
        }

        jmethodID builderCtor = env.GetMethodID(clsPolicyBuilder, "<init>", "()V");
        jobject builder = builderCtor ? env.NewObject(clsPolicyBuilder, builderCtor) : nullptr;
        if (!builder) {
            raw->ExceptionClear();
            return;
        }
        jmethodID permitAll = env.GetMethodID(clsPolicyBuilder, "permitAll",
                                              "()Landroid/os/StrictMode$ThreadPolicy$Builder;");
        jobject builder2 = permitAll ? env.CallObjectMethod(builder, permitAll) : builder;
        jmethodID build = env.GetMethodID(clsPolicyBuilder, "build",
                                          "()Landroid/os/StrictMode$ThreadPolicy;");
        jobject policy = build ? env.CallObjectMethod(builder2 ? builder2 : builder, build)
                               : nullptr;
        if (!policy) {
            raw->ExceptionClear();
            return;
        }
        env.CallStaticVoidMethod(clsStrict, setter, policy);
        // Armed only once the permissive policy is actually in force. The
        // saved policy is a global ref so the restore does not depend on any
        // JNI local frame the caller pushed around this scope.
        setThreadPolicy = setter;
        savedPolicy = env.NewGlobalRef(captured);
        jni = env;
    }

    StrictModeScope(const StrictModeScope&) = delete;
    StrictModeScope& operator=(const StrictModeScope&) = delete;

    ~StrictModeScope() {
        if (jni == nullptr) return;
        jni->CallStaticVoidMethod(clsStrict, setThreadPolicy, savedPolicy);
        jni->DeleteGlobalRef(savedPolicy);
        jni->ExceptionClear();
    }
};

// Alternating header names and values, in order; null, with nothing pending,
// when the array could not be built.
jobjectArray NewHeaderArray(JEnv& env, const std::vector<http::RequestHeader>& headers) {
    JNIEnv* raw = env;
    jclass clsString = env.FindClass("java/lang/String");
    if (clsString == nullptr) {
        raw->ExceptionClear();
        return nullptr;
    }
    jobjectArray array =
            raw->NewObjectArray(static_cast<jsize>(headers.size() * 2), clsString, nullptr);
    if (array == nullptr) {
        raw->ExceptionClear();
        return nullptr;
    }
    jsize index = 0;
    for (const http::RequestHeader& header : headers) {
        for (const std::string* text : {&header.name, &header.value}) {
            jstring jText = raw->NewStringUTF(text->c_str());
            if (jText == nullptr) {
                raw->ExceptionClear();
                return nullptr;
            }
            raw->SetObjectArrayElement(array, index++, jText);
            raw->DeleteLocalRef(jText);
        }
    }
    return array;
}

// The strings of a Java String[], null elements skipped.
std::vector<std::string> StringArrayValues(JNIEnv* raw, jobjectArray array) {
    std::vector<std::string> values;
    if (array == nullptr) {
        return values;
    }
    const jsize length = raw->GetArrayLength(array);
    for (jsize i = 0; i < length; i++) {
        auto value = static_cast<jstring>(raw->GetObjectArrayElement(array, i));
        if (value != nullptr) {
            values.push_back(ArgConverter::jstringToString(value));
            raw->DeleteLocalRef(value);
        }
    }
    return values;
}

// ── OkHttp ──────────────────────────────────────────────────

struct OkHttpBridge {
    jclass fetcher = nullptr;
    jmethodID fetch = nullptr;
    jfieldID status = nullptr;
    jfieldID contentType = nullptr;
    jfieldID body = nullptr;
    jfieldID finalUrl = nullptr;
    jfieldID clearSiteData = nullptr;
};

std::atomic<bool> s_forcePlatformTransport{false};
std::atomic<bool> s_okHttpIncompatible{false};

// Null when the app does not ship OkHttp. isAvailable() is the first call into
// the bridge: nothing else there may run without okhttp3.
const OkHttpBridge* OkHttpBridgeIfAvailable() {
    static std::once_flag once;
    static OkHttpBridge bridge;
    static bool available = false;
    std::call_once(once, [] {
        try {
            JEnv env;
            JNIEnv* raw = env;
            jclass fetcher = env.FindClass("com/tns/OkHttpModuleFetcher");
            jclass result = fetcher ? env.FindClass("com/tns/OkHttpModuleFetcher$Result") : nullptr;
            if (!fetcher || !result) {
                raw->ExceptionClear();
                return;
            }
            jmethodID isAvailable = raw->GetStaticMethodID(fetcher, "isAvailable", "()Z");
            if (!isAvailable) {
                raw->ExceptionClear();
                return;
            }
            const jboolean okhttp = raw->CallStaticBooleanMethod(fetcher, isAvailable);
            if (raw->ExceptionCheck() || okhttp != JNI_TRUE) {
                raw->ExceptionClear();
                return;
            }
            bridge.fetch = raw->GetStaticMethodID(
                    fetcher, "fetch",
                    "(Ljava/lang/String;[Ljava/lang/String;IIZ)Lcom/tns/OkHttpModuleFetcher$Result;");
            bridge.status = bridge.fetch ? raw->GetFieldID(result, "status", "I") : nullptr;
            bridge.contentType = bridge.status ? raw->GetFieldID(result, "contentType",
                                                                 "Ljava/lang/String;")
                                               : nullptr;
            bridge.body = bridge.contentType ? raw->GetFieldID(result, "body", "[B") : nullptr;
            bridge.finalUrl =
                    bridge.body ? raw->GetFieldID(result, "finalUrl", "Ljava/lang/String;") : nullptr;
            bridge.clearSiteData = bridge.finalUrl ? raw->GetFieldID(result, "clearSiteData",
                                                                     "[Ljava/lang/String;")
                                                   : nullptr;
            if (!bridge.clearSiteData) {
                raw->ExceptionClear();
                return;
            }
            bridge.fetcher = fetcher;
            available = true;
        } catch (...) {
            // Platform transport.
        }
    });
    return available ? &bridge : nullptr;
}

const OkHttpBridge* ActiveOkHttpBridge() {
    if (s_forcePlatformTransport.load(std::memory_order_relaxed) ||
        s_okHttpIncompatible.load(std::memory_order_relaxed)) {
        return nullptr;
    }
    return OkHttpBridgeIfAvailable();
}

// The OkHttp counterpart of the HttpURLConnection exchange in
// PerformHttpFetchOnceSync, with the same contract: false for a transport
// failure, true once a status arrived. A failed body read only fails the
// transport when the status is 2xx, since otherwise the status alone decides.
// Empty when the app's OkHttp turned out to lack a call the bridge makes; the
// caller then fetches through HttpURLConnection.
template <typename OnFailure>
std::optional<bool> PerformOkHttpFetch(JEnv& env, const OkHttpBridge& bridge,
                                       const http::AttemptRequest& request,
                                       http::AttemptOutcome& outcome,
                                       OnFailure recordStageFailure) {
    JNIEnv* raw = env;
    // The pool keeps at least as many idle connections as the most fetches
    // that can run at once, so a burst's connections all survive to be reused.
    const size_t maxIdle = std::max(ModuleFetchConcurrency(ModuleFetchHostClass::kLoopback),
                                    ModuleFetchConcurrency(ModuleFetchHostClass::kRemote));
    jstring jUrl = raw->NewStringUTF(request.url.c_str());
    if (jUrl == nullptr) {
        raw->ExceptionClear();
        return false;
    }
    jobjectArray jHeaders = NewHeaderArray(env, request.headers);
    if (jHeaders == nullptr) {
        return false;
    }
    jobject result = raw->CallStaticObjectMethod(bridge.fetcher, bridge.fetch, jUrl, jHeaders,
                                                 static_cast<jint>(request.timeout.count()),
                                                 static_cast<jint>(maxIdle),
                                                 request.useCache ? JNI_TRUE : JNI_FALSE);
    {
        std::string excClass, excMsg;
        if (DrainPendingJniException(env, excClass, excMsg)) {
            recordStageFailure("okhttp-execute", excClass, excMsg);
            return false;
        }
    }
    if (result == nullptr) {
        s_okHttpIncompatible.store(true, std::memory_order_relaxed);
        return std::nullopt;
    }

    outcome.status = raw->GetIntField(result, bridge.status);
    auto jct = static_cast<jstring>(raw->GetObjectField(result, bridge.contentType));
    if (jct != nullptr) {
        outcome.contentType = ArgConverter::jstringToString(jct);
    }
    auto jFinalUrl = static_cast<jstring>(raw->GetObjectField(result, bridge.finalUrl));
    if (jFinalUrl != nullptr) {
        outcome.finalUrl = ArgConverter::jstringToString(jFinalUrl);
    }
    outcome.clearSiteData = StringArrayValues(
            raw, static_cast<jobjectArray>(raw->GetObjectField(result, bridge.clearSiteData)));
    auto bytes = static_cast<jbyteArray>(raw->GetObjectField(result, bridge.body));
    if (bytes == nullptr) {
        recordStageFailure("read-body", "", "the response body could not be read");
        return !(outcome.status >= 200 && outcome.status < 300);
    }
    const jsize len = raw->GetArrayLength(bytes);
    outcome.body.resize(static_cast<size_t>(len));
    if (len > 0) {
        raw->GetByteArrayRegion(bytes, 0, len, reinterpret_cast<jbyte*>(&outcome.body[0]));
    }
    return true;
}

// ── One attempt ─────────────────────────────────────────────

// Runs on whichever thread the core runs the attempt on — the JS thread for
// the synchronous fallback, a core fetch thread for the graph walk. True when
// the attempt arrived (AttemptOutcome::arrived).
//
// The network calls below go through the raw JNIEnv rather than JEnv's
// wrappers: a wrapper converts a pending Java exception into a thrown
// NativeScriptException, which would unwind past the per-stage handling that
// tells a status-bearing answer (an empty 404) apart from a transport failure,
// and past the InputStream close. The wrappers stay on the setup calls, whose
// failures have no per-stage verdict and are caught below.
// `request.timeout` must be positive: HttpURLConnection reads 0 as no timeout.
bool PerformHttpFetchOnceSync(const http::AttemptRequest& request, http::AttemptOutcome& outcome) {
    const std::string& url = request.url;
    const int timeoutMs = static_cast<int>(request.timeout.count());
    TNS_DEBUG(Esm, "[http-esm][fetch][enter] url=%s timeoutMs=%d", url.c_str(), timeoutMs);

    auto recordStageFailure = [&url, &outcome](const char* stage, const std::string& excClass,
                                               const std::string& excMsg) {
        TNS_DEBUG(Esm, "[http-esm][fetch][exception] stage=%s url=%s class=%s msg=%s", stage,
                       url.c_str(), excClass.c_str(), excMsg.c_str());
        outcome.errorDescription = std::string("stage=") + stage + " class=" + excClass +
                                   " msg=" + excMsg;
    };

    JEnv env;
    JNIEnv* raw = env;

    // Request setup alone burns a couple of dozen local refs (a jstring per
    // header, one per drained exception), and the sync path runs inside a
    // caller's frame — V8's resolve walk — that must not be left holding
    // them. Declared OUTSIDE the try: a caught NativeScriptException may hold
    // the Java throwable as a local ref in this frame, which the handlers
    // below read — the pop must come after them, not during the unwind.
    const bool framePushed = raw->PushLocalFrame(64) == JNI_OK;
    if (!framePushed) {
        raw->ExceptionClear();
    }
    struct LocalFrame {
        JNIEnv* jni;
        bool pushed;
        ~LocalFrame() {
            if (pushed) jni->PopLocalFrame(nullptr);
        }
    } localFrame{raw, framePushed};

    try {
        StrictModeScope strictMode(env);

        if (const OkHttpBridge* okhttp = ActiveOkHttpBridge()) {
            if (std::optional<bool> fetched =
                        PerformOkHttpFetch(env, *okhttp, request, outcome, recordStageFailure)) {
                return *fetched;
            }
        }

        jclass clsURL = env.FindClass("java/net/URL");
        if (!clsURL) return false;
        jmethodID urlCtor = env.GetMethodID(clsURL, "<init>", "(Ljava/lang/String;)V");
        jmethodID openConnection =
                env.GetMethodID(clsURL, "openConnection", "()Ljava/net/URLConnection;");
        jstring jUrlStr = env.NewStringUTF(url.c_str());
        jobject urlObj = raw->NewObject(clsURL, urlCtor, jUrlStr);

        {
            std::string excClass, excMsg;
            if (DrainPendingJniException(env, excClass, excMsg)) {
                recordStageFailure("url-ctor", excClass, excMsg);
                return false;
            }
        }

        jobject conn = raw->CallObjectMethod(urlObj, openConnection);
        {
            std::string excClass, excMsg;
            if (DrainPendingJniException(env, excClass, excMsg)) {
                recordStageFailure("open-connection", excClass, excMsg);
                return false;
            }
        }
        if (!conn) return false;

        jclass clsConn = env.GetObjectClass(conn);
        jmethodID setConnectTimeout = env.GetMethodID(clsConn, "setConnectTimeout", "(I)V");
        jmethodID setReadTimeout = env.GetMethodID(clsConn, "setReadTimeout", "(I)V");
        jmethodID setDoInput = env.GetMethodID(clsConn, "setDoInput", "(Z)V");
        jmethodID setUseCaches = env.GetMethodID(clsConn, "setUseCaches", "(Z)V");
        jmethodID addReqProp =
                env.GetMethodID(clsConn, "addRequestProperty", "(Ljava/lang/String;Ljava/lang/String;)V");
        env.CallVoidMethod(conn, setConnectTimeout, timeoutMs);
        env.CallVoidMethod(conn, setReadTimeout, timeoutMs);
        if (setDoInput) {
            env.CallVoidMethod(conn, setDoInput, JNI_TRUE);
        }
        // Never reads or writes a ResponseCache the app installed: module
        // freshness is the origin's to decide on this transport.
        if (setUseCaches) {
            env.CallVoidMethod(conn, setUseCaches, JNI_FALSE);
        }
        for (const http::RequestHeader& header : request.headers) {
            jstring jName = env.NewStringUTF(header.name.c_str());
            jstring jValue = env.NewStringUTF(header.value.c_str());
            env.CallVoidMethod(conn, addReqProp, jName, jValue);
            env.DeleteLocalRef(jName);
            env.DeleteLocalRef(jValue);
        }

        jclass clsHttp = env.FindClass("java/net/HttpURLConnection");
        bool isHttp = clsHttp && env.IsInstanceOf(conn, clsHttp);
        jmethodID getResponseCode =
                isHttp ? env.GetMethodID(clsHttp, "getResponseCode", "()I") : nullptr;
        jmethodID getErrorStream =
                isHttp ? env.GetMethodID(clsHttp, "getErrorStream", "()Ljava/io/InputStream;")
                       : nullptr;
        int& status = outcome.status;
        // Once a status line has been read the server has answered, and every
        // body-side failure below stops being a transport error: an empty 404
        // is an answer, and reporting it as "network error" would both hide
        // the status and earn a pointless retry.
        bool haveStatus = false;
        if (isHttp && getResponseCode) {
            status = raw->CallIntMethod(conn, getResponseCode);
            std::string excClass, excMsg;
            if (DrainPendingJniException(env, excClass, excMsg)) {
                // The return value of a JNI call that threw is undefined.
                status = 0;
                recordStageFailure("get-response-code", excClass, excMsg);
                return false;
            }
            haveStatus = status > 0;
        }

        jmethodID getInputStream =
                env.GetMethodID(clsConn, "getInputStream", "()Ljava/io/InputStream;");
        jobject inStream = nullptr;
        if (isHttp && status >= 400 && getErrorStream) {
            inStream = raw->CallObjectMethod(conn, getErrorStream);
            raw->ExceptionClear();
        }
        if (!inStream) {
            // On an error status with no error body, getInputStream throws
            // FileNotFoundException rather than returning null.
            inStream = raw->CallObjectMethod(conn, getInputStream);
            std::string excClass, excMsg;
            if (DrainPendingJniException(env, excClass, excMsg)) {
                if (!haveStatus) {
                    recordStageFailure("get-input-stream", excClass, excMsg);
                    return false;
                }
                inStream = nullptr;
            }
        }
        if (!inStream && !haveStatus) return false;

        bool readFailed = false;
        if (inStream) {
            jclass clsIS = env.GetObjectClass(inStream);
            jmethodID readMethod = env.GetMethodID(clsIS, "read", "([B)I");
            jmethodID closeIS = env.GetMethodID(clsIS, "close", "()V");

            // The stream holds a socket fd, so nothing between here and the
            // end of this scope — a failed read, or a Java exception escaping
            // one of the checked wrappers — may leave it open.
            struct StreamCloser {
                JNIEnv* jni;
                jobject stream;
                jmethodID closeMethod;
                ~StreamCloser() {
                    if (closeMethod == nullptr) return;
                    jni->CallVoidMethod(stream, closeMethod);
                    jni->ExceptionClear();
                }
            } streamCloser{raw, inStream, closeIS};

            jclass clsBAOS = env.FindClass("java/io/ByteArrayOutputStream");
            jmethodID baosCtor = env.GetMethodID(clsBAOS, "<init>", "()V");
            jmethodID baosWrite = env.GetMethodID(clsBAOS, "write", "([BII)V");
            jmethodID baosToByteArray = env.GetMethodID(clsBAOS, "toByteArray", "()[B");
            jmethodID baosClose = env.GetMethodID(clsBAOS, "close", "()V");
            jobject baos = env.NewObject(clsBAOS, baosCtor);

            jbyteArray buffer = env.NewByteArray(8192);
            std::string excClass, excMsg;
            while (true) {
                jint n = raw->CallIntMethod(inStream, readMethod, buffer);
                if (DrainPendingJniException(env, excClass, excMsg)) {
                    recordStageFailure("read-body", excClass, excMsg);
                    readFailed = true;
                    break;
                }
                if (n < 0) break;
                if (n == 0) continue;
                raw->CallVoidMethod(baos, baosWrite, buffer, 0, n);
                if (DrainPendingJniException(env, excClass, excMsg)) {
                    recordStageFailure("read-body", excClass, excMsg);
                    readFailed = true;
                    break;
                }
            }

            if (!readFailed) {
                jbyteArray bytes =
                        static_cast<jbyteArray>(env.CallObjectMethod(baos, baosToByteArray));
                env.CallVoidMethod(baos, baosClose);
                if (bytes) {
                    jsize len = env.GetArrayLength(bytes);
                    outcome.body.resize(static_cast<size_t>(len));
                    if (len > 0) {
                        env.GetByteArrayRegion(bytes, 0, len,
                                               reinterpret_cast<jbyte*>(&outcome.body[0]));
                    }
                } else {
                    readFailed = true;
                }
            }
        }
        // The final URL and Clear-Site-Data, whether or not the body arrived
        // whole, as on the OkHttp transport. A failure here costs only those,
        // never the module.
        if (isHttp) {
            // getURL() is the URL the redirects ended at.
            jmethodID getURL = raw->GetMethodID(clsConn, "getURL", "()Ljava/net/URL;");
            jobject finalUrl = getURL ? raw->CallObjectMethod(conn, getURL) : nullptr;
            raw->ExceptionClear();
            jmethodID urlToString =
                    finalUrl ? raw->GetMethodID(clsURL, "toString", "()Ljava/lang/String;") : nullptr;
            auto jFinalUrl = urlToString
                                     ? static_cast<jstring>(raw->CallObjectMethod(finalUrl, urlToString))
                                     : nullptr;
            raw->ExceptionClear();
            if (jFinalUrl != nullptr) {
                outcome.finalUrl = ArgConverter::jstringToString(jFinalUrl);
            }

            jclass clsCache = env.FindClass("com/tns/ModuleHttpCache");
            jmethodID clearSiteDataValues =
                    clsCache ? raw->GetStaticMethodID(clsCache, "clearSiteDataValues",
                                                      "(Ljava/net/HttpURLConnection;)[Ljava/lang/String;")
                             : nullptr;
            auto values = clearSiteDataValues
                                  ? static_cast<jobjectArray>(
                                            raw->CallStaticObjectMethod(clsCache, clearSiteDataValues, conn))
                                  : nullptr;
            if (raw->ExceptionCheck()) {
                raw->ExceptionClear();
                values = nullptr;
            }
            outcome.clearSiteData = StringArrayValues(raw, values);
            raw->ExceptionClear();
        }

        // A truncated read only matters when the body is what the caller
        // needs: on a non-2xx the status alone decides the outcome, so keep
        // the answer rather than turning it into a retryable network error.
        if (readFailed && (!haveStatus || (status >= 200 && status < 300))) {
            return false;
        }

        jmethodID getContentType =
                env.GetMethodID(clsConn, "getContentType", "()Ljava/lang/String;");
        jstring jct = static_cast<jstring>(env.CallObjectMethod(conn, getContentType));
        if (jct) {
            outcome.contentType = ArgConverter::jstringToString(jct);
        }

        if (status == 0) status = 200;
        // Pure transport: true means a response arrived. Whether that response
        // is a usable module — status, MIME, emptiness — is the core's call.
        return true;
    } catch (NativeScriptException& nse) {
        std::string what = nse.what() ? nse.what() : "";
        if (what.empty()) {
            what = nse.GetErrorMessage();
        }
        TNS_DEBUG(Esm, "[http-esm][fetch][exception] stage=native-script-exception url=%s msg=%s",
                       url.c_str(), what.c_str());
        outcome.errorDescription = "stage=native-script-exception msg=" + what;
        return false;
    } catch (std::exception& ex) {
        std::string what = ex.what() ? ex.what() : "<unknown>";
        TNS_DEBUG(Esm, "[http-esm][fetch][exception] stage=std-exception url=%s msg=%s",
                       url.c_str(), what.c_str());
        outcome.errorDescription = "stage=std-exception msg=" + what;
        return false;
    } catch (...) {
        TNS_DEBUG(Esm, "[http-esm][fetch][exception] stage=unknown-cpp-exception url=%s",
                       url.c_str());
        outcome.errorDescription = "stage=unknown-cpp-exception";
        return false;
    }
}

// ModuleHttpCache.<method>, with `origin` as its argument when not null. A
// Java failure comes back as the reader-facing message the runtime gives a
// Java exception.
http::CacheOpResult CallModuleHttpCache(const char* method, const std::string* origin) {
    try {
        JEnv env;
        jclass cls = env.FindClass("com/tns/ModuleHttpCache");
        if (cls == nullptr) {
            // Takes the ClassNotFoundException FindClass left pending.
            throw NativeScriptException(env);
        }
        if (origin == nullptr) {
            jmethodID mid = env.GetStaticMethodID(cls, method, "()V");
            env.CallStaticVoidMethod(cls, mid);
        } else {
            // Clear-Site-Data, applied on the thread that fetched: for the
            // synchronous fallback that is the JS thread, and the cache's disk
            // work is no more the app's StrictMode business than the fetch was.
            StrictModeScope strictMode(env);
            jmethodID mid = env.GetStaticMethodID(cls, method, "(Ljava/lang/String;)V");
            jstring jOrigin = env.NewStringUTF(origin->c_str());
            // Deleted on both paths: a JNI exception leaves the ref valid.
            struct DeleteRef {
                JNIEnv* jni;
                jobject ref;
                ~DeleteRef() {
                    if (ref != nullptr) jni->DeleteLocalRef(ref);
                }
            } deleteOrigin{env, jOrigin};
            env.CallStaticVoidMethod(cls, mid, jOrigin);
        }
        return {};
    } catch (NativeScriptException& e) {
        return {false, e.GetErrorMessage()};
    } catch (const std::exception& e) {
        return {false, e.what()};
    }
}

class AndroidModuleTransport final : public http::ModuleTransport {
public:
    // "okhttp" when the app ships OkHttp (com.tns.OkHttpModuleFetcher: a
    // dedicated client with an on-disk HTTP cache under
    // <cacheDir>/ns-module-http-cache) and it has not been forced off or
    // found incompatible, otherwise "platform" (HttpURLConnection, uncached).
    const char* Name() const override {
        return ActiveOkHttpBridge() != nullptr ? "okhttp" : "platform";
    }

    // Neither HTTP stack makes a blocking request wait for a connection
    // another request holds, so FetchPath needs no separate connections.
    // `waitBound` is not honoured: neither stack can abandon an attempt in
    // flight.
    http::AttemptOutcome FetchBlocking(const http::AttemptRequest& request) override {
        http::AttemptOutcome outcome;
        outcome.arrived = PerformHttpFetchOnceSync(request, outcome);
        return outcome;
    }

    http::CacheOpResult ClearAll() override {
        return CallModuleHttpCache("clear", nullptr);
    }

    http::CacheOpResult ClearOrigin(const std::string& origin) override {
        return CallModuleHttpCache("clearOrigin", &origin);
    }

    // The JVM attach is paid once per fetch thread rather than once per
    // module.
    void OnFetchThreadStart() override {
        JavaVM* jvm = Runtime::GetJVM();
        if (jvm == nullptr) {
            return;
        }
        JNIEnv* raw = nullptr;
        if (jvm->GetEnv(reinterpret_cast<void**>(&raw), JNI_VERSION_1_6) != JNI_OK &&
            jvm->AttachCurrentThread(&raw, nullptr) == JNI_OK) {
            s_attachedForFetches = true;
        }
    }

    void OnFetchThreadExit() override {
        if (!s_attachedForFetches) {
            return;
        }
        s_attachedForFetches = false;
        if (JavaVM* jvm = Runtime::GetJVM()) {
            jvm->DetachCurrentThread();
        }
    }

private:
    static thread_local bool s_attachedForFetches;
};

thread_local bool AndroidModuleTransport::s_attachedForFetches = false;

// ── Platform config ─────────────────────────────────────────

// Runs `read`, then clears whatever Java exception it left pending. A failure
// keeps the defaults `read` had not overwritten yet.
template <typename Read>
void ReadJavaConfig(Read read) {
    JEnv env;
    try {
        read(env);
    } catch (...) {
    }
    static_cast<JNIEnv*>(env)->ExceptionClear();
}

}  // namespace

void SetForcePlatformModuleTransport(bool force) {
    s_forcePlatformTransport.store(force, std::memory_order_relaxed);
}

}  // namespace tns

namespace nativescript::common::platform {

// Called once, from whichever thread reaches the loader first: the JS thread,
// a worker, a core fetch thread or the inspector's socket thread. JEnv
// attaches a thread that is not attached yet.
http::HttpLoaderConfig ReadHttpLoaderConfig() {
    using tns::JEnv;
    http::HttpLoaderConfig config;
    config.isDebug = tns::IsDebuggable();

    // Debuggable apps load remote modules regardless of the security config.
    if (!config.isDebug) {
        tns::ReadJavaConfig([&config](JEnv& env) {
            jclass runtimeClass = env.FindClass("com/tns/Runtime");
            if (runtimeClass == nullptr) {
                return;
            }
            jmethodID allowRemoteMid =
                    env.GetStaticMethodID(runtimeClass, "isRemoteModulesAllowed", "()Z");
            const bool allowRemoteModules =
                    env.CallStaticBooleanMethod(runtimeClass, allowRemoteMid) == JNI_TRUE;

            // Null when the list is not in force; a null element stands for an
            // item that is not a string.
            std::optional<std::vector<std::optional<std::string>>> items;
            jmethodID getAllowlistMid = env.GetStaticMethodID(
                    runtimeClass, "getRemoteModuleAllowlist", "()[Ljava/lang/String;");
            jobjectArray allowlistArray = static_cast<jobjectArray>(
                    env.CallStaticObjectMethod(runtimeClass, getAllowlistMid));
            if (allowlistArray != nullptr) {
                items.emplace();
                jsize len = env.GetArrayLength(allowlistArray);
                for (jsize i = 0; i < len; i++) {
                    jstring jstr =
                            static_cast<jstring>(env.GetObjectArrayElement(allowlistArray, i));
                    items->push_back(tns::ToExactUtf8(env, jstr));
                    if (jstr != nullptr) {
                        env.DeleteLocalRef(jstr);
                    }
                }
                env.DeleteLocalRef(allowlistArray);
            }

            // Remote modules are enabled only after the allowlist was read in
            // full: a failure part way keeps them disabled rather than enabling
            // them with a list cut short.
            config.remoteModuleAllowlist = std::move(items);
            config.allowRemoteModules = allowRemoteModules;
        });
    }

    tns::ReadJavaConfig([&config](JEnv& env) {
        jclass cls = env.FindClass("com/tns/ModuleHttpCache");
        if (cls == nullptr) {
            return;
        }
        jmethodID mid = env.GetStaticMethodID(cls, "isEnabledAtStartup", "()Z");
        config.moduleHttpCacheAtStartup = env.CallStaticBooleanMethod(cls, mid) == JNI_TRUE;
    });

    tns::ReadJavaConfig([&config](JEnv& env) {
        jclass runtimeClass = env.FindClass("com/tns/Runtime");
        if (runtimeClass == nullptr) {
            return;
        }
        jmethodID getter = env.GetStaticMethodID(runtimeClass, "getModuleFetchConcurrency", "()[I");
        jintArray values = static_cast<jintArray>(env.CallStaticObjectMethod(runtimeClass, getter));
        if (values == nullptr) {
            return;
        }
        if (env.GetArrayLength(values) == 2) {
            jint pair[2] = {0, 0};
            env.GetIntArrayRegion(values, 0, 2, pair);
            config.fetchConcurrency[0] = pair[0] > 0 ? static_cast<size_t>(pair[0]) : 0;
            config.fetchConcurrency[1] = pair[1] > 0 ? static_cast<size_t>(pair[1]) : 0;
        }
        env.DeleteLocalRef(values);
    });

    return config;
}

http::ModuleTransport& HttpTransport() {
    static auto* transport = new tns::AndroidModuleTransport();
    return *transport;
}

}  // namespace nativescript::common::platform

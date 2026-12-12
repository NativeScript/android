//
//Object layout description
//
//Object layout w/ Extends
//	ProxyObject->Function->ImplementationObject->ExtendedFunction->InstanceProxy
//	Registered(InstanceProxy)
//
//Object layout w/o Extends
//	ProxyObject->Function->InstanceProxy
//
//Object layout w/ Interfaces
//	ProxyObject->Function->ImplementationObject->InstanceProxy
//
//Object layout for objects from method result, fields, array indexers
//	ProxyObject->Function->InstanceProxy
//
//Object layout w/ TypeScript
//	....->InstanceProxy->EmptyInstance

#include "v8.h"
#include <atomic>
#include "MetadataEntry.h"
#include "MetadataTreeNode.h"
#include "MetadataReader.h"
#include "FieldCallbackData.h"
#include "ArgsWrapper.h"
#include "ObjectManager.h"
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace tns {
class MetadataNode {
    public:
        /*
         * Canary mode: the Java instance field whose accessor the class
         * prototype `owner` carries for `property`, or null when owner carries
         * no runtime-installed field accessor for property. Field accessors are
         * non-configurable, so one found on owner is still the runtime's.
         */
        static FieldCallbackData* InstanceFieldOf(v8::Local<v8::Context> context,
                                                  v8::Local<v8::Private> fieldTableKey,
                                                  v8::Local<v8::Object> owner,
                                                  v8::Local<v8::Name> property);
        // Canary mode: runs field's setter as a write through receiver would,
        // a failure thrown to JS.
        static void SetInstanceFieldFromJs(v8::Isolate* isolate, v8::Local<v8::Object> receiver,
                                           v8::Local<v8::Value> value, FieldCallbackData* field);

        static void Init(v8::Isolate* isolate);

        static void BuildMetadata(const std::string& filesPath);

        static void EnableProfiler(bool enableProfiler);

        const std::string& GetName();

        bool IsNodeTypeInterface();

        v8::Local<v8::Object> CreateWrapper(v8::Isolate* isolate);

        v8::Local<v8::Object> CreateJSWrapper(v8::Isolate* isolate, ObjectManager* objectManager);

        v8::Local<v8::Object> CreateArrayWrapper(v8::Isolate* isolate);

        static MetadataNode* GetNodeFromHandle(v8::Isolate* isolate, const v8::Local<v8::Object>& value);

        // instanceTemplate and dispatchOverrides receive the template the wrapper was
        // made from and its class's DispatchOverrides (null in release builds), which
        // live as long as this runtime's metadata cache.
        static v8::Local<v8::Object> CreateExtendedJSWrapper(v8::Isolate* isolate, ObjectManager* objectManager, const std::string& proxyClassName,
                                                             const v8::Persistent<v8::ObjectTemplate>** instanceTemplate,
                                                             DispatchOverrides** dispatchOverrides);

        static v8::Local<v8::Object> GetImplementationObject(v8::Isolate* isolate, const v8::Local<v8::Object>& object);

        static void CreateTopLevelNamespaces(v8::Isolate* isolate, const v8::Local<v8::Object>& global);

        static MetadataNode* GetOrCreate(const std::string& className);

        // GetOrCreate(proxyClassName) answers with the interface's node: a proxy class has a
        // generated name the metadata cannot describe.
        static void RegisterInterfaceProxyClass(const std::string& proxyClassName, const std::string& interfaceName);

        static std::string GetTypeMetadataName(v8::Isolate* isolate, v8::Local<v8::Value>& value);

        /*
         * Non-throwing metadata lookups for the console formatter. They read
         * private symbols only, so they never re-enter JS or trip an
         * interceptor, and they tolerate values carrying no metadata at all
         * (unlike GetNodeFromHandle/GetTypeMetadataName, which assume it is
         * there). Names come back in the metadata's slashed JNI form.
         */
        static bool TryGetInstanceTypeName(v8::Isolate* isolate, const v8::Local<v8::Object>& value, std::string& out);

        static bool TryGetPackageName(v8::Isolate* isolate, const v8::Local<v8::Object>& value, std::string& out);


        static MetadataReader* getMetadataReader() {
            return &s_metadataReader;
        }

        /*
         * The package node a dotted JVM package name (`android.view`) names in
         * the static metadata, or null. Like the package objects, it sees only
         * the static tree, never the reflection fallback.
         */
        static MetadataNode* FindStaticPackage(const std::string& dottedName);

        enum class PackageMemberLookup { kFound, kAbsent, kMissingAtRuntime };

        /*
         * The value `path` names in `package`: path[0] is a class or interface
         * the package declares (never a subpackage), each later segment a type
         * nested in the previous one. `out` is the value the property chain
         * from the package object reads, extras included, so it is the same
         * object whichever path reaches it first. kMissingAtRuntime for a type
         * the metadata lists but the device lacks, where the package object's
         * property throws instead.
         */
        static PackageMemberLookup ResolvePackageMember(v8::Isolate* isolate, MetadataNode* package,
                                                        const std::vector<std::string>& path,
                                                        v8::Local<v8::Value>& out);

        /*
         * The mask of an instance of this interface's DEFAULT_OVERRIDING_SUFFIX class: bit i
         * is set when the implementation object has an own property named the i-th of the
         * interface's default method names (com.tns.Runtime.getDefaultMethodNames) that a call
         * would invoke, i.e. a data property holding a function, or an accessor, which is not
         * run here. 0, after one atomic load, for an interface without default methods.
         */
        uint64_t GetDefaultOverrides(v8::Isolate* isolate, const v8::Local<v8::Object>& implementationObject);

        // com.tns.bindings.Dump.DEFAULT_OVERRIDING_SUFFIX
        static const char* const DEFAULT_OVERRIDING_SUFFIX;

        /*
         * Names the classes of JS subclasses of Java classes after their content, in
         * every runtime of the process. Called once, before any runtime runs JS, with
         * the content-keyed class names (dot-separated) the static binding generator
         * saw more than one named extend() produce.
         */
        static void InitContentKeyedBindings(const std::vector<std::string>& collisions);

        /*
         * `h` and 16 hex digits of FNV-1a 64 over the canonical payload. Must agree
         * with the static binding generator's ContentKey.
         */
        static std::string CreateContentKey(const std::string& baseClassName, std::vector<std::string> interfaceNames, std::vector<std::string> memberNames);

        /*
         * Native ES classes (MetadataNodeESClasses.cpp, NativeScript/rfcs#56): plain
         * `class X extends <Java class>` declarations, registered with Java on first use.
         */

        // ns:interop's natives: `initializer`, `markNativeClass` and `registerNativeClass`.
        static bool AddESClassBindings(v8::Local<v8::Context> context, v8::Local<v8::Object> binding);

        /*
         * Java created the instance javaObjectID of the class jniName: when that is an ES
         * class, runs its JS constructor with [initializer.native] and links the instance
         * super() returns to the Java object. False, with nothing done, for other classes.
         * constructorSignature (null when unknown) and constructorArgs describe the
         * superclass constructor that ran.
         */
        static bool TryConstructESInstanceFromJava(v8::Isolate* isolate, JNIEnv* env, const std::string& jniName,
                                                   jint javaObjectID, jclass clazz, jstring constructorSignature,
                                                   const JavaCallArgs& constructorArgs);

        // Whether TryConstructESInstanceFromJava would construct an instance of jniName,
        // without registering anything.
        static bool IsESClassForJava(v8::Isolate* isolate, const std::string& jniName);

        // The file part of a class name derived from where a class is defined.
        static std::string ExtendLocationFile(const std::string& scriptName);
    private:
        // Index i is bit i of an instance's mask.
        struct DefaultMethodNames {
            std::vector<std::string> names;
        };

        const DefaultMethodNames* LoadDefaultMethodNames();

        struct MethodCallbackData;

        struct ExtendedClassCallbackData;

        struct ExtendedClassCacheData;

        struct TypeMetadata;

        struct MetadataNodeCache;
        class PrototypeTemplateFiller;

        MetadataNode(MetadataTreeNode* treeNode);

        static bool IsJavascriptKeyword(const std::string &word);
        v8::Local<v8::Object> CreatePackageObject(v8::Isolate* isolate);

        // The ES class registered for the Java class jniName, or empty.
        static v8::Local<v8::Function> RegisteredESClass(v8::Isolate* isolate, const std::string& jniName);
        // Makes the ES class registered for jniName the member its package object holds.
        static void PublishESClassAsPackageMember(v8::Isolate* isolate, const std::string& jniName,
                                                  v8::Local<v8::Function> ctor);

        v8::Local<v8::Function> GetConstructorFunction(v8::Isolate* isolate);
        v8::Local<v8::FunctionTemplate> GetConstructorFunctionTemplate(v8::Isolate* isolate, MetadataTreeNode* treeNode);
        v8::Local<v8::FunctionTemplate> GetConstructorFunctionTemplate(v8::Isolate* isolate, MetadataTreeNode* treeNode, std::vector<MethodCallbackData*>& instanceMethodsCallbackData);
        v8::Persistent<v8::Function>* GetPersistentConstructorFunction(v8::Isolate* isolate);
        static v8::Local<v8::ObjectTemplate> GetOrCreateArrayObjectTemplate(v8::Isolate* isolate);

        void SetInstanceMembers(
                v8::Isolate* isolate, v8::Local<v8::FunctionTemplate>& ctorFuncTemplate,
                PrototypeTemplateFiller& protoFiller,
                std::vector<MethodCallbackData*>& instanceMethodsCallbackData,
                const std::vector<MethodCallbackData*>& baseInstanceMethodsCallbackData,
                MetadataTreeNode* treeNode, uint8_t* &curPtr);
        void SetInstanceMethodsFromStaticMetadata(
                v8::Isolate* isolate, v8::Local<v8::FunctionTemplate>& ctorFuncTemplate,
                PrototypeTemplateFiller& protoFiller,
                std::vector<MethodCallbackData*>& instanceMethodsCallbackData,
                const std::vector<MethodCallbackData*>& baseInstanceMethodsCallbackData,
                MetadataTreeNode* treeNode, uint8_t* &curPtr);
        static MethodCallbackData* tryGetExtensionMethodCallbackData(
                const robin_hood::unordered_map<std::string, MethodCallbackData *> &collectedMethodCallbackDatas,
                const std::string &lookupName);
        void SetInstanceFieldsFromStaticMetadata(
                v8::Isolate* isolate, PrototypeTemplateFiller& protoFiller,
                MetadataTreeNode* treeNode);
        void SetInstanceMembersFromRuntimeMetadata(
                v8::Isolate* isolate, PrototypeTemplateFiller& protoFiller,
                std::vector<MethodCallbackData*>& instanceMethodsCallbackData,
                const std::vector<MethodCallbackData*>& baseInstanceMethodsCallbackData,
                MetadataTreeNode* treeNode);
        void SetInterfaceMethodsFromRuntimeMetadata(
                v8::Isolate* isolate, PrototypeTemplateFiller& protoFiller,
                const v8::Local<v8::FunctionTemplate>& baseFuncTemplate,
                MetadataTreeNode* treeNode);

        void SetStaticMembers(v8::Isolate* isolate, v8::Local<v8::Function>& ctorFunction, MetadataTreeNode* treeNode, uint8_t* &curPtr);
        static void InnerTypeAccessorGetterCallback(v8::Local<v8::Name> property, const v8::PropertyCallbackInfo<v8::Value>& info);
        static void SetInnerTypes(v8::Isolate* isolate, v8::Local<v8::Function>& ctorFunction, MetadataTreeNode* treeNode);

        static void BuildMetadata(uint32_t nodesLength, uint8_t* nodeData, uint32_t nameLength, uint8_t* nameData, uint32_t valueLength, uint8_t* valueData);

        static MetadataNodeCache* GetMetadataNodeCache(v8::Isolate* isolate);

        static MetadataNode* GetOrCreateInternal(MetadataTreeNode* treeNode);

        static MetadataTreeNode* GetOrCreateTreeNodeByName(const std::string& className);

        static MetadataEntry GetChildMetadataForPackage(MetadataNode *node, const std::string &propName);

        static MetadataNode* GetInstanceMetadata(v8::Isolate* isolate, const v8::Local<v8::Object>& value);

        struct InstanceData;
        // This runtime's per-instance data for this node, created on first use.
        InstanceData& GetInstanceData(v8::Isolate* isolate);

        // The instance template of a class's or interface's constructor, alive as
        // long as this runtime's metadata cache; throws for a class missing at
        // runtime. data is GetInstanceData(isolate).
        v8::Persistent<v8::ObjectTemplate>* GetInstanceTemplate(v8::Isolate* isolate, InstanceData& data);

        static void SetInstanceMetadata(v8::Isolate* isolate, v8::Local<v8::Object> value, MetadataNode* node);

        static TypeMetadata* GetTypeMetadata(v8::Isolate* isolate, const v8::Local<v8::Function>& value);

        static void SetTypeMetadata(v8::Isolate* isolate, v8::Local<v8::Function> value, TypeMetadata* data);

        static std::string CreateFullClassName(const std::string& className, const std::string& extendNameAndLocation);
        static void MethodCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static void InterfaceConstructorCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static void ClassConstructorCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static void ExtendMethodCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static bool ValidateExtendArguments(const v8::FunctionCallbackInfo<v8::Value>& info, bool extendLocationFound, std::string& extendLocation, v8::Local<v8::String>& extendName, v8::Local<v8::Object>& implementationObject, bool isTypeScriptExtend);
        static void ExtendedClassConstructorCallback(const v8::FunctionCallbackInfo<v8::Value>& info);

        static void NullObjectAccessorGetterCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static void NullValueOfCallback(const v8::FunctionCallbackInfo<v8::Value>& args);

        static void FieldAccessorGetterCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static void FieldAccessorSetterCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        // Throws NativeScriptException.
        static void SetInstanceField(v8::Isolate* isolate, const v8::Local<v8::Object>& thiz,
                                     const v8::Local<v8::Value>& value, FieldCallbackData* fieldData);

        static void StaticFieldGetterCallback(v8::Local<v8::Name> property, const v8::PropertyCallbackInfo<v8::Value>& info);

        static void StaticFieldSetterCallback(v8::Local<v8::Name> property, v8::Local<v8::Value> value, const v8::PropertyCallbackInfo<v8::Boolean>& info);
        static void PropertyAccessorGetterCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static void PropertyAccessorSetterCallback(const v8::FunctionCallbackInfo<v8::Value>& info);

        static void ClassAccessorGetterCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static void SetClassAccessor(v8::Local<v8::Function>& ctorFunction);
        static void SuperAccessorGetterCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static void ArrayLengthGetterCallack(v8::Local<v8::Name> property, const v8::PropertyCallbackInfo<v8::Value>& info);

        static void PackageGetterCallback(v8::Local<v8::Name> property, const v8::PropertyCallbackInfo<v8::Value>& info);

        static v8::Intercepted ArrayIndexedPropertyGetterCallback(uint32_t index, const v8::PropertyCallbackInfo<v8::Value>& info);
        static v8::Intercepted ArrayIndexedPropertySetterCallback(uint32_t index, v8::Local<v8::Value> value, const v8::PropertyCallbackInfo<v8::Boolean>& info);

        static bool IsValidExtendName(const v8::Local<v8::String>& name);
        static bool GetExtendLocation(v8::Isolate* isolate, std::string& extendLocation, bool isTypeScriptExtend);
        static ExtendedClassCacheData GetCachedExtendedClassData(v8::Isolate* isolate, const std::string& proxyClassName);
        // Java created an instance of className, which cacheData serves: warns once per
        // class name when more than one JS class uses it.
        static void WarnIfSharedExtendedClass(v8::Isolate* isolate, const std::string& className,
                                              const ExtendedClassCacheData& cacheData);

        // What a package's class or interface member carries however it is
        // reached. Idempotent.
        static void InitPackageMember(v8::Isolate* isolate, MetadataNode* package, MetadataEntry& child, v8::Local<v8::Value> member);
        static void RegisterSymbolHasInstanceCallback(v8::Isolate* isolate, MetadataEntry& entry, v8::Local<v8::Value> interface);
        static void SymbolHasInstanceCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static std::string GetJniClassName(MetadataEntry& entry);

        static v8::Local<v8::Function> Wrap(v8::Isolate* isolate, const v8::Local<v8::Function>& function, const std::string& name, const std::string& origin, bool isCtorFunc);

        static bool CheckClassHierarchy(JEnv& env, jclass currentClass, MetadataTreeNode* curentTreeNode, MetadataTreeNode* baseTreeNode);

        struct ESClassData;
        struct ESClassState;
        struct PendingNativeInit;

        static ESClassState* GetESClassState(v8::Isolate* isolate);
        // The registration of ctor, made now if it has none; null when ctor does not
        // extend a Java class or interface. Throws NativeScriptException.
        static ESClassData* GetOrRegisterESClass(v8::Isolate* isolate, v8::Local<v8::Function> ctor);
        static ESClassData* RegisterESClass(v8::Isolate* isolate, v8::Local<v8::Function> ctor);
        /*
         * Constructs the instance of an ES subclass whose super() reached a Java class's
         * (or interface's, or extend()ed class's) constructor callback. False when
         * info.NewTarget() is that constructor itself, or no ES class of a Java type.
         */
        static bool TryConstructESInstance(const v8::FunctionCallbackInfo<v8::Value>& info);
        // `new JavaClass({ [initializer.args]: [...] })`: constructs it from the listed arguments.
        static bool TryConstructFromOptions(const v8::FunctionCallbackInfo<v8::Value>& info);
        static void ESRegisterInstanceCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static void MarkNativeClassCallback(const v8::FunctionCallbackInfo<v8::Value>& info);
        static void RegisterNativeClassCallback(const v8::FunctionCallbackInfo<v8::Value>& info);

        MetadataTreeNode* m_treeNode;
        std::string m_name;
        std::string m_implType;
        bool m_isArray;
        // Read on every Java method call; GetNodeType takes the reader's state lock.
        bool m_isInterface;
        // Published once, never freed: nodes are shared by every isolate in the process.
        std::atomic<const DefaultMethodNames*> m_defaultMethodNames{nullptr};

        struct ContentKeyedBindings {
            std::unordered_set<std::string> collisions;
        };

        static std::string TNS_PREFIX;
        static MetadataReader s_metadataReader;
        // Written once, before the first extend() of any runtime; never freed.
        static std::atomic<const ContentKeyedBindings*> s_contentKeyedBindings;
        static robin_hood::unordered_map<std::string, MetadataNode*> s_name2NodeCache;
        static robin_hood::unordered_map<std::string, MetadataTreeNode*> s_name2TreeNodeCache;
        static robin_hood::unordered_map<MetadataTreeNode*, MetadataNode*> s_treeNode2NodeCache;
        // Guards the three caches above; see GetOrCreate for the ordering rule.
        static std::mutex s_nodeCacheMutex;
        static std::atomic<bool> s_profilerEnabled;

        struct MethodCallbackData {
            MethodCallbackData()
                :
                node(nullptr), parent(nullptr), isSuper(false) {
            }

            MethodCallbackData(MetadataNode* _node)
                :
                node(_node), parent(nullptr), isSuper(false) {
            }

            std::vector<MetadataEntry> candidates;
            MetadataNode* node;
            MethodCallbackData* parent;
            bool isSuper;
        };

        struct PropertyCallbackData {
            PropertyCallbackData(v8::Isolate* isolate, const std::string& _propertyName, const std::string& getterMethodName, const std::string& setterMethodName)
                :
                    propertyName(_propertyName) {
                if (!getterMethodName.empty()) {
                    getterName.Reset(isolate, v8::String::NewFromUtf8(isolate, getterMethodName.c_str(), v8::NewStringType::kInternalized).ToLocalChecked());
                }
                if (!setterMethodName.empty()) {
                    setterName.Reset(isolate, v8::String::NewFromUtf8(isolate, setterMethodName.c_str(), v8::NewStringType::kInternalized).ToLocalChecked());
                }
            }
            std::string propertyName;
            // Empty when the property has no such accessor.
            v8::Global<v8::String> getterName;
            v8::Global<v8::String> setterName;
        };

        struct ExtendedClassCallbackData {
            ExtendedClassCallbackData(MetadataNode* _node, const std::string& _extendedName, const v8::Local<v8::Object>& _implementationObject, std::string _fullClassName)
                :
                node(_node), extendedName(_extendedName), fullClassName(_fullClassName) {
                implementationObject = new v8::Persistent<v8::Object>(v8::Isolate::GetCurrent(), _implementationObject);
            }

            // Sole owner of implementationObject, which is a strong handle
            // pinning the whole JS implementation object; copying would make
            // that a double free.
            ExtendedClassCallbackData(const ExtendedClassCallbackData&) = delete;
            ExtendedClassCallbackData& operator=(const ExtendedClassCallbackData&) = delete;

            ~ExtendedClassCallbackData() {
                implementationObject->Reset();
                delete implementationObject;
                instanceTemplate.Reset();
            }

            MetadataNode* node;
            std::string extendedName;
            v8::Persistent<v8::Object>* implementationObject;
            v8::Persistent<v8::ObjectTemplate> instanceTemplate;

            std::string fullClassName;
            uint64_t defaultOverrides = 0;
            std::optional<std::vector<std::string>> contentMemberNames;
            // The class cache's global ref for fullClassName once resolved; that cache never
            // drops or replaces an entry.
            jclass resolvedClass = nullptr;
            // Owned by the MetadataNodeCache; null in release builds.
            DispatchOverrides* dispatchOverrides = nullptr;
        };

        struct TypeMetadata {
            TypeMetadata(const std::string& _name)
                :
                name(_name) {
            }

            std::string name;
        };

        // A node's metadata External is shared by all its instances, so marking an
        // instance allocates nothing. instanceTemplate is set once a wrapper was made.
        struct InstanceData {
            v8::Persistent<v8::External>* metadata = nullptr;
            v8::Persistent<v8::ObjectTemplate>* instanceTemplate = nullptr;
        };

        struct CtorCacheData {
            CtorCacheData(v8::Persistent<v8::FunctionTemplate>* _ft, std::vector<MethodCallbackData*> _instanceMethodCallbacks)
                :
                ft(_ft), instanceMethodCallbacks(_instanceMethodCallbacks) {
            }

            v8::Persistent<v8::FunctionTemplate>* ft;
            std::vector<MethodCallbackData*> instanceMethodCallbacks;
        };

        struct ExtendedClassCacheData {
            ExtendedClassCacheData()
                :
                extendedCtorFunction(nullptr), instanceTemplate(nullptr), node(nullptr) {
            }
            ExtendedClassCacheData(const v8::Local<v8::Function>& extCtorFunc, const v8::Local<v8::ObjectTemplate>& _instanceTemplate, const std::string& _extendedName, MetadataNode* _node)
                :
                extendedName(_extendedName), node(_node) {
                extendedCtorFunction = new v8::Persistent<v8::Function>(v8::Isolate::GetCurrent(), extCtorFunc);
                instanceTemplate = new v8::Persistent<v8::ObjectTemplate>(v8::Isolate::GetCurrent(), _instanceTemplate);
            }
            v8::Persistent<v8::Function>* extendedCtorFunction;
            v8::Persistent<v8::ObjectTemplate>* instanceTemplate;
            std::string extendedName;
            MetadataNode* node;
            DispatchOverrides* dispatchOverrides = nullptr;
            // extendedCtorFunction is an ES class, whose constructor runs for instances
            // Java creates too.
            bool isESClass = false;
        };

        struct ESClassData {
            // Its implementationObject is the class's prototype.
            ExtendedClassCallbackData* ext;
            bool isInterface;
            bool warnedIgnoredArguments = false;
        };

        /*
         * A construction Java started, alive while TryConstructESInstanceFromJava runs.
         * The NativeInit it hands the constructor names it by serial, so one that
         * escapes the constructor finds nothing to link once the construction is over.
         */
        struct PendingNativeInit {
            uint32_t serial;
            jint javaObjectID;
            jclass clazz;
            ESClassData* data;
            v8::Global<v8::Function> newTarget;
            v8::Global<v8::Value> prefilledArgs;
            bool consumed = false;
        };

        struct ESClassState {
            // On an ES class: External<ESClassData>.
            v8::Global<v8::Private> classData;
            // Own-only marks NativeClass sets on the class it decorates.
            v8::Global<v8::Private> decorated;
            v8::Global<v8::Private> javaName;
            v8::Global<v8::Private> interfaces;
            // On a NativeInit: the serial of its PendingNativeInit.
            v8::Global<v8::Private> nativeInitSerial;
            // On an ES class while RegisterESClass runs JS for it.
            v8::Global<v8::Private> registering;
            v8::Global<v8::Symbol> argsSymbol;
            v8::Global<v8::Symbol> nativeSymbol;
            v8::Global<v8::Object> initializer;
            v8::Global<v8::Object> objectPrototype;
            v8::Global<v8::Function> registerInstance;
            // What registerInstance constructs, set only for the call into it.
            void* currentConstruction = nullptr;
            ESClassData* currentData = nullptr;
            std::vector<PendingNativeInit*> pending;
            uint32_t nextSerial = 1;
            // JNI class name -> the class NativeClass last gave that `name`, registered
            // when Java creates the first instance if JS has not used it by then.
            std::unordered_map<std::string, v8::Global<v8::Function>> namedClasses;
        };

        /*
         * Metadata state for one runtime. Owned by RuntimeState, so it is
         * reached without a shared container and destroyed with the runtime,
         * while its isolate is still alive.
         */
        struct MetadataNodeCache {
            // Initialized rather than left indeterminate: the cache is created
            // on first use, which may precede MetadataNode::Init populating
            // these, and the destructor below releases them.
            v8::Persistent<v8::String>* MetadataKey = nullptr;

            v8::Persistent<v8::String>* PackageKey = nullptr;

            robin_hood::unordered_map<MetadataTreeNode*, CtorCacheData> CtorFuncCache;

            robin_hood::unordered_map<std::string, MetadataNode::ExtendedClassCacheData> ExtendedCtorFuncCache;

            // A named extend's content-keyed class name -> the call-site class name of
            // the extend() call that uses it in this runtime. Java finds a named
            // extend's implementation by class name, so no other call site may share it.
            robin_hood::unordered_map<std::string, std::string> ContentNameOwners;

            // Content-keyed classes more than one extend() call registered -> whether
            // Java creating one by class name was already reported.
            robin_hood::unordered_map<std::string, bool> SharedExtendedClasses;

            // The array wrapper template for this runtime.
            v8::Persistent<v8::ObjectTemplate>* ArrayObjectTemplate = nullptr;

            // Created on first use.
            std::unique_ptr<ESClassState> ESClasses;

            // Each package's object, so a class registering after its member was read
            // can replace it.
            std::unordered_map<MetadataTreeNode*, v8::Global<v8::Object>> PackageObjects;

            /*
             * This runtime's constructor function per node. The nodes
             * themselves are shared between runtimes, so this cannot live on
             * them -- it used to, as a map keyed by isolate, which meant every
             * runtime's teardown walked every node to erase its entry.
             */
            robin_hood::unordered_map<MetadataNode*, v8::Persistent<v8::Function>*> CtorFunctions;

            robin_hood::unordered_node_map<MetadataNode*, InstanceData> Instances;

            // This runtime's strings for each interface's DefaultMethodNames, in bit order.
            robin_hood::unordered_map<const MetadataNode*, std::vector<v8::Global<v8::String>>> DefaultMethodNameKeys;

            /*
             * Owns every callback payload this runtime hands to V8 as External
             * or FunctionTemplate data -- MethodCallbackData, FieldCallbackData,
             * PropertyCallbackData, TypeMetadata, ExtendedClassCallbackData.
             * V8 attaches no finalizer to any of them, so without an owner they
             * leaked on every GC and, for the ones reachable from a template,
             * for the life of the runtime.
             *
             * An arena rather than per-holder ownership because the same
             * MethodCallbackData is shared: it is reachable from a prototype
             * method, from CtorCacheData::instanceMethodCallbacks, and from the
             * `instanceMethodsCallbackData` a derived class copies out of the
             * cache. One owner sidesteps that entirely.
             *
             * Type-erased so the deleter, not the container, restores the type.
             */
            using OwnedPtr = std::unique_ptr<void, void (*)(void*)>;
            std::vector<OwnedPtr> OwnedCallbackData;

            template <typename T, typename... Args>
            T* Own(Args&&... args) {
                T* ptr = new T(std::forward<Args>(args)...);
                OwnedCallbackData.emplace_back(
                    ptr, [](void* value) { delete static_cast<T*>(value); });
                return ptr;
            }

            ~MetadataNodeCache() {
                delete MetadataKey;
                delete PackageKey;
                delete ArrayObjectTemplate;
                for (auto& entry : CtorFunctions) {
                    delete entry.second;
                }
                for (auto& entry : Instances) {
                    delete entry.second.metadata;
                    delete entry.second.instanceTemplate;
                }
                /*
                 * Freed from the maps rather than from CtorCacheData and
                 * ExtendedClassCacheData themselves: both are held by value and
                 * handed out by value (GetCachedExtendedClassData returns a
                 * copy), and the copies share these raw pointers. A destructor
                 * on either struct would turn every copy into a double free.
                 */
                for (auto& entry : CtorFuncCache) {
                    delete entry.second.ft;
                }
                for (auto& entry : ExtendedCtorFuncCache) {
                    delete entry.second.extendedCtorFunction;
                    delete entry.second.instanceTemplate;
                }
            }
        };
};
}

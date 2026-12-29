__disableVerboseLogging();

// methods that common tests need to run
var testContent = "";
__collect = gc;
TNSClearOutput = function () {
	testContent = "";
}
TNSLog = function (text) {
	testContent += text;
}
TNSGetOutput = function () {
	return testContent;
}
__approot = __dirname.substr(0, __dirname.length - 4);
var shared = require("./shared");
shared.runRequireTests();
shared.runImportTests();
shared.runWeakRefTests();
shared.runRuntimeTests();
shared.runWorkerTests();
shared.runPerformanceTests();
shared.runStructuredCloneTests();
shared.runTextEncodingTests();
shared.runDOMExceptionTests();
shared.runEventsTests();
shared.runMessageEventTests();
shared.runMessageChannelTests();
shared.runBroadcastChannelTests();
shared.runWorkerEventsTests();
shared.runNodeWorkerThreadsTests();
require("./tests/testWebAssembly");
require("./tests/testEventLoop");
require("./tests/testMultithreadedJavascript");
require("./tests/testWorkerTerminateDuringLoad");
require("./tests/testWorkerTerminateDuringRequireMint");
require("./tests/testWorkerTerminateCaughtRequire");
require("./tests/testWorkerTerminateAfterClose");
require("./tests/testWorkerOptions");
require("./tests/testWorkerEntryNames");
require("./tests/testWorkerResourceLimits");
require("./tests/testWorkerNestedConsole");
require("./tests/testWorkerTerminateInConsole");
require("./tests/testWorkerConcurrentStartup");
require("./tests/testMessaging");
require("./tests/testInterfaceDefaultMethods");
require("./tests/testInterfaceDefaultMethodOverrides");
require("./tests/testInterfaceExtraInterfaces");
require("./tests/testInterfaceStaticMethods");
require("./tests/testMetadata");
require("./tests/testAsserts");
require("./tests/testWeakRef");
require("./tests/tests");
require("./tests/testMethodResolution");
require("./tests/testMethodResolutionWithNulls");
require("./tests/testArrays");
require("./tests/testsForRuntimeBindingGenerator");
require("./tests/testPrimitiveTypeConversion");
require("./tests/numericConversionTests");
require("./tests/inheritanceChainResolutionTest");
require("./tests/exceptionHandlingTests");
require("./tests/discardedExceptionsTest");
require("./tests/dispatchCallbacksOnUiThreadTests");
require("./tests/stringConversionTests");
require("./tests/testTypeScriptExtendedConstruction");
require("./tests/testsForTypescript");
require("./tests/testGC");
require("./tests/testWrapperLifetime");
require("./tests/testWrapperLifetimeModes");
require("./tests/testWrapperLifetimeStateWrites");
require("./tests/testWrapperLifetimeFieldWrites");
require("./tests/testWrapperLifetimeRecordSharing");
require("./tests/testWrapperLifetimeWeakCollections");
require("./tests/testWrapperLifetimeLeaks");
require("./tests/testsMemoryManagement");
require("./tests/testFieldGetSet");
require("./tests/extendedClassesTests");
require("./tests/testDispatchOverrideWarnings");
require("./tests/extendClassNameTests");
require("./tests/testJniReferenceLeak");
require("./tests/testNativeModules");
require("./tests/requireExceptionTests");
require("./tests/java-array-test");
require("./tests/field-access-test");
require("./tests/byte-buffer-test");
require("./tests/shared-array-buffer-test");
require("./tests/testTypedArrayArgs");
require("./tests/dex-interface-implementation");
require("./tests/testClassForNameDiscovery");
require("./tests/testPrebuiltExtendClasses");
require("./tests/testPrebuiltInterfaceAliases");
require("./tests/testRuntimeGenerationReport");
require("./tests/testRuntimeGeneratedClassWarnings");
require("./tests/testInterfaceExtendClasses");
require("./tests/testAppModuleBindings");
require("./tests/testContentKeyedBindings");
require("./tests/testProxyRegistrationGc");
require("./tests/testInterfaceImplementation");
require("./tests/testPrimitiveCallbackReturns");
require("./tests/testRuntimeImplementedAPIs");
require("./tests/testsInstanceOfOperator");
require("./tests/testProxyReceivers");
require("./tests/testReleaseNativeCounterpart");
require("./tests/testObjectArgumentPath");
require("./tests/testJSONObjects");
require("./tests/kotlin/companions/testCompanionObjectsSupport");
require("./tests/kotlin/properties/testPropertiesSupport");
require("./tests/kotlin/delegation/testDelegationSupport");
require("./tests/kotlin/objects/testObjectsSupport");
require("./tests/kotlin/functions/testTopLevelFunctionsSupport");
require("./tests/kotlin/extensions/testExtensionFunctionsSupport");
require("./tests/kotlin/enums/testEnumsSupport");
require("./tests/kotlin/access/testInternalLanguageFeaturesSupport");
require("./tests/kotlin/fields/testKotlinFieldsSupport");
require("./tests/testPackagePrivate");
require("./tests/testJavaIterators");
require("./tests/kotlin/properties/testPropertiesSupport.js");
require('./tests/testNativeTimers');
require("./tests/testPostFrameCallback");
require("./tests/testPerformance");
require("./tests/console/logTests.js");
require('./tests/testURLImpl.js');
require('./tests/testURLPattern.js');
require('./tests/testURLSearchParamsImpl.js');
require('./tests/testQueueMicrotask');
require('./tests/testErrorEvents');
require('./tests/testUnhandledRejections');
// AbortController/AbortSignal (abort/timeout/any) on top of EventTarget
require('./tests/testAbortSignal');
require('./tests/testEscapeException');
require('./tests/testUncaughtErrorPolicy');
// Runtime builtins keep working when app code replaces the intrinsics they use
require('./tests/testPrimordials');
require('./tests/testInspect');
// The ns:/node: builtin modules
require('./tests/testNsUtil');
require('./tests/testNsRuntime');
require('./tests/testNsInterop');
require('./tests/testNsNative');
require('./tests/testNsModule');
require('./tests/testNsUrl');
require('./tests/testNsWorkerThreads');
require('./tests/testNsInspector');
// Remote-module security gate (debug builds allow remote modules outright)
require('./tests/testRemoteModuleSecurity');
// The ES module loader: require(esm) interop and the createRequire factories
require('./tests/testEsmInterop');
require('./tests/testCreateRequire');
require('./tests/testNodeUrlModule');
require('./tests/testImportMetaResolution');
require('./tests/testWorkerEsmEntry');
// Worker wrapper reachability across GC (strong while running, collectable after)
require('./tests/testWorkerLifetime');
// Java->JS calls route to the runtime that created the object
require('./tests/testRuntimeBoundDispatch');
require('./tests/testConcurrentProxyGeneration');
// Fetches from the in-app loopback fixture server, so it goes last
require('./tests/testEsmHttpLoader');
// What import() settles with, per importer kind and specifier shape
require('./tests/testDynamicImport');
// JSON modules: strict JSON.parse, and the SyntaxError they reject with
require('./tests/testJsonModules');
// import() of CommonJS files and of .js files with either syntax
require('./tests/testImportCommonJs');
// File modules large enough to load off the JS thread
require('./tests/testFileModuleLoad');
// Node-API addon surface
require('./tests/NapiTests');
require('./tests/NapiCoverageTests');
require('./tests/NapiFastCallsTests');
require("./tests/testConcurrentAccess");
require("./tests/testNativeESClasses");
// Checks the runtime generation report, so it goes after every spec that implements an interface
require("./tests/testInterfaceProxies");

require("./tests/testESModules.mjs");

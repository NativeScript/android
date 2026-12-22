# [9.2.0](https://github.com/NativeScript/android/compare/v9.1.3...v9.2.0) (2026-12-22)


### Bug Fixes

* keep ErrorReportActivity content below the status bar on edge-to-edge ([#2054](https://github.com/NativeScript/android/issues/2054)) ([8f3fe3a](https://github.com/NativeScript/android/commit/8f3fe3a719468b50666ee692279bf622df6ac44f)), closes [#2053](https://github.com/NativeScript/android/issues/2053)
* keep terminations that land inside console.log ([#2208](https://github.com/NativeScript/android/issues/2208)) ([6e96e27](https://github.com/NativeScript/android/commit/6e96e273d0b486cc6e82770d743dda9ee734d34d))
* **runtime:** bound HTTP module fetches by the graph walk's deadline ([#2171](https://github.com/NativeScript/android/issues/2171)) ([41caa01](https://github.com/NativeScript/android/commit/41caa01d84384c1b3d01db455def343feb5f2c45)), closes [NativeScript/ios#552](https://github.com/NativeScript/ios/issues/552) [#2020](https://github.com/NativeScript/android/issues/2020) [#2020](https://github.com/NativeScript/android/issues/2020) [NativeScript/ios#552](https://github.com/NativeScript/ios/issues/552) [#2168](https://github.com/NativeScript/android/issues/2168) [#2169](https://github.com/NativeScript/android/issues/2169) [#2170](https://github.com/NativeScript/android/issues/2170) [#2172](https://github.com/NativeScript/android/issues/2172) [#2173](https://github.com/NativeScript/android/issues/2173)
* **runtime:** convert Java char values as UTF-16 code units ([#2140](https://github.com/NativeScript/android/issues/2140)) ([48d1fb1](https://github.com/NativeScript/android/commit/48d1fb1dd1f1433c52e451a0551e1bec0b61f35d))
* **runtime:** drop Java->JS calls into a worker that is shutting down ([#2131](https://github.com/NativeScript/android/issues/2131)) ([b96e522](https://github.com/NativeScript/android/commit/b96e5226760d0328c174b33e9609ea1675f03284)), closes [#2125](https://github.com/NativeScript/android/issues/2125) [#2130](https://github.com/NativeScript/android/issues/2130) [#2108](https://github.com/NativeScript/android/issues/2108)
* **runtime:** ignore a stale error-report marker ([#2124](https://github.com/NativeScript/android/issues/2124)) ([b8dc0f2](https://github.com/NativeScript/android/commit/b8dc0f27ccb438817e858a76784d4aca751940ff))
* **runtime:** init prebuilt bindings at early overrides ([#2188](https://github.com/NativeScript/android/issues/2188)) ([1a80d6f](https://github.com/NativeScript/android/commit/1a80d6f84ddbcf07c44a6e0cd6330a0b87bfa2d6)), closes [#2185](https://github.com/NativeScript/android/issues/2185) [#2185](https://github.com/NativeScript/android/issues/2185) [#2189](https://github.com/NativeScript/android/issues/2189) [#2185](https://github.com/NativeScript/android/issues/2185) [#2189](https://github.com/NativeScript/android/issues/2189)
* **runtime:** keep a constructed instance's recorded class ([#2132](https://github.com/NativeScript/android/issues/2132)) ([5e43948](https://github.com/NativeScript/android/commit/5e43948c0aa6ce4c095693237515be14e39e24ad)), closes [#2127](https://github.com/NativeScript/android/issues/2127)
* **runtime:** make LiveSync writes atomic instead of locking file reads ([#2022](https://github.com/NativeScript/android/issues/2022)) ([86ec9ed](https://github.com/NativeScript/android/commit/86ec9ede5bf18a9a067722dc0bd7382b57d4122e))
* **runtime:** pass a TypeScript constructor's arguments to the Java constructor ([#2147](https://github.com/NativeScript/android/issues/2147)) ([7546ca1](https://github.com/NativeScript/android/commit/7546ca1272979c75d6e12873f482402a61f3b838)), closes [#2148](https://github.com/NativeScript/android/issues/2148)
* **runtime:** read elements of nested object arrays ([#2143](https://github.com/NativeScript/android/issues/2143)) ([6a73e75](https://github.com/NativeScript/android/commit/6a73e75eafa637028245764250d602dea86143c0)), closes [#2141](https://github.com/NativeScript/android/issues/2141)
* **runtime:** read script caches whole and publish them atomically ([#2167](https://github.com/NativeScript/android/issues/2167)) ([0bafc9c](https://github.com/NativeScript/android/commit/0bafc9c9473545732d7b82c1acfdf7b9709c3c1d)), closes [/github.com/v8/v8/blob/14.9.207.39/src/flags/flag-definitions.h#L3382-L3385](https://github.com//github.com/v8/v8/blob/14.9.207.39/src/flags/flag-definitions.h/issues/L3382-L3385) [/github.com/v8/v8/blob/14.9.207.39/src/snapshot/code-serializer.cc#L787-L821](https://github.com//github.com/v8/v8/blob/14.9.207.39/src/snapshot/code-serializer.cc/issues/L787-L821) [NativeScript/ios#468](https://github.com/NativeScript/ios/issues/468)
* **runtime:** register the URL hash accessor once ([#2180](https://github.com/NativeScript/android/issues/2180)) ([c956284](https://github.com/NativeScript/android/commit/c956284bb560a465088668b3e8c2c1deae665f50))
* **runtime:** resolve specifiers from HTTP modules against the importer URL ([#2168](https://github.com/NativeScript/android/issues/2168)) ([8617045](https://github.com/NativeScript/android/commit/861704534443f6f29982d1c924c36795a5361ed0)), closes [NativeScript/ios#586](https://github.com/NativeScript/ios/issues/586) [#2020](https://github.com/NativeScript/android/issues/2020) [#2020](https://github.com/NativeScript/android/issues/2020) [NativeScript/ios#586](https://github.com/NativeScript/ios/issues/586) [#2169](https://github.com/NativeScript/android/issues/2169) [#2170](https://github.com/NativeScript/android/issues/2170) [#2171](https://github.com/NativeScript/android/issues/2171) [#2172](https://github.com/NativeScript/android/issues/2172) [#2173](https://github.com/NativeScript/android/issues/2173)
* **runtime:** set process-wide init state once across runtimes ([#2184](https://github.com/NativeScript/android/issues/2184)) ([4c4cdf1](https://github.com/NativeScript/android/commit/4c4cdf1ffcdb89f4f364d52b6077c5b08987575f)), closes [#849](https://github.com/NativeScript/android/issues/849)


### Features

* Ada 4.1.1 ([#2134](https://github.com/NativeScript/android/issues/2134)) ([4dbef6a](https://github.com/NativeScript/android/commit/4dbef6a32efadaba1858a45f34f71d71463dd6bd))
* generate fewer binding classes at runtime ([#2116](https://github.com/NativeScript/android/issues/2116)) ([a121063](https://github.com/NativeScript/android/commit/a12106397e19b29a8c3d245bfb418e5feb9e5346)), closes [#2118](https://github.com/NativeScript/android/issues/2118) [#2121](https://github.com/NativeScript/android/issues/2121) [#2122](https://github.com/NativeScript/android/issues/2122) [#2122](https://github.com/NativeScript/android/issues/2122) [#2019](https://github.com/NativeScript/android/issues/2019) [#2117](https://github.com/NativeScript/android/issues/2117) [#2117](https://github.com/NativeScript/android/issues/2117) [#2118](https://github.com/NativeScript/android/issues/2118) [#2121](https://github.com/NativeScript/android/issues/2121) [#2119](https://github.com/NativeScript/android/issues/2119) [#2122](https://github.com/NativeScript/android/issues/2122) [#2101](https://github.com/NativeScript/android/issues/2101)
* **inspector:** a console-only require, like Node's ([#2207](https://github.com/NativeScript/android/issues/2207)) ([3371903](https://github.com/NativeScript/android/commit/3371903e9acc272dea6ae647b46c65e4b4b16807)), closes [NativeScript/ios#653](https://github.com/NativeScript/ios/issues/653)
* **inspector:** multiple DevTools connections ([#2204](https://github.com/NativeScript/android/issues/2204)) ([6789f2f](https://github.com/NativeScript/android/commit/6789f2f1b7a142c2f326e2de2165b48e8ac62cde)), closes [NativeScript/ios#612](https://github.com/NativeScript/ios/issues/612) [NativeScript/ios#526](https://github.com/NativeScript/ios/issues/526) [NativeScript/ios#617](https://github.com/NativeScript/ios/issues/617) [NativeScript/ios#618](https://github.com/NativeScript/ios/issues/618) [NativeScript/ios#648](https://github.com/NativeScript/ios/issues/648) [NativeScript/ios#612](https://github.com/NativeScript/ios/issues/612) [NativeScript/ios#526](https://github.com/NativeScript/ios/issues/526) [NativeScript/ios#617](https://github.com/NativeScript/ios/issues/617)
* **inspector:** ns:inspector, inspector domains in JavaScript ([#2205](https://github.com/NativeScript/android/issues/2205)) ([a6bd3f3](https://github.com/NativeScript/android/commit/a6bd3f3100afbfb220a9a9cc8eda58ba6f9bd18f)), closes [NativeScript/ios#618](https://github.com/NativeScript/ios/issues/618) [NativeScript/ios#648](https://github.com/NativeScript/ios/issues/648) [#2204](https://github.com/NativeScript/android/issues/2204) [#2204](https://github.com/NativeScript/android/issues/2204)
* native ES classes (RFC 56) ([#2185](https://github.com/NativeScript/android/issues/2185)) ([09af98b](https://github.com/NativeScript/android/commit/09af98b26e2d4b4e76a899a2a406abccf2bd600e)), closes [#56](https://github.com/NativeScript/android/issues/56) [NativeScript/ios#635](https://github.com/NativeScript/ios/issues/635) [#1983](https://github.com/NativeScript/android/issues/1983) [android-dts-generator#97](https://github.com/android-dts-generator/issues/97) [NativeScript/android-dts-generator#97](https://github.com/NativeScript/android-dts-generator/issues/97) [NativeScript/ios#635](https://github.com/NativeScript/ios/issues/635) [NativeScript/android-dts-generator#97](https://github.com/NativeScript/android-dts-generator/issues/97) [NativeScript/runtime-common#4](https://github.com/NativeScript/runtime-common/issues/4) [#1983](https://github.com/NativeScript/android/issues/1983)
* one generator for the metadata and the typings ([#2191](https://github.com/NativeScript/android/issues/2191)) ([bf421d1](https://github.com/NativeScript/android/commit/bf421d183121da4ceb06a5f781214c1ecf2fc227))
* **runtime:** canary wrapper lifetime mode ([#2127](https://github.com/NativeScript/android/issues/2127)) ([9399f38](https://github.com/NativeScript/android/commit/9399f3892972903bfeac20529526f397d5c87869)), closes [#2126](https://github.com/NativeScript/android/issues/2126) [NativeScript/ios#561](https://github.com/NativeScript/ios/issues/561) [#2126](https://github.com/NativeScript/android/issues/2126) [#2151](https://github.com/NativeScript/android/issues/2151) [#2099](https://github.com/NativeScript/android/issues/2099) [#2130](https://github.com/NativeScript/android/issues/2130) [#2128](https://github.com/NativeScript/android/issues/2128) [#559](https://github.com/NativeScript/android/issues/559) [#559](https://github.com/NativeScript/android/issues/559) [#561](https://github.com/NativeScript/android/issues/561) [#561](https://github.com/NativeScript/android/issues/561) [#561](https://github.com/NativeScript/android/issues/561) [#2125](https://github.com/NativeScript/android/issues/2125) [#2130](https://github.com/NativeScript/android/issues/2130) [#2133](https://github.com/NativeScript/android/issues/2133) [#2151](https://github.com/NativeScript/android/issues/2151)
* **runtime:** find the JS/Java cycles canary mode keeps alive (experimental) ([#2130](https://github.com/NativeScript/android/issues/2130)) ([d8abff2](https://github.com/NativeScript/android/commit/d8abff2c8ba37c7d219e3b72ca502a8ce6f45203)), closes [#2128](https://github.com/NativeScript/android/issues/2128) [NativeScript/ios#576](https://github.com/NativeScript/ios/issues/576) [#2127](https://github.com/NativeScript/android/issues/2127) [#2128](https://github.com/NativeScript/android/issues/2128)
* **runtime:** HTTP module cache controls ([#2173](https://github.com/NativeScript/android/issues/2173)) ([e8bb0fd](https://github.com/NativeScript/android/commit/e8bb0fdf9965e49f343167a8921c8fa81a5b8539)), closes [#2168](https://github.com/NativeScript/android/issues/2168) [#2169](https://github.com/NativeScript/android/issues/2169) [#2170](https://github.com/NativeScript/android/issues/2170) [#2171](https://github.com/NativeScript/android/issues/2171) [#2172](https://github.com/NativeScript/android/issues/2172)
* **runtime:** Java objects in DevTools heap snapshots ([#2192](https://github.com/NativeScript/android/issues/2192)) ([a74b445](https://github.com/NativeScript/android/commit/a74b4459ed254bb361afd4be33189b0f3987fa76))
* **runtime:** load modules through the shared runtime-common core ([#2179](https://github.com/NativeScript/android/issues/2179)) ([63a86f2](https://github.com/NativeScript/android/commit/63a86f238cef0cc3ea7bad69b14e4b181d38a436))
* **runtime:** make a file module's query part of its identity ([#2176](https://github.com/NativeScript/android/issues/2176)) ([a80675d](https://github.com/NativeScript/android/commit/a80675dfb3f71f3f58ce77c422689157ab6fc1b4)), closes [NativeScript/ios#621](https://github.com/NativeScript/ios/issues/621) [#621](https://github.com/NativeScript/android/issues/621) [#621](https://github.com/NativeScript/android/issues/621) [#2020](https://github.com/NativeScript/android/issues/2020) [NativeScript/ios#621](https://github.com/NativeScript/ios/issues/621) [#2173](https://github.com/NativeScript/android/issues/2173)
* **runtime:** ns:native builtin and package namespaces ([#2183](https://github.com/NativeScript/android/issues/2183)) ([01c37eb](https://github.com/NativeScript/android/commit/01c37eb11a637f8fdadbeb85580825994b1e7e9d)), closes [NativeScript/rfcs#58](https://github.com/NativeScript/rfcs/issues/58) [NativeScript/ios#633](https://github.com/NativeScript/ios/issues/633) [ios#633](https://github.com/ios/issues/633) [android-dts-generator#93](https://github.com/android-dts-generator/issues/93) [NativeScript/rfcs#58](https://github.com/NativeScript/rfcs/issues/58) [NativeScript/ios#633](https://github.com/NativeScript/ios/issues/633) [NativeScript/android-dts-generator#93](https://github.com/NativeScript/android-dts-generator/issues/93)
* **runtime:** ns:worker_threads and ns:url builtin modules ([#2166](https://github.com/NativeScript/android/issues/2166)) ([d57c103](https://github.com/NativeScript/android/commit/d57c10337bb4a8bfac847c3486c340df3c36ca14)), closes [NativeScript/ios#494](https://github.com/NativeScript/ios/issues/494) [NativeScript/ios#497](https://github.com/NativeScript/ios/issues/497) [NativeScript/ios#494](https://github.com/NativeScript/ios/issues/494) [NativeScript/ios#497](https://github.com/NativeScript/ios/issues/497)
* **runtime:** weak collections key Java objects in canary mode ([#2128](https://github.com/NativeScript/android/issues/2128)) ([14f065d](https://github.com/NativeScript/android/commit/14f065d56b38b91448b5dac88c41029d4daf144f)), closes [#2127](https://github.com/NativeScript/android/issues/2127) [NativeScript/ios#563](https://github.com/NativeScript/ios/issues/563) [#2127](https://github.com/NativeScript/android/issues/2127) [#2127](https://github.com/NativeScript/android/issues/2127) [#2127](https://github.com/NativeScript/android/issues/2127) [#563](https://github.com/NativeScript/android/issues/563) [#2130](https://github.com/NativeScript/android/issues/2130)
* **runtime:** wrapper lifetime config and counters ([#2126](https://github.com/NativeScript/android/issues/2126)) ([13c2316](https://github.com/NativeScript/android/commit/13c2316e895a4c18f8de89e1f12e3c9103b03932)), closes [#2125](https://github.com/NativeScript/android/issues/2125) [NativeScript/ios#558](https://github.com/NativeScript/ios/issues/558) [#559](https://github.com/NativeScript/android/issues/559) [ios#558](https://github.com/ios/issues/558) [#2130](https://github.com/NativeScript/android/issues/2130)
* **typings:** choose the build typings' form ([#2202](https://github.com/NativeScript/android/issues/2202)) ([a92a8fa](https://github.com/NativeScript/android/commit/a92a8fa4dace92e4e391bc7597c4a1f76459b333)), closes [#2191](https://github.com/NativeScript/android/issues/2191) [NativeScript/ios#647](https://github.com/NativeScript/ios/issues/647) [NativeScript/nativescript-cli#6263](https://github.com/NativeScript/nativescript-cli/issues/6263)
* warn when Java calls a non-class method ([#2139](https://github.com/NativeScript/android/issues/2139)) ([36d7777](https://github.com/NativeScript/android/commit/36d7777a22cb006201cf440348a050d2155c9ea0))


### Performance Improvements

* faster object arguments and receiver lookups ([#2145](https://github.com/NativeScript/android/issues/2145)) ([9c4895a](https://github.com/NativeScript/android/commit/9c4895a0e76ae87f829699ea4451302d7ca64b1f)), closes [#2137](https://github.com/NativeScript/android/issues/2137) [#1881](https://github.com/NativeScript/android/issues/1881) [#1881](https://github.com/NativeScript/android/issues/1881) [#2099](https://github.com/NativeScript/android/issues/2099) [#2092](https://github.com/NativeScript/android/issues/2092) [#1881](https://github.com/NativeScript/android/issues/1881) [#1881](https://github.com/NativeScript/android/issues/1881) [#2137](https://github.com/NativeScript/android/issues/2137)
* **runtime:** cheaper runtime and RuntimeState lookups ([#2146](https://github.com/NativeScript/android/issues/2146)) ([f103fd0](https://github.com/NativeScript/android/commit/f103fd0d841c1bf38bcd47d091730164e8be9934)), closes [#2141](https://github.com/NativeScript/android/issues/2141) [#3](https://github.com/NativeScript/android/issues/3) [#2141](https://github.com/NativeScript/android/issues/2141) [#2092](https://github.com/NativeScript/android/issues/2092) [#2137](https://github.com/NativeScript/android/issues/2137)
* **runtime:** compile large HTTP modules off the JS thread ([#2170](https://github.com/NativeScript/android/issues/2170)) ([1fa2f60](https://github.com/NativeScript/android/commit/1fa2f60b6c620cae59afbe444a6dc3b86ae4096f)), closes [NativeScript/ios#587](https://github.com/NativeScript/ios/issues/587) [NativeScript/ios#584](https://github.com/NativeScript/ios/issues/584) [NativeScript/ios#587](https://github.com/NativeScript/ios/issues/587) [NativeScript/ios#584](https://github.com/NativeScript/ios/issues/584) [NativeScript/ios#584](https://github.com/NativeScript/ios/issues/584) [NativeScript/ios#587](https://github.com/NativeScript/ios/issues/587) [NativeScript/ios#584](https://github.com/NativeScript/ios/issues/584) [NativeScript/ios#587](https://github.com/NativeScript/ios/issues/587) [NativeScript/ios#584](https://github.com/NativeScript/ios/issues/584) [#2168](https://github.com/NativeScript/android/issues/2168) [#2169](https://github.com/NativeScript/android/issues/2169) [#2171](https://github.com/NativeScript/android/issues/2171) [#2172](https://github.com/NativeScript/android/issues/2172) [#2173](https://github.com/NativeScript/android/issues/2173) [NativeScript/ios#584](https://github.com/NativeScript/ios/issues/584)
* **runtime:** drop three emulated thread_locals from hot paths ([#2137](https://github.com/NativeScript/android/issues/2137)) ([2cb821d](https://github.com/NativeScript/android/commit/2cb821d98e0978f2c887fef80af264a55a7cb7e6))
* **runtime:** fetch HTTP modules over persistent connections, through OkHttp when the app ships it ([#2172](https://github.com/NativeScript/android/issues/2172)) ([840f23a](https://github.com/NativeScript/android/commit/840f23a395042d05bc70e4ed9b7234cd4c9a871c)), closes [NativeScript/ios#585](https://github.com/NativeScript/ios/issues/585) [NativeScript/ios#585](https://github.com/NativeScript/ios/issues/585) [#2168](https://github.com/NativeScript/android/issues/2168) [#2169](https://github.com/NativeScript/android/issues/2169) [#2170](https://github.com/NativeScript/android/issues/2170) [#2171](https://github.com/NativeScript/android/issues/2171) [#2173](https://github.com/NativeScript/android/issues/2173)
* **runtime:** hot-path quick wins on the JNI bridge ([#2141](https://github.com/NativeScript/android/issues/2141)) ([56c7b0b](https://github.com/NativeScript/android/commit/56c7b0bd9045dc97bae42620a6ef34e379d63f97)), closes [#2092](https://github.com/NativeScript/android/issues/2092) [#2092](https://github.com/NativeScript/android/issues/2092) [#2140](https://github.com/NativeScript/android/issues/2140) [#2143](https://github.com/NativeScript/android/issues/2143) [#2143](https://github.com/NativeScript/android/issues/2143) [#2143](https://github.com/NativeScript/android/issues/2143) [#2143](https://github.com/NativeScript/android/issues/2143) [#2137](https://github.com/NativeScript/android/issues/2137) [#2137](https://github.com/NativeScript/android/issues/2137) [#2140](https://github.com/NativeScript/android/issues/2140) [#2140](https://github.com/NativeScript/android/issues/2140)
* **runtime:** keep TypeScript-extended instances out of prototype mode ([#2148](https://github.com/NativeScript/android/issues/2148)) ([8063043](https://github.com/NativeScript/android/commit/8063043c5039c30503cba6d19150f69d13e5bd08)), closes [#2125](https://github.com/NativeScript/android/issues/2125) [#2128](https://github.com/NativeScript/android/issues/2128) [#2130](https://github.com/NativeScript/android/issues/2130) [#2125](https://github.com/NativeScript/android/issues/2125) [#2128](https://github.com/NativeScript/android/issues/2128) [#2130](https://github.com/NativeScript/android/issues/2130)
* **runtime:** load large file modules off the JS thread ([#2177](https://github.com/NativeScript/android/issues/2177)) ([ff42476](https://github.com/NativeScript/android/commit/ff4247615f68eb6022dff6f8c08dee09db34f31c)), closes [NativeScript/ios#622](https://github.com/NativeScript/ios/issues/622) [NativeScript/ios#622](https://github.com/NativeScript/ios/issues/622)
* **runtime:** shrink ada, parse URLs once, fix URLPattern groups ([#2152](https://github.com/NativeScript/android/issues/2152)) ([15cd5e5](https://github.com/NativeScript/android/commit/15cd5e50f59201846fb13fb17e62ad0f05a0bfbc)), closes [#2134](https://github.com/NativeScript/android/issues/2134) [NativeScript/ios#606](https://github.com/NativeScript/ios/issues/606) [#2134](https://github.com/NativeScript/android/issues/2134) [#2134](https://github.com/NativeScript/android/issues/2134) [#2134](https://github.com/NativeScript/android/issues/2134) [#2136](https://github.com/NativeScript/android/issues/2136) [#2134](https://github.com/NativeScript/android/issues/2134) [#2136](https://github.com/NativeScript/android/issues/2136) [#46](https://github.com/NativeScript/android/issues/46) [#2134](https://github.com/NativeScript/android/issues/2134) [#2136](https://github.com/NativeScript/android/issues/2136) [NativeScript/ios#606](https://github.com/NativeScript/ios/issues/606)
* shared benchmark harness and variant switch ([#2149](https://github.com/NativeScript/android/issues/2149)) ([a59e6ba](https://github.com/NativeScript/android/commit/a59e6baee39dbe6cf25c5be678b9b17f4500dc61))


### BREAKING CHANGES

* **runtime:** the `__nativeRequire` and `__requireOverride`
globals are removed. `createRequire` from `ns:module` replaces
`__nativeRequire`. `@nativescript/vite` is its only user and moves to
`createRequire` for 9.2.

**Changes JS can see**

*Loading and resolution*
- `require()` follows Node's order:
  1. `node_modules`, walking up to the app root;
  2. then `app/tns_modules`;
  3. then `app/tns_modules/tns-core-modules`.
- A missing module throws Node's `Cannot find module '<spec>' (tried
<path>)` with code `MODULE_NOT_FOUND`.
- A module's compile error or own throw arrives as thrown. Errors
rethrown from `require()` carry no `fullMessage`.
- `package.json` is read as strict JSON. Before, `org.json` accepted
comments, trailing commas, single quotes and unquoted keys.
- A `package.json` `main` starting with `/` is a device path. Before, it
resolved inside the package.
- One file is one module whether it is reached through `import` or
`require()`, and through `/data/user/0/<pkg>` or `/data/data/<pkg>`.
- `import` of a `.js` file is detected as an ES module or CommonJS. Any
other extension (`.cjs` included) goes through `require()` and its
cache.
- The main module's `id` is `"."`, and it is `require.main`.
- JSON modules are parsed with `JSON.parse`.
- Import attributes that don't match the module log a warning in
debuggable builds.
- `"enforceImportAttributes": true` in `package.json` makes them reject
with a `TypeError`.
- `"appSchemeOrigins": true` reports app files as `app:///<path>` in
stack traces and DevTools. `import.meta.url` stays a `file:` URL of the
real path.
- `app:///<path below the app root>` names an app file in every loader
API, so core and plugins don't need to remap `~` themselves: `import`,
`require`, `require.resolve`, `createRequire` from `ns:module`, and `new
Worker`. `app:///` is the app root.
- `fileURLToPath` from `ns:url` and `node:url` converts it to the file's
real path. It does the same for the runtime's own `file:///app/…`
spelling, so `fileURLToPath(import.meta.url)` gives a path that file
APIs take.
  - `require` also takes `file:` URLs, the runtime's spelling included.
- A host other than `localhost` names nothing: `app://images/x.png` is
not `app:///images/x.png`.
- `file:` URLs handed to the loader are parsed as URLs:
  - `#` starts a fragment, and escapes are decoded;
- a host other than `localhost`, or `%2F`, `%5C` or `%00`, names
nothing;
- `file:///app/` and `file:///android_asset/app/` both name the app
root.
- An http(s), `blob:` or builtin module has no `import.meta.dirname`.
- A `system_lib://` name or a `.so` file loads through Node-API
registration or `NSMain`. A Node-API module that fails reads "Failed to
initialize Node-API module".

*Evaluation and boot*
- **Pending top-level await:** a pumping `require()` of a module whose
top-level await is still running gets its settled exports.
- **Require cycle:** a `require()` of an ES module still evaluating up
the stack throws `ERR_REQUIRE_CYCLE_MODULE`.
- **`runModule`:** `@JavaScriptImplementation` classes,
`tns-java-classes.js` and `inspector_modules` no longer hold the thread.
- **Termination:** termination always ends a module load with a throw.
An interrupted `require()` no longer returns `undefined`.

*Workers*
- **Entry names follow Node:**
  - a bare name throws `ERR_WORKER_PATH` from the constructor;
- `./` and `../` resolve from the calling module, then from the app
root;
  - `~/` and `~name` are app-root names.
- **URL entries:** a `file:` or `app:` URL names a file, so `new
Worker(new URL("./w.js", import.meta.url))`, the pattern bundlers emit,
works. An http(s) URL loads over HTTP as before. Any other scheme
(`data:`, `blob:`) throws `ERR_INVALID_URL_SCHEME` from the constructor.
- **`type` option:** `{ type: "module" }` is not read. The file decides
the format, as in Node.
- **Non-JavaScript entries:** a JSON or native-addon entry throws
"Cannot run <path> as an entry: it is not a JavaScript module".
- **Worker `require`:** a worker's global `require` is bound to the app
root, as on iOS.
- **Top-level await:** the 1 s entry window is gone. A worker entry with
top-level await comes back pending, and a later rejection reaches
`onerror`.

*HTTP loader*
- Clear-Site-Data clears the response origin and the fetching origin
(after a cross-origin redirect), never the whole cache.
- In Release builds with `security.remoteModuleAllowlist`, a redirect
that ends outside the allowlist is refused.
- A failed `clearHttpCache()` throws a plain `Error` with the message.

*Code cache*
- A classic script that exists but can't be read throws "Cannot read
module" instead of loading as an empty module.
- A file that reads short fails instead of compiling the truncated text.

*Unchanged on purpose:* the synchronous HTTP fallback still has no
total-wait bound. That needs a cancellable transport (design D7).



## [9.1.3](https://github.com/NativeScript/android/compare/v9.1.2...v9.1.3) (2026-11-26)


### Bug Fixes

* don't use prebuilt classes that mismatch JS ([#2155](https://github.com/NativeScript/android/issues/2155)) ([da0262c](https://github.com/NativeScript/android/commit/da0262c0864d87c8f58ad67956c9b8dd3070fdf6))



## [9.1.2](https://github.com/NativeScript/android/compare/v9.1.1...v9.1.2) (2026-11-24)


### Bug Fixes

* **build:** declare buildMetadata's real inputs ([#2095](https://github.com/NativeScript/android/issues/2095)) ([b24937a](https://github.com/NativeScript/android/commit/b24937a5aa26615e7be98e93842c5ce64443bc1d))
* call JS overrides of default methods ([#2118](https://github.com/NativeScript/android/issues/2118)) ([979901e](https://github.com/NativeScript/android/commit/979901e8862cf64ebee9cdd7e9df32faa309ad18))
* convert callback results the return type can hold ([#2097](https://github.com/NativeScript/android/issues/2097)) ([e15d21a](https://github.com/NativeScript/android/commit/e15d21a8f3ee8e3da7ce5cf5975bb0792752f61b))
* **DexFactory:** GC before registering injected proxies ([#2110](https://github.com/NativeScript/android/issues/2110)) ([98e808f](https://github.com/NativeScript/android/commit/98e808f26765788ce2d33dc440e1edbbd6b01cae))
* export V8 internals used by public headers ([#2048](https://github.com/NativeScript/android/issues/2048)) ([560b3bf](https://github.com/NativeScript/android/commit/560b3bf9549f6659ec66d6a129a3b4008f2577a5))
* **inspector:** serve source map streams the way Chromium does ([#2091](https://github.com/NativeScript/android/issues/2091)) ([fbda060](https://github.com/NativeScript/android/commit/fbda060d6860dcc4cd07966f98c4882d2498fee1))
* interface extends with extra interfaces ([#2121](https://github.com/NativeScript/android/issues/2121)) ([fa2929f](https://github.com/NativeScript/android/commit/fa2929f690de0a9db786e5c0af0f9abdb4f99000))
* keep the base class of runtime-resolved types in large apps ([#2111](https://github.com/NativeScript/android/issues/2111)) ([b8cc3cf](https://github.com/NativeScript/android/commit/b8cc3cf883e01f6ae0fce3888e446edf0938c382))
* keep the Worker object rooted until its thread ends, and report the end as nsworkerended ([#2044](https://github.com/NativeScript/android/issues/2044)) ([d24703c](https://github.com/NativeScript/android/commit/d24703c6b152f50a06067ef91b21b84d80c13f60))
* load prebuilt classes for anonymous extends ([#2101](https://github.com/NativeScript/android/issues/2101)) ([39bbec1](https://github.com/NativeScript/android/commit/39bbec194d2f647dd7f77e30822258178af64ad7))
* **MetadataNode:** keep a class untouched when its .null is read ([#2119](https://github.com/NativeScript/android/issues/2119)) ([29cd319](https://github.com/NativeScript/android/commit/29cd3190bdb4c45dd106dfe9bbb388f68fb7302a))
* proxy generation races and naming bugs ([#2117](https://github.com/NativeScript/android/issues/2117)) ([8c54d4b](https://github.com/NativeScript/android/commit/8c54d4b0aec43f9655dc8d60ebeb34b5ba236a94))
* restore interface methods hidden on API 28 ([#2122](https://github.com/NativeScript/android/issues/2122)) ([749fae8](https://github.com/NativeScript/android/commit/749fae83405ec02d7ea4181c972cb41ddf9e42ad))
* **runtime:** deliver a posted undefined as undefined, not null ([#2087](https://github.com/NativeScript/android/issues/2087)) ([ddfc8b0](https://github.com/NativeScript/android/commit/ddfc8b0ffc1aeadfebdaab6c609f5f397dcf70b6))
* **runtime:** keep clone-only message reads read-only, and see an uncloneable brand created mid-clone ([#2088](https://github.com/NativeScript/android/issues/2088)) ([1fc95e2](https://github.com/NativeScript/android/commit/1fc95e24a2411343510066095155300e3ada3ad4))
* **runtime:** resolve fresh call arguments again after an explicit release ([#2151](https://github.com/NativeScript/android/issues/2151)) ([66c0118](https://github.com/NativeScript/android/commit/66c011834670fe1b834ba4ab91c89b6f8ff597dd))
* **runtime:** route Java->JS calls to the runtime that created the binding ([#2015](https://github.com/NativeScript/android/issues/2015)) ([9621d97](https://github.com/NativeScript/android/commit/9621d979be868cecf1f201a8d53f4ddd0748c54e))
* typed array arguments leak and type confusion ([#2102](https://github.com/NativeScript/android/issues/2102)) ([ee62de7](https://github.com/NativeScript/android/commit/ee62de7b2aabff1455cfd3bd7071075618ff2093))
* unwrap Proxy receivers and arguments before Java dispatch ([#2061](https://github.com/NativeScript/android/issues/2061)) ([bdda733](https://github.com/NativeScript/android/commit/bdda73309de4d50d75b03ce995d15d1f0d1c3d56))
* **worker:** drop callbacks from closing workers ([#2108](https://github.com/NativeScript/android/issues/2108)) ([7228595](https://github.com/NativeScript/android/commit/7228595003f45040df050b8e2b9a67091ef1ca2e))
* **worker:** handle terminate() landing inside require() ([#2115](https://github.com/NativeScript/android/issues/2115)) ([3c798e2](https://github.com/NativeScript/android/commit/3c798e2cd8b1249c1936f69de84d7ddabcc7a648))
* **worker:** keep the worker isolate alive while terminate() uses it, and let it stop a closing worker ([#2067](https://github.com/NativeScript/android/issues/2067)) ([602e8ab](https://github.com/NativeScript/android/commit/602e8ab177f547e7c05eb868a3612b222d225abd))
* **worker:** let a heap-limit terminate or nested console call re-enter the inspector lock ([#2070](https://github.com/NativeScript/android/issues/2070)) ([b5226a1](https://github.com/NativeScript/android/commit/b5226a168ca7d2693c26548ca6ef7fd303624b38))
* **worker:** open a handle scope per delivered message, and fix two messaging specs ([#2090](https://github.com/NativeScript/android/issues/2090)) ([fef72d5](https://github.com/NativeScript/android/commit/fef72d5132fc8b02cac373a87f9847f7fe4b0cc3))
* **worker:** route worker_threads errors like the web surface, and fire once listeners once ([#2089](https://github.com/NativeScript/android/issues/2089)) ([1fd6b65](https://github.com/NativeScript/android/commit/1fd6b654a0ad359f971c2a8a79bfa031197a66cc))
* **worker:** tear down a worker runtime whose Java bootstrap failed ([#2069](https://github.com/NativeScript/android/issues/2069)) ([80f9750](https://github.com/NativeScript/android/commit/80f9750cfde30949273df871f215a5447801008f))


### Features

* MessagePort, MessageChannel, BroadcastChannel, and node:worker_threads ([#2043](https://github.com/NativeScript/android/issues/2043)) ([4880940](https://github.com/NativeScript/android/commit/488094083e93a5a0d404cf227fdbeaeaa9a9297a))
* **runtime:** ns:interop builtin modules, interop globals as compat ([#2074](https://github.com/NativeScript/android/issues/2074)) ([9a139b8](https://github.com/NativeScript/android/commit/9a139b874cf6706b72f73b0c78fa3f21f7832226))
* serialize DOMException per Web IDL [Serializable] ([#2040](https://github.com/NativeScript/android/issues/2040)) ([1da7e60](https://github.com/NativeScript/android/commit/1da7e6076ef25bc02c4d5e8527093786da6e8ebf))
* **worker:** accept platform options under android, deprecate androidPriority ([#2041](https://github.com/NativeScript/android/issues/2041)) ([34fd3ce](https://github.com/NativeScript/android/commit/34fd3cea9bc0a290112d2ba8a5ddd54e7995f2c1))
* **worker:** resourceLimits for worker isolates ([#2042](https://github.com/NativeScript/android/issues/2042)) ([0ffff1b](https://github.com/NativeScript/android/commit/0ffff1bad66aa33088defc0859c85774e86aa983))


### Performance Improvements

* ArrayBuffer.from without the isDirect() call ([#2076](https://github.com/NativeScript/android/issues/2076)) ([1a402f0](https://github.com/NativeScript/android/commit/1a402f0f2c1f78e236eb4600702495c6e3e61ec9))
* cheaper object construction; drop markingMode full ([#2093](https://github.com/NativeScript/android/issues/2093)) ([fef13a1](https://github.com/NativeScript/android/commit/fef13a1e56afa93b067fec02ca5a0bedc2dde570))
* cut JNI bridge per-call overhead ([#2092](https://github.com/NativeScript/android/issues/2092)) ([132f5cf](https://github.com/NativeScript/android/commit/132f5cf427409545f52830e8eb753c57d72a39f9))
* faster object lifecycle and JNI calls ([#2099](https://github.com/NativeScript/android/issues/2099)) ([35cca0e](https://github.com/NativeScript/android/commit/35cca0e3e48464d2b739f31527264456963e034f))
* fold identical code when linking the optimized runtime ([#2106](https://github.com/NativeScript/android/issues/2106)) ([8fe217a](https://github.com/NativeScript/android/commit/8fe217a92400d9912b52e6eda675e2078428dada))
* guard ObjectTable with a monitor instead of StampedLock ([#2103](https://github.com/NativeScript/android/issues/2103)) ([66c5344](https://github.com/NativeScript/android/commit/66c53446976c934c4d30ae9fd69c01f6804c68cc))
* return primitive callback results as raw bits ([#2096](https://github.com/NativeScript/android/issues/2096)) ([3c530c9](https://github.com/NativeScript/android/commit/3c530c9f04130b108a3df317da6ab70b80003bc6))
* **runtime:** skip unread BroadcastChannel deliveries and let idle channels be collected ([#2086](https://github.com/NativeScript/android/issues/2086)) ([696bb27](https://github.com/NativeScript/android/commit/696bb278fa3ee5c6cf1cc44137d6184ec1f0bff1))
* size metadata ids and offsets per app ([#2113](https://github.com/NativeScript/android/issues/2113)) ([159736d](https://github.com/NativeScript/android/commit/159736dae789a9f3b309b661a78bf32b52f54128))
* smaller metadata, mapped instead of copied ([#2112](https://github.com/NativeScript/android/issues/2112)) ([b70544e](https://github.com/NativeScript/android/commit/b70544ea096ff6c026b8f0bb576deb6d708ee7e4))



## [9.1.1](https://github.com/NativeScript/android/compare/v9.1.0...v9.1.1) (2026-09-05)


### Bug Fixes

* keep the query on relative and root-absolute imports from served modules ([#2038](https://github.com/NativeScript/android/issues/2038)) ([60d03e9](https://github.com/NativeScript/android/commit/60d03e98f215d63f3043cce926197f8044950ad1))



# [9.1.0](https://github.com/NativeScript/android/compare/v9.0.5...v9.1.0) (2026-08-27)


### Bug Fixes

* bound Map/Set inspection and harden review findings ([d90a469](https://github.com/NativeScript/android/commit/d90a4698b20182893814d0040e740e7f06a14590))
* clear pending exception before rejecting a builtin dynamic import ([a45d1ad](https://github.com/NativeScript/android/commit/a45d1adb46828311e3b15a7f371a3292e0794dc3))
* **console:** find custom toString on deep prototype chains ([d0192f2](https://github.com/NativeScript/android/commit/d0192f2a9b98d52ba35d8e0a9e72a6b77f651208))
* don't abort on worker termination during module load ([#1993](https://github.com/NativeScript/android/issues/1993)) ([73df473](https://github.com/NativeScript/android/commit/73df47301979356f5bcde048da86acd59bed6c5c))
* **inspector:** make the Tracing domain protocol-correct and faster ([e597308](https://github.com/NativeScript/android/commit/e59730851e0167afe116a288a3c40623ba55e832))
* isolate/runtime lifetime — worker startup race, teardown use-after-free, and leaks ([#2006](https://github.com/NativeScript/android/issues/2006)) ([19faa3d](https://github.com/NativeScript/android/commit/19faa3d2c9a0aa16a45ba2eb36f649637889a78c))
* lock the remaining process-global state shared across isolates ([7c9c3db](https://github.com/NativeScript/android/commit/7c9c3db3512fe6f097c14ebfa8ef28dd9186e260))
* **metadata-generator:** read Kotlin metadata leniently ([f36b01c](https://github.com/NativeScript/android/commit/f36b01c230e9847ece26ffca12ceb5f04e20bd48))
* preserve jsparser CommonJS package boundary ([#1984](https://github.com/NativeScript/android/issues/1984)) ([e6d0d3d](https://github.com/NativeScript/android/commit/e6d0d3d481af5d4aee07258d561669c38d88b499))
* release ObjectManager's JS handles and JNI weak refs at teardown ([#2008](https://github.com/NativeScript/android/issues/2008)) ([e612f1b](https://github.com/NativeScript/android/commit/e612f1b80b90d214bbd8ff6dbc51a2b8387d2f64))
* resolve SDK platform dir for minor-versioned platforms (android-37.0) ([5b16e19](https://github.com/NativeScript/android/commit/5b16e191a540ac081007e76a71f3ee20c203f7c4))
* restore native tombstones and record runtime crash breadcrumbs ([#2007](https://github.com/NativeScript/android/issues/2007)) ([7e1fdab](https://github.com/NativeScript/android/commit/7e1fdabf757bfc87721d620d3074d2050eddabb1))
* runtime lifetime — deferred leaks, cross-isolate sharing, startup robustness ([#2013](https://github.com/NativeScript/android/issues/2013)) ([e2ede45](https://github.com/NativeScript/android/commit/e2ede45c502eb474a612455a5bc232b8324125d2))
* stop Kotlin internal members leaking into metadata and typings ([4fbb006](https://github.com/NativeScript/android/commit/4fbb00671a4404ac26a8162711bbb7dc129ae360))
* **url:** resync cached searchParams when search/href changes ([e63bf62](https://github.com/NativeScript/android/commit/e63bf62cba698b19239fc2a815d0f77c6b6e8659))


### Features

* Ada v4 ([#1988](https://github.com/NativeScript/android/issues/1988)) ([c22ad60](https://github.com/NativeScript/android/commit/c22ad607d11036d6a581f25e48a758efea334d28))
* add AbortController and AbortSignal ([#2025](https://github.com/NativeScript/android/issues/2025)) ([6ebb265](https://github.com/NativeScript/android/commit/6ebb265d923aeabb3c0951986fde00e475f4b05e))
* add DOMException and CustomEvent as lazy globals ([#2027](https://github.com/NativeScript/android/issues/2027)) ([4e7f207](https://github.com/NativeScript/android/commit/4e7f2076d0065d1bf157efe18f54dd7d7d73b0f4))
* add TextEncoder/TextDecoder and atob/btoa on a lazy-global tier ([#2026](https://github.com/NativeScript/android/issues/2026)) ([f69b684](https://github.com/NativeScript/android/commit/f69b6840dc9ec4ae58894729b78e17624e4b6036))
* budgeted console formatter (inspect builtin) ([#1991](https://github.com/NativeScript/android/issues/1991)) ([c1e1631](https://github.com/NativeScript/android/commit/c1e1631e20c76cd5ae748d6b107b8e3f77436763))
* ESM loader robustness, HTTP module loader, ns:module dev surface ([#1965](https://github.com/NativeScript/android/issues/1965)) ([bce6698](https://github.com/NativeScript/android/commit/bce66986c7ea744c49793009d4da387c33699853))
* expose requestAnimationFrame under the standard global names ([d1fc925](https://github.com/NativeScript/android/commit/d1fc925f1a146c70dea8cf74d606fee4b361373d))
* expose timers under the standard global names ([4da75c2](https://github.com/NativeScript/android/commit/4da75c2ac5c294bf513147f1c36ddf59afbde82e))
* Node-API (napi) surface for plugin developers ([#2004](https://github.com/NativeScript/android/issues/2004)) ([c26048c](https://github.com/NativeScript/android/commit/c26048c915cfb44d66554a051ac7ed6e3a6998a7))
* Node-style primordials for runtime builtins ([#1990](https://github.com/NativeScript/android/issues/1990)) ([98b63ba](https://github.com/NativeScript/android/commit/98b63ba9a635a60df6f8472f5c7f8c70a1216d15))
* ns:util builtin module (inspect, format) ([#1992](https://github.com/NativeScript/android/issues/1992)) ([7ff8e85](https://github.com/NativeScript/android/commit/7ff8e8524334a12d50e3e76b877d27206d864c83))
* per-runtime EventLoop - v8 platform tasks + two-lane scheduler (Java MessageQueue / ALooper fd) ([#2003](https://github.com/NativeScript/android/issues/2003)) ([fd7b6c6](https://github.com/NativeScript/android/commit/fd7b6c6b42ed31a539faae2773dfbab3ac4e85d0))
* robust loader improvements ([#2021](https://github.com/NativeScript/android/issues/2021)) ([25de01a](https://github.com/NativeScript/android/commit/25de01ab3f39194d2ef546c87d4c272d12bc5fcd))
* structuredClone global (HTML structured clone, ArrayBuffer transfer) ([#2000](https://github.com/NativeScript/android/issues/2000)) ([f284059](https://github.com/NativeScript/android/commit/f2840598e893c6aff5895f8a07458be9d065a449))
* **typings:** describe Kotlin internals and nullability in generated definitions ([48f7ab5](https://github.com/NativeScript/android/commit/48f7ab522a65a996d738a610fb75d52261b06cfe))
* upgrade V8 to 14.9.207.39 ([#1987](https://github.com/NativeScript/android/issues/1987)) ([c08a91b](https://github.com/NativeScript/android/commit/c08a91b37b276b123ebd21218d2e642ac8d8ae9c))
* web-compliant error handling ([#1985](https://github.com/NativeScript/android/issues/1985)) ([34196a7](https://github.com/NativeScript/android/commit/34196a70a6f20b86aabad328a66e2f10403c0655))
* WHATWG performance API (hr-time, user timing, performance timeline) ([#2001](https://github.com/NativeScript/android/issues/2001)) ([345f16f](https://github.com/NativeScript/android/commit/345f16faa65532e04aaac837fd6c1a6dee1bd10f))


### BREAKING CHANGES

* upgrade V8 to 14.9.207.39 ([#1987](https://github.com/NativeScript/android/issues/1987)) ([c08a91b](https://github.com/NativeScript/android/commit/c08a91b37b276b123ebd21218d2e642ac8d8ae9c))



## [9.0.5](https://github.com/NativeScript/android/compare/v9.0.4...v9.0.5) (2026-07-13)


### Bug Fixes

* anchor relative dynamic imports at the file:// referrer's directory ([#1976](https://github.com/NativeScript/android/issues/1976)) ([92c2654](https://github.com/NativeScript/android/commit/92c26548ee1111c5439bef4305227711022d5397))
* **DexFactory:** add support for injecting DEX into parent class loader ([#1951](https://github.com/NativeScript/android/issues/1951)) ([c9d41e6](https://github.com/NativeScript/android/commit/c9d41e620b3413a67c1bd766e3f68e534a082814))
* **DexFactory:** register injected proxy dex with a single class loader ([#1968](https://github.com/NativeScript/android/issues/1968)) ([fce8e29](https://github.com/NativeScript/android/commit/fce8e296c2345cc75d5a675e1beef5c0214ba2cf)), closes [pre-#1951](https://github.com/pre-/issues/1951) [#1962](https://github.com/NativeScript/android/issues/1962) [#1951](https://github.com/NativeScript/android/issues/1951)
* **jsparser:** skip non-Identifier keys in `.extend({})` argument ([#1950](https://github.com/NativeScript/android/issues/1950)) ([dd2984b](https://github.com/NativeScript/android/commit/dd2984bc6b64d06e13f626139e5b54b04a33cfb7))
* normalize "." and ".." in resolved module paths to dedupe modules ([#1977](https://github.com/NativeScript/android/issues/1977)) ([45ed1f6](https://github.com/NativeScript/android/commit/45ed1f6bb567b407cfd6e579b0372aead9434289))
* propagate custom ndkVersion to the runtime build ([#1974](https://github.com/NativeScript/android/issues/1974)) ([51e9fa0](https://github.com/NativeScript/android/commit/51e9fa00819e79ed71bd1635d40d781ca265aa71))
* **timers:** order timers with the Java MessageQueue instead of ALooper fds ([bfd7650](https://github.com/NativeScript/android/commit/bfd765043aaa30cc1ef14d00e3cebfa04e980597))
* URLSearchParams construction and iteration spec compliance ([#1970](https://github.com/NativeScript/android/issues/1970)) ([89893ae](https://github.com/NativeScript/android/commit/89893ae6961ee6d55037bd1f710c619a4282f817))


### Features

* **inspector:** attach Chrome DevTools to Web Worker isolates ([#1973](https://github.com/NativeScript/android/issues/1973)) ([4b5ab0a](https://github.com/NativeScript/android/commit/4b5ab0ac8426762af2092f1f405eb547a443719a))
* **inspector:** serve source maps to DevTools via Network.loadNetwor… ([#1969](https://github.com/NativeScript/android/issues/1969)) ([55da2da](https://github.com/NativeScript/android/commit/55da2da87e1a0ef9cf35adc3cc5cba1fb8a69cd9)), closes [NativeScript/ios#385](https://github.com/NativeScript/ios/issues/385) [NativeScript/ios#378](https://github.com/NativeScript/ios/issues/378) [nodejs/node#58077](https://github.com/nodejs/node/issues/58077)
* **workers:** move worker threading and messaging to C++, mirroring the iOS runtime, and support SharedArrayBuffer ([#1972](https://github.com/NativeScript/android/issues/1972)) ([a84d3c7](https://github.com/NativeScript/android/commit/a84d3c7ab33f8c80c5f42af6d36e9763236d17b5))



## [9.0.4](https://github.com/NativeScript/android/compare/v9.0.3...v9.0.4) (2026-04-29)


### Bug Fixes

* implement optimized native method registration for Android 8-11 ([#1942](https://github.com/NativeScript/android/issues/1942)) ([3c956cf](https://github.com/NativeScript/android/commit/3c956cfcae81ca1b996a0cc34fea1ebd2638397a))



## [9.0.3](https://github.com/NativeScript/android/compare/v9.0.2...v9.0.3) (2026-04-24)


### Bug Fixes

* circular dependencies when using proguard ([#1910](https://github.com/NativeScript/android/issues/1910)) ([49da71b](https://github.com/NativeScript/android/commit/49da71bd49b567361cb8a1651fc9fa194df6714b))
* ensure dex cache directory exists before proxy generation ([#1938](https://github.com/NativeScript/android/issues/1938)) ([2b6cb03](https://github.com/NativeScript/android/commit/2b6cb03caeb59ce2a17101817c4f03c36b055fde))
* jsparser report webpack failure ([#1797](https://github.com/NativeScript/android/issues/1797)) ([e963d6c](https://github.com/NativeScript/android/commit/e963d6c880586ddff768663e34fc11487b21081c))
* multithreadedJS should use concurrent java maps ([#1920](https://github.com/NativeScript/android/issues/1920)) ([1fd144f](https://github.com/NativeScript/android/commit/1fd144f8c1ef3c16796860460a9ecf6be27e2762))
* select correct runtime when calling from different threads and improve error message ([#1906](https://github.com/NativeScript/android/issues/1906)) ([df4e81b](https://github.com/NativeScript/android/commit/df4e81b8ba11f7f70fe5aea3f8b496658576f5d0))


### Features

* add `@CriticalNative` and `@FastNative` to safe methods ([#1921](https://github.com/NativeScript/android/issues/1921)) ([085bc4f](https://github.com/NativeScript/android/commit/085bc4f67912ba25dc60ad11beee30a6d180a53e))
* improved error logging for NativeScript exceptions ([#1908](https://github.com/NativeScript/android/issues/1908)) ([e924542](https://github.com/NativeScript/android/commit/e924542e24a45ef550a1616ec3480bf9a9738266))



## [9.0.2](https://github.com/NativeScript/android/compare/v9.0.1...v9.0.2) (2026-01-04)


### Features

* remote module security ([#1899](https://github.com/NativeScript/android/issues/1899)) ([5ceb3d4](https://github.com/NativeScript/android/commit/5ceb3d4ed49d11256f751be587925c05397e9b11))



## [9.0.1](https://github.com/NativeScript/android/compare/v9.0.0...v9.0.1) (2025-12-14)


### Bug Fixes

* http realm cache key with query params ([#1896](https://github.com/NativeScript/android/issues/1896)) ([288491f](https://github.com/NativeScript/android/commit/288491fb0f5ce0f296285a878ba6ac34f78f299b))
* improve reThrowToJava exception handling and runtime retrieval logic ([#1886](https://github.com/NativeScript/android/issues/1886)) ([c05e283](https://github.com/NativeScript/android/commit/c05e283823f1ddab43cefa3c9e828b3e66c97794))
* proguard builds ([#1887](https://github.com/NativeScript/android/issues/1887)) ([3ecd707](https://github.com/NativeScript/android/commit/3ecd707be4494e26050bacc8d1916d22c5dd6433))
* URLSearchParams.forEach() crash and spec compliance ([#1895](https://github.com/NativeScript/android/issues/1895)) ([3e61cef](https://github.com/NativeScript/android/commit/3e61cef4e90a7d3b27155ca38d69e6ce59dc0d2e))



# [9.0.0](https://github.com/NativeScript/android/compare/v8.9.2...v9.0.0) (2025-11-17)


### Bug Fixes

* prevent crash when jweak points to null ([#1881](https://github.com/NativeScript/android/issues/1881)) ([5cb66ee](https://github.com/NativeScript/android/commit/5cb66ee7a5b4c4febdea999d79f9fe2800018fd3))


### Features

* Ada 3.3.0 ([#1884](https://github.com/NativeScript/android/issues/1884)) ([45fb275](https://github.com/NativeScript/android/commit/45fb27594f8d80d76acf79648b010151fa8b9ed7))
* ES modules (ESM) support with conditional esm or commonjs consumption ([#1836](https://github.com/NativeScript/android/issues/1836)) ([052cb21](https://github.com/NativeScript/android/commit/052cb215f475453665c6c7d9e3dba419aa9a606a))
* http loaded es module realms + HMR DX enrichments ([#1883](https://github.com/NativeScript/android/issues/1883)) ([7782720](https://github.com/NativeScript/android/commit/7782720f50fb5db4f43af8bdca501e90475c96c0))
* queueMicrotask support ([#1868](https://github.com/NativeScript/android/issues/1868)) ([f033061](https://github.com/NativeScript/android/commit/f03306118ee178365ef16f2789a95b1f43117947))



# [8.9.0](https://github.com/NativeScript/android/compare/v8.8.6...v8.9.0) (2025-02-26)


### Bug Fixes

* inner type should net be set when companion object is defined as function ([#1831](https://github.com/NativeScript/android/issues/1831)) ([e293636](https://github.com/NativeScript/android/commit/e293636ed1e9277d608e3102b404f94539404fdf))


### Features

* Ada 3.1.1 ([3633aed](https://github.com/NativeScript/android/commit/3633aed8913c7b93757909a569bfb8ab225add13))
* ada v3 ([#1830](https://github.com/NativeScript/android/issues/1830)) ([b31fc5f](https://github.com/NativeScript/android/commit/b31fc5f7144b873981b8c7201d72baf26a6e79bc))
* NDK 27 and Support for Java 21 ([#1819](https://github.com/NativeScript/android/issues/1819)) ([bec401c](https://github.com/NativeScript/android/commit/bec401c918942443bccab4e697cea2ccb843e603))
* support 16 KB page sizes, gradle 8.5 ([#1818](https://github.com/NativeScript/android/issues/1818)) ([3423e6f](https://github.com/NativeScript/android/commit/3423e6ff05c5340f92eec46f8c8e996d78403860))


### Performance Improvements

* optimizations around generating JS classes from Metadata ([#1824](https://github.com/NativeScript/android/issues/1824)) ([f290ed2](https://github.com/NativeScript/android/commit/f290ed26da315ddefb56fa1acd212c6242ab976b))



## [8.8.6](https://github.com/NativeScript/android/compare/v8.8.5...v8.8.6) (2024-10-28)


### Bug Fixes

* `exit(0)` causes ANR due to destroyed mutex ([#1820](https://github.com/NativeScript/android/issues/1820)) ([94ddb15](https://github.com/NativeScript/android/commit/94ddb159ccf368edebce76a8aa01d141d7297b1a))
* gradle error when compileSdk or targetSdk is provided ([#1825](https://github.com/NativeScript/android/issues/1825)) ([a983931](https://github.com/NativeScript/android/commit/a983931cf5e9fcc7966a98a2f0ec4e24e040af5e))
* **URL:** allow undefined 2nd args ([#1826](https://github.com/NativeScript/android/issues/1826)) ([2bab8f5](https://github.com/NativeScript/android/commit/2bab8f5be85c8764faafef4d6374dc8cfd257613))



## [8.8.5](https://github.com/NativeScript/android/compare/v8.8.4...v8.8.5) (2024-09-30)


### Bug Fixes

* prevent metadata offset overflow into array space and convert shorts to uints before addition ([9cfc349](https://github.com/NativeScript/android/commit/9cfc3493017243948b043a51f68b7c7bcab1e6b9))



## [8.8.4](https://github.com/NativeScript/android/compare/v8.8.3...v8.8.4) (2024-09-06)


### Bug Fixes

* ensure same mtime for js and code cache to prevent loading old code caches ([#1822](https://github.com/NativeScript/android/issues/1822)) ([3d6e101](https://github.com/NativeScript/android/commit/3d6e10115227ad556e5bbe1764217716ab5bdac7))



## [8.8.3](https://github.com/NativeScript/android/compare/v8.8.2...v8.8.3) (2024-09-02)


### Bug Fixes

* generate correct metadata when overflowing signed short values ([#1821](https://github.com/NativeScript/android/issues/1821)) ([c9fac4b](https://github.com/NativeScript/android/commit/c9fac4b19a952d4df651d3d6a8b0fa9c50f7c7db))



## [8.8.2](https://github.com/NativeScript/android/compare/v8.8.1...v8.8.2) (2024-07-22)


### Bug Fixes

* config with multiple bundle ids ([#1816](https://github.com/NativeScript/android/issues/1816)) ([cdcfee2](https://github.com/NativeScript/android/commit/cdcfee266617472ac7f3ac59742b858ad093e46b))



## [8.8.1](https://github.com/NativeScript/android/compare/v8.8.0...v8.8.1) (2024-07-10)


### Features

* Ada 2.9 ([#1814](https://github.com/NativeScript/android/issues/1814)) ([91accf9](https://github.com/NativeScript/android/commit/91accf9be1caf9ad2accb80bf9aca18efe4dd75a))



# [8.8.0](https://github.com/NativeScript/android/compare/v8.7.0...v8.8.0) (2024-07-09)


### Bug Fixes

* correctly load ts_helpers.js in workers ([#1798](https://github.com/NativeScript/android/issues/1798)) ([31f8501](https://github.com/NativeScript/android/commit/31f8501bb902815cfed8e1cd123fe8b6de2cb757))


### Features

* Kotlin 2 + Gradle 8+ ([#1812](https://github.com/NativeScript/android/issues/1812)) ([d4b7164](https://github.com/NativeScript/android/commit/d4b716427934ebb4387a04842561d5b5d0e1fa3d))



# [8.7.0](https://github.com/NativeScript/android/compare/v8.7.0-rc.3...v8.7.0) (2024-04-08)



# [8.7.0-rc.3](https://github.com/NativeScript/android/compare/v8.6.2...v8.7.0-rc.3) (2024-04-08)


### Bug Fixes

* devtools namespace usage ([#1810](https://github.com/NativeScript/android/issues/1810)) ([5aaac57](https://github.com/NativeScript/android/commit/5aaac5788ff9abf1c043817e87c8e03eb61907c0))
* dts-generator.jar path ([1120a32](https://github.com/NativeScript/android/commit/1120a3258d53f83b7b4dfe7e505234e2b0d6cd2b))
* inspector and globals ([#1811](https://github.com/NativeScript/android/issues/1811)) ([79ebd18](https://github.com/NativeScript/android/commit/79ebd18f308cd86fa98784f14b5c3f5ac39d8c5f))


### Features

* bump ndk to r23c ([#1803](https://github.com/NativeScript/android/issues/1803)) ([3894959](https://github.com/NativeScript/android/commit/3894959e0b4fe31f61cfd9fa70d5e2b04a0f36ac))
* devtools element/network inspectors ([#1808](https://github.com/NativeScript/android/issues/1808)) ([1470796](https://github.com/NativeScript/android/commit/1470796dc506f0d01e94fe117119dc217ff8c909))
* migrate to faster maps and use runtime context ([#1793](https://github.com/NativeScript/android/issues/1793)) ([b248dc4](https://github.com/NativeScript/android/commit/b248dc4038d0c1a6af420447c713bc968431f97e))
* update libzip to 1.10.1 ([#1805](https://github.com/NativeScript/android/issues/1805)) ([ee2e3e0](https://github.com/NativeScript/android/commit/ee2e3e0b87caf3cff4784f1464dd51b2923c6861))
* use node module bindings like the iOS runtime ([#1795](https://github.com/NativeScript/android/issues/1795)) ([643958b](https://github.com/NativeScript/android/commit/643958b6a4c3698567edde3fd03052873b2644dc))
* **WinterCG:** URL & URLSearchParams ([#1801](https://github.com/NativeScript/android/issues/1801)) ([4f3a0d7](https://github.com/NativeScript/android/commit/4f3a0d7f2de5f899779bd0fe9081390e6c4d24b2))


### Reverts

* Version.h changes ([9faa25d](https://github.com/NativeScript/android/commit/9faa25dda197d3da4f694ea59208309bb02e529c))



## [8.6.2](https://github.com/NativeScript/android/compare/v8.6.1...v8.6.2) (2023-10-10)



## [8.6.1](https://github.com/NativeScript/android/compare/v8.6.0...v8.6.1) (2023-10-10)


### Bug Fixes

* copy drawables ([4ff92cb](https://github.com/NativeScript/android/commit/4ff92cb32a954be4c3d32c302e301cef0a4b72a6))



# [8.6.0](https://github.com/NativeScript/android/compare/v8.5.3...v8.6.0) (2023-10-06)


### Bug Fixes

* make jar files readonly prior to loading ([#1790](https://github.com/NativeScript/android/issues/1790)) ([2bcdaf0](https://github.com/NativeScript/android/commit/2bcdaf01fb850db4a982c22c2d792f9493a2a7fa))
* only use project jar files if they are linked ([d23ca94](https://github.com/NativeScript/android/commit/d23ca94ba7c660b26224c57ba6f22085aa99f95c))
* revert namespace change as to not break existing projects ([8b7b59d](https://github.com/NativeScript/android/commit/8b7b59d23d926b696bde3c1031cf3a842a24133d))


### Features

* improved error activity ui ([#1776](https://github.com/NativeScript/android/issues/1776)) ([ee3e354](https://github.com/NativeScript/android/commit/ee3e354f1bec89268daf93086aa6dd24898677b9))
* upgrade client gradle version ([c778c0d](https://github.com/NativeScript/android/commit/c778c0d238c4ba44390f786ba06ab8e51ffb2c97))

## [8.5.4](https://github.com/NativeScript/android/compare/v8.5.3...v8.5.4) (2023-09-27)


### Bug Fixes

* make jar files readonly prior to loading ([#1790](https://github.com/NativeScript/android/issues/1790)) ([14a932a](https://github.com/NativeScript/android/commit/14a932ad2d62c94f2f4e139125835da760dcdd58))


## [8.5.3](https://github.com/NativeScript/android/compare/v8.5.2...v8.5.3) (2023-09-22)


### Bug Fixes

* resolve __postFrameCallback crash on re-scheduling ([6a533ce](https://github.com/NativeScript/android/commit/6a533ce58b22b163d888c51f203be2ef3aa98347))



## [8.5.2](https://github.com/NativeScript/android/compare/v8.5.1...v8.5.2) (2023-08-31)


### Bug Fixes

* __runOnMainThread erase iterator before it can be invalidated ([e811484](https://github.com/NativeScript/android/commit/e81148409046957fceb07b14394baa5bc055286d))
* pull js stack trace from wrapped NativeScriptExceptions ([#1774](https://github.com/NativeScript/android/issues/1774)) ([52b7fa2](https://github.com/NativeScript/android/commit/52b7fa242cb4582701dcebf97aa0f6e0400bcb1a))



## [8.5.1](https://github.com/NativeScript/android/compare/v8.5.0...v8.5.1) (2023-07-24)


### Bug Fixes

* Avoid setting the same property on an ObjectTemplate twice ([9e610c8](https://github.com/NativeScript/android/commit/9e610c8b61a721c04b0a7b8f5167f5b070c5419f))
* Don't access `super` property on implementation object ([d8b8bc0](https://github.com/NativeScript/android/commit/d8b8bc02cf51de021855bb6a39ccd39ce1287304))
* Don't iterate properties in GetImplementedInterfaces ([9dfae65](https://github.com/NativeScript/android/commit/9dfae6589caad31ee50a5946e7369f12505cd955))
* intermediary fix for https://github.com/NativeScript/android/pull/1771 ([32c7abb](https://github.com/NativeScript/android/commit/32c7abb3418b20d1ac2d80c18c5e25a402937628))
* Leave context after Runtime::PrepareV8Runtime() ([cd1d285](https://github.com/NativeScript/android/commit/cd1d2850e5c28d89339a90d783db1f1623957be7))
* memory leak on accessing static interface methods ([88ce2d8](https://github.com/NativeScript/android/commit/88ce2d8b2c2ccf5568d1b95f0bf9df47179f658a))
* memory leak on saving code cache ([6d416a1](https://github.com/NativeScript/android/commit/6d416a11e5b304d8ac2bfb4c48931a22e353df72))
* Update common-runtime-tests-app ([c8db3ca](https://github.com/NativeScript/android/commit/c8db3cab6b3e3ddd41ab94adb8edac46a704cbe9))
* update legacy android version in package.json ([#1744](https://github.com/NativeScript/android/issues/1744)) ([b4ad8e5](https://github.com/NativeScript/android/commit/b4ad8e541ff211055dc5197c7e0b350b6666771f))
* Use Isolate::TryGetCurrent() ([afe026a](https://github.com/NativeScript/android/commit/afe026a29f3e9a1a5e533e4c66fd013f5f7f163c))


* Remove weak callback from __postFrameCallback cache (#1755) ([ff1b979](https://github.com/NativeScript/android/commit/ff1b97975c7fdcd6b2acfb6153ba635d4f420eff)), closes [#1755](https://github.com/NativeScript/android/issues/1755)


### Features

* add support for kotlin 1.8 ([#1765](https://github.com/NativeScript/android/issues/1765)) ([1a928e4](https://github.com/NativeScript/android/commit/1a928e47e733b1d4ba2bb83b4f541e1cac835155))


### Performance Improvements

* avoid unnecessary string copying when calling static properties of interfaces ([8b53d02](https://github.com/NativeScript/android/commit/8b53d022315d4a7fa9d617f431e0364030942d24))


### BREAKING CHANGES

* __startNDKProfiler() and __stopNDKProfiler() global
bindings no longer available.

The NDK profiler was not functional, since nothing in the build process
defined the NDK_PROFILER_ENABLED preprocessor symbol. The start and stop
functions were already no-ops.

* chore: Remove outdated comment

RunMicrotasks no longer exists, it's already been replaced in the code
with PerformMicrotaskCheckpoint.

* chore: Use unique_ptr for NewBackingStore in byte buffers

V8 doc: https://docs.google.com/document/d/1sTc_jRL87Fu175Holm5SV0kajkseGl2r8ifGY76G35k/edit

The V8 usage examples show unique_ptr here; it probably doesn't matter
much, but we don't need the backing store after creating the ArrayBuffer,
and I believe shared_ptr is slightly more overhead than unique_ptr.

For convenience, replace the manual empty deleter for direct buffers with
v8::BackingStore::EmptyDeleter.

* chore: Remove weak finalizer callback from __postFrameCallback()

Weak finalizer callbacks are going away in V8 11.x, so we have to remove
this one. Luckily, a finalizer callback is not necessary - it's never
needed to prevent the frame callback from being collected.

However, a weak callback is not necessary in the first place. We can just
clean up the cache entry after the callback is executed, since it is only
executed once.

Note that the call to erase() destructs the FrameCallbackCacheEntry
instance, making `entry` a dangling pointer, so don't use it after the
erase(). There's probably a safer way to do this, although the way that
first occurred to me (pass the key to the callback instead of the entry,
and then use std::unordered_map::extract()) is not available on
robin_hood::unordered_map.

* fix: Make sure frame callbacks are not ignored

There was a bug where __postFrameCallback() would not always cause the
callback to be called. Without initializing `removed`, sometimes it would
have a nonzero value, so the callback would be ignored.

* chore: Clear callback caches' persistent handles in destructor

Clearing the persistent handles in the destructor makes it a bit easier to
deal with the cache entry's lifetime: they are cleared whenever the entry
is removed from the cache.

We do this for both the main thread callback cache and the frame callback
cache.

Adding a destructor makes the cache entries non-movable. But the only
place where they were moved was when inserting them into the cache anyway.
We can use C++17's try_emplace() method to insert them without having to
move them.

* chore: Construct FrameCallbackCacheEntry with ID

This avoids the situation of forgetting to add an ID to the cache entry.

* chore: Improve usage of unordered_map APIs in CallbackHandlers

This fixes a few places where we can avoid double lookups:

- In RunOnMainThreadFdCallback, we already have a valid iterator, so no
  need to look up the same key again in RemoveKey (this is the only usage
  of RemoveKey, so we can remove it.) (Additionally, we probably want to
  remove the cache entry before throwing a NativeScript exception.)

- In PostFrameCallback and RemoveFrameCallback, we should not do
  contains() immediately followed by find().

* chore: Fix runtime typo

* chore: Ignore main thread and frame callback return values

We don't do anything with the return value from these callbacks, so it's
OK to ignore them and not convert them to a local handle.



# [8.5.0](https://github.com/NativeScript/android/compare/v8.4.0...v8.5.0) (2023-06-27)


### Bug Fixes

* add semicolon after console type ([32259a9](https://github.com/NativeScript/android/commit/32259a90607bdd282d855c3701c7b7c2b203439d))
* always log console messages and uncomment live sync ([c0f5514](https://github.com/NativeScript/android/commit/c0f5514686decc111d8b2e2f93c434141788f298))
* Compile as C++17 ([221a9c2](https://github.com/NativeScript/android/commit/221a9c2c3747c2698238841ea56cf4d837206c20))
* Correctly initialize context in inspector client init() ([0bc0480](https://github.com/NativeScript/android/commit/0bc0480035d01c681765a01b794b48db003be050))
* drain microtasks after devtools message ([4834a2b](https://github.com/NativeScript/android/commit/4834a2b8e3d979323753d1da265ad1faaabbd655))
* Implement console.log inspector with Runtime protocol ([2c4337b](https://github.com/NativeScript/android/commit/2c4337bf5b7c2c00bbcd5b34da1e8c08478fd37a))
* memcpy array data for non-direct java bytebuffers ([#1740](https://github.com/NativeScript/android/issues/1740)) ([1c0214a](https://github.com/NativeScript/android/commit/1c0214a4785d425dc83f9612169fad7f70a28d41))
* multi threading on MethodResolver ([bc8bc52](https://github.com/NativeScript/android/commit/bc8bc5253ff8abecf97bf98462d21fda15757a6a))
* possible infinite loop and memory leak in metadata reader ([#1749](https://github.com/NativeScript/android/issues/1749)) ([c2c8aa8](https://github.com/NativeScript/android/commit/c2c8aa8a5f81c10aee293e14af797e5d1e3fbb4c))
* Re-enable inspector code ([f357ce6](https://github.com/NativeScript/android/commit/f357ce6b9836be109ea5717ba0c09ee01a3f9876))
* refactor console.log implementation a bit ([#1741](https://github.com/NativeScript/android/issues/1741)) ([d3c52cb](https://github.com/NativeScript/android/commit/d3c52cbaae8620d1ba1ed43d61da6df6f9df0f9c))
* remove free of non-owned jni buffer ([81806b3](https://github.com/NativeScript/android/commit/81806b399f42a981a0cf54ab8a4be5712333e938))
* Remove use of DISALLOW_COPY_AND_ASSIGN macro in inspector ([6da1a6b](https://github.com/NativeScript/android/commit/6da1a6bba0d9808568e8d6ae68fb0c71c6271ff1))
* Remove use of V8InspectorPlatform ([1f2b202](https://github.com/NativeScript/android/commit/1f2b202263207de2045bafad5afedf786da788e1))
* Restore DOM and Network callback handlers ([35689a7](https://github.com/NativeScript/android/commit/35689a7462ea86a760705c949dea6f4de4192cf8))
* uncomment abifilters ([f5a5434](https://github.com/NativeScript/android/commit/f5a5434f41d764352de89133d2068b109bd3a54c))
* update js arg conversions ([0640fce](https://github.com/NativeScript/android/commit/0640fcee3bd5429a637f3811fd7f8b4dc8ddf508))
* use min sdk 17 ([2f2358c](https://github.com/NativeScript/android/commit/2f2358c0daf4c476110367432889740c18b49694))


### Features

* add console message type prefixes ([9a10e2b](https://github.com/NativeScript/android/commit/9a10e2b89410c6757bceba705a902060f37d97a1))
* initial support for __inspectorSendEvent ([233b7c3](https://github.com/NativeScript/android/commit/233b7c39c2910e01adc261c4d0d3ddc1d92ef9d6))
* native timer polyfills ([#1733](https://github.com/NativeScript/android/issues/1733)) ([3415e5c](https://github.com/NativeScript/android/commit/3415e5c515b3d73360a87f4f7aec03c44bd2c63c))
* remove old WeakRef polyfill ([97d7465](https://github.com/NativeScript/android/commit/97d7465ca46df7240c4887fffb3167e469179a7a))
* update all archs to use v8 10.3.22 ([a68b057](https://github.com/NativeScript/android/commit/a68b057da208338a83a620e64c0f4fecd90cff59))
* use v8 static ([ee8a521](https://github.com/NativeScript/android/commit/ee8a5213a54d40046993ee61ac652842ccacfbe4))


### Performance Improvements

* refactor arrays marshaling ([84e7ddb](https://github.com/NativeScript/android/commit/84e7ddbe7fd503a3a5f11eed55246138068ca28f))
* remove instantiations and cache runtime in isolate ([f23c1bb](https://github.com/NativeScript/android/commit/f23c1bb5b61c2fcaf7c6961450055bfd4fa4d385))
* update old args converter with array marshaling optimizations and use this converter again tempporarily ([b5218c9](https://github.com/NativeScript/android/commit/b5218c9f5dce1e7c603887f4c9b65f3bd5284aa8))
* use vector pointers for passing parsed method signatures ([aa623b7](https://github.com/NativeScript/android/commit/aa623b795ef38fb023cdef60d15641b8d8bf0338))



# [8.4.0](https://github.com/NativeScript/android/compare/v8.3.0...v8.4.0) (2022-11-30)


### Bug Fixes

* don't assert for sub projects ([b5efdbc](https://github.com/NativeScript/android/commit/b5efdbc5ea11a7f5c73703ddae7485c4782bd8d7))
* handle missing child classes when querying native classes ([#1718](https://github.com/NativeScript/android/issues/1718)) ([c238166](https://github.com/NativeScript/android/commit/c238166af3ce5205b65f2d79a23cfb963c3d60f9))
* JvmField annotated fields ([#1726](https://github.com/NativeScript/android/issues/1726)) ([59da1cb](https://github.com/NativeScript/android/commit/59da1cbc8db888833fc24ea207b7d2f9195985b8)), closes [#1604](https://github.com/NativeScript/android/issues/1604)
* JvmName annotation & Kotlin building from App Resources ([1ba30be](https://github.com/NativeScript/android/commit/1ba30becfed7ba775412d722912a5e4db8c51e51)), closes [#1682](https://github.com/NativeScript/android/issues/1682)
* null data ([3b4a56d](https://github.com/NativeScript/android/commit/3b4a56df86f36a7738cc0089195d20239ce67273))
* RunOnMainThreadCallback & PostFrameCallback ([#1721](https://github.com/NativeScript/android/issues/1721)) ([1ccd033](https://github.com/NativeScript/android/commit/1ccd033194d498b7614f16cc5d9cdcfb6a414f44))
* typed array handling ([#1738](https://github.com/NativeScript/android/issues/1738)) ([00509ee](https://github.com/NativeScript/android/commit/00509eec6b929353a313530932f00757a3ccadb6))
* typedarray & raf ([#1729](https://github.com/NativeScript/android/issues/1729)) ([796b9b1](https://github.com/NativeScript/android/commit/796b9b1fbba1e4cc81cb2098035ea38b3620a983))


### Features

* add class name to native objects ([#1723](https://github.com/NativeScript/android/issues/1723)) ([0c601ae](https://github.com/NativeScript/android/commit/0c601ae4680dcb6bea95f3292f6b0c3b9c1baeb1))
* settings.gradle plugin ([#1731](https://github.com/NativeScript/android/issues/1731)) ([1759ecd](https://github.com/NativeScript/android/commit/1759ecd4071ccbeb60ea129af46e7f019c7523fe))
* upgrade libzip to 1.9.2 ([#1724](https://github.com/NativeScript/android/issues/1724)) ([1dfd38f](https://github.com/NativeScript/android/commit/1dfd38ff0ea3a98b6d35f6f7c53f10ac1a788770))



# [8.3.0](https://github.com/NativeScript/android/compare/v8.2.4...v8.3.0) (2022-07-14)


### Bug Fixes

* apply before-plugins before checking versions ([0df7362](https://github.com/NativeScript/android/commit/0df73625b72adb2fd654091f74e527dd61e3029b))
* Set package version before preReleaseBuild ([12acd7f](https://github.com/NativeScript/android/commit/12acd7f3c1a265c0d8cddef8cb936825d2af7877))


### Features

* runOnMain, postFrameCallback & removeFrameCallback ([#1713](https://github.com/NativeScript/android/issues/1713)) ([bdd0313](https://github.com/NativeScript/android/commit/bdd031317c15d5e7eaa0dfeab2ef599b4eeddc4c))



## [8.2.3](https://github.com/NativeScript/android/compare/v8.2.2...v8.2.3) (2022-06-01)


### Bug Fixes

* direct boot should not crash/ANR ([d2b18d7](https://github.com/NativeScript/android/commit/d2b18d7a8e23af6b27a8e2281e43bf72d715af66))



## [8.2.2](https://github.com/NativeScript/android/compare/v8.2.1...v8.2.2) (2022-03-09)


### Bug Fixes

* app freezing on splash screen ([a61d3c1](https://github.com/NativeScript/android/commit/a61d3c1932ca11b67c88bc1b9a0eb97c9847ee19))



## [8.2.1](https://github.com/NativeScript/android/compare/v8.2.0...v8.2.1) (2022-03-08)


### Bug Fixes

* add back gradle key in package json for the time being ([af925d5](https://github.com/NativeScript/android/commit/af925d50990820c9ca92a9a1a869518dbfd43fad))



# [8.2.0](https://github.com/NativeScript/android/compare/v7.0.1...v8.2.0) (2022-03-08)


### Bug Fixes

* **chrome-devtools:** Elements tab ([e935a61](https://github.com/NativeScript/android/commit/e935a61de5043ae2febd76b34963bcaba7049791)), closes [#1641](https://github.com/NativeScript/android/issues/1641) [#1640](https://github.com/NativeScript/android/issues/1640)
* ensure buildMetadata is done before R8  ([01ad92e](https://github.com/NativeScript/android/commit/01ad92e53d6fcd6448b89004e1d49a66dd2b3254))
* js -> buffer handling ([b49801c](https://github.com/NativeScript/android/commit/b49801cb7df3acd65ecb0a7e688afe2a25be908e))
* load `before-plugins.gradle` in build.gradle to allow to override `androidBuildToolsVersion` and other vars ([d926dd4](https://github.com/NativeScript/android/commit/d926dd4340539ee9223ab9090ab20dd3c253af2a))
* loop ([95ba9f5](https://github.com/NativeScript/android/commit/95ba9f5bd382cbffef2469fca632b69729c5837c))
* material lib as debugImplementation ([c6946fe](https://github.com/NativeScript/android/commit/c6946fe6633ebb851fec35c19c2a64632628396e))
* pending intent api31 flags ([d8781fd](https://github.com/NativeScript/android/commit/d8781fdcbffcf44d49d2df1055421eeecf8316ea))
* update to jsparser ([ea1517c](https://github.com/NativeScript/android/commit/ea1517cbcd3b62037440c42fdcedf54eb2bee035))
* **workers:** invalidate cached isolates on dispose ([#1704](https://github.com/NativeScript/android/issues/1704)) ([67e9daf](https://github.com/NativeScript/android/commit/67e9daf709722b608ef1fb6110d5b708f1819c41))


### Features

* commonGradleProperties ([77585ad](https://github.com/NativeScript/android/commit/77585ad58cceba74d8df69e5838b9f80dc947b49))
* expose `PerformMicrotaskCheckpoint` ([4b58570](https://github.com/NativeScript/android/commit/4b58570fa3c43fc0a0ab73790030a414412f7c19))
* log used androidX lib versions ([#1651](https://github.com/NativeScript/android/issues/1651)) ([528c46f](https://github.com/NativeScript/android/commit/528c46f99dd00859ba38c2671b7a5372d34f6a63))
* make console.time use 3 decimals ([7d9f90b](https://github.com/NativeScript/android/commit/7d9f90bd6c45c9f1fd94904e6b17dd028fff1a11))
* support passing typedArrays as nio buffers ([38230e5](https://github.com/NativeScript/android/commit/38230e5b282cf5ad04d3d655cf0671bc7e576a19))
* working gradle7 ([501f884](https://github.com/NativeScript/android/commit/501f884120d6a884a4e2bb6d4d60312aa7efacff))



7.0.1
==

- [Gradle not respecting kotlinVersion (#1642)](https://github.com/NativeScript/android-runtime/pull/1642)
- [--debug-brk crashing android runtime (#1641)](https://github.com/NativeScript/android-runtime/pull/1641)


7.0.0
==

## Bug Fixes

- [appPath & appResourcePath now passed in (#1635)](https://github.com/NativeScript/android-runtime/pull/1635)
- [Kotlin extension overwriting metadata & metadata duplication (#1633)](https://github.com/NativeScript/android-runtime/pull/1633)
- [Update gradle & kotlin dependancies (#1629)](https://github.com/NativeScript/android-runtime/pull/1629)


6.5.3
==
- [Java 8 compatibility when build with Java 9 (#1625)](https://github.com/NativeScript/android-runtime/pull/1625)
- [metadata crash on startup with Local Notification plugin (#1621)](https://github.com/NativeScript/android-runtime/pull/1621)


6.5.1
==

## Bug Fixes

- [Cleanup of warnings / possible not checked nullpointers (#1610)](https://github.com/NativeScript/android-runtime/pull/1610)

- [[metadata] not rebuilding on json api usage change (#1589)](https://github.com/NativeScript/android-runtime/issues/1589)


6.5.0
==

### No changes

6.4.1
==

## What's New

- [[FR] Customize metadata generation to avoid adding unnecessary unused JS wrappers (#1485)](https://github.com/NativeScript/android-runtime/issues/1485)
- [Provide verbose metadata filtering output (#1583)](https://github.com/NativeScript/android-runtime/issues/1583)
- [Upgrade v8 to 8.0.426.16 (#1579)](https://github.com/NativeScript/android-runtime/issues/1579)
- [Upgrade android gradle plugin to the latest 3.5.3 version (#1564)](https://github.com/NativeScript/android-runtime/issues/1564)

## Bug Fixes

- [Using Android KTX is causing NativeScript app to crash (#1571)](https://github.com/NativeScript/android-runtime/issues/1571)
- [SBG generating conflicting class definitions (#1569)](https://github.com/NativeScript/android-runtime/issues/1569)
- [WebAssembly won't initialize without the debugger (#1558)](https://github.com/NativeScript/android-runtime/issues/1558)
- [Clean up allocations from finalized object links (#1566)](https://github.com/NativeScript/android-runtime/pull/1566)
- [Fix Kotlin Object issue (#1562)](https://github.com/NativeScript/android-runtime/pull/1562)

6.3.1
==

## Bug Fixes

- [Kotlin enum values not visible at runtime (#1560)](https://github.com/NativeScript/android-runtime/issues/1560)
- [Code cache breaks HMR (#1554)](https://github.com/NativeScript/android-runtime/issues/1554)
- [Worker memory leak in android (#1550)](https://github.com/NativeScript/android-runtime/issues/1550)

6.3.0
==

## What's New

- [Upgrade v8 to 7.8.279.19 (#1526)](https://github.com/NativeScript/android-runtime/issues/1526)
- [Restrict Kotlin internal modifier from metadata (#1551)](https://github.com/NativeScript/android-runtime/pull/1551)
- [Restrict Kotlin properties with non-public type (#1552)](https://github.com/NativeScript/android-runtime/issues/1552)

## Bug Fixes

- [Android 9: signal 11 (SIGSEGV), code 1 (SEGV_MAPERR) in libNativeScript.so (#1413)](https://github.com/NativeScript/android-runtime/issues/1413)

6.2.0
==

## What's New
 - [Add Kotlin extension functions support (#1515)](https://github.com/NativeScript/android-runtime/issues/1515)
 - [update dts generator to the latest version (#1506)](https://github.com/NativeScript/android-runtime/pull/1506)
 - [Unify exceptions information in try/catch and __onUncaughtError (#1445)](https://github.com/NativeScript/android-runtime/issues/1445)
 - [Interop between JS Objects and JSONObjects (#1500)](https://github.com/NativeScript/android-runtime/issues/1500)
 - [Collect build analytics (#1501)](https://github.com/NativeScript/android-runtime/issues/1501)
 - [expose the NDK revision used to build the V8 and the Runtime (#1498)](https://github.com/NativeScript/android-runtime/pull/1498)
 - [Upgrade android gradle plugin to the latest 3.5.1 version (#1502)](https://github.com/NativeScript/android-runtime/issues/1502)
 - [support snapshot libs out of the box (#1496)](https://github.com/NativeScript/android-runtime/pull/1496)
 - [Upgrade v8 to 7.7.299.11 (#1478)](https://github.com/NativeScript/android-runtime/issues/1478)

## Bug Fixes
 - [Console.log in worker makes chrome debugging crash (#1511)](https://github.com/NativeScript/android-runtime/issues/1511)
 - [fix searching for merge assets folder on windows (#1503)](https://github.com/NativeScript/android-runtime/pull/1503)
 - [Background job with WorkManager (#1488)](https://github.com/NativeScript/android-runtime/issues/1488)
 - [Deprecated API used in the ErrorActivity is crashing the app (when latest support library is used) (#1494)](https://github.com/NativeScript/android-runtime/issues/1494)

6.1.2
==

## Bug Fixes

- [UI freezes with tns-android 6.1.0 (Android only) (#1479)](https://github.com/NativeScript/android-runtime/issues/1479)

6.1.1
==

## Bug Fixes

- [When using kotlin sometimes the metadata is not existing in the result apk (#1476)](https://github.com/NativeScript/android-runtime/issues/1476)


6.1.0
==

## What's New
 - [Runtime Binding Generator depends on deprecated APIs #1441)](https://github.com/NativeScript/android-runtime/issues/1441)
 - [The runtime depends on accessing a hidden value field (#1458)](https://github.com/NativeScript/android-runtime/issues/1458)
 - [Upgrade v8 to 7.6.303.28 (#1439)](https://github.com/NativeScript/android-runtime/issues/1439)
 - [Unify JS stack trace when exception is thrown #1443](https://github.com/NativeScript/android-runtime/issues/1443)
 - [Update androidSdk, targetSdk and build tools to 29 (#1452)](https://github.com/NativeScript/android-runtime/issues/1452)
 - [Upgrade android gradle plugin to the latest 3.5.0 version (#1456)](https://github.com/NativeScript/android-runtime/issues/1456)
 - [Add initial Kotlin support (#1459)](https://github.com/NativeScript/android-runtime/issues/1459)
 - [Add support for user defined gradle.properties (#1463)](https://github.com/NativeScript/android-runtime/issues/1463)


## Bug Fixes

 - [SIGSEGV in libNativeScript.so on callback from java with console.log when displaying an object. #1366](https://github.com/NativeScript/android-runtime/issues/1366)

6.0.2
==

## What's New

 - [Include x86_64 architecture](https://github.com/NativeScript/android-runtime/issues/1419)

6.0.1
==

## Bug Fixes

- [Arabic and Kurdish characters show as gibberish in console.log() (#1302)](https://github.com/NativeScript/android-runtime/issues/1302)
- [IntentService extending fails at runtime when service is started (#1426)](https://github.com/NativeScript/android-runtime/issues/1426)
- [SBG may fail when parsing big JS files (#1430)](https://github.com/NativeScript/android-runtime/issues/1430)
- [Upgrade android gradle plugin to the latest 3.4.2 version (#1425)](https://github.com/NativeScript/android-runtime/issues/1425)


6.0.0
==

## Breaking Changes

- Exception information in onDiscarderError and onUnhandledError is changed so that `message` contains the exception message and `stackTrace` contains only the stackTrace. In the previous implementation `stackTrace` contained some additional details (including the exception message) and the `message` was something like:

    ```
    The application crashed because of an uncaught exception. You can look at "stackTrace" or "nativeException" for more detailed information about the exception.
    ```

- [The built-in `JSON.stringify` method is used for cross workers communication](https://github.com/NativeScript/android-runtime/issues/1408). Circular object references are no longer supported and attempting to send such object will throw an exception.


## What's New

- [Use the built-in JSON.stringify for cross workers communication (#1411)](https://github.com/NativeScript/android-runtime/pull/1411)
- [Enable AndroidX and Jetifier(#1370)](https://github.com/NativeScript/android-runtime/issues/1370)
- [Upgrade v8 to 7.5.288.22(#1387)](https://github.com/NativeScript/android-runtime/issues/1387)
- [Upgrade android gradle plugin to the latest 3.4.1 version(#1390)](https://github.com/NativeScript/android-runtime/issues/1390)
- [Remove printStackTrace method calls from the source code(#1359)](https://github.com/NativeScript/android-runtime/issues/1359)

## Bug Fixes

- [Improve package.json parsing in SBG (#1407)](https://github.com/NativeScript/android-runtime/pull/1407)
- [Improve error message in SBG class parsing (#1401)](https://github.com/NativeScript/android-runtime/pull/1401)
- [java.lang.NullPointerException in Metadata generator(#13795)](https://github.com/NativeScript/android-runtime/issues/1379)
- [Buffer() is deprecated(#1392)](https://github.com/NativeScript/android-runtime/pull/1392)
- [Warnings when building android(#1396)](https://github.com/NativeScript/android-runtime/issues/1396)
- [No JS stack on discardedError and unhandledError(#1354)](https://github.com/NativeScript/android-runtime/issues/1354)


5.4.0
==

## What's New

- [Upgrade v8 to 7.4.288.25(#1356)](https://github.com/NativeScript/android-runtime/issues/1356)
- [Upgrade the android gradle plugin to the latest 3.4.0 version(#1360)](https://github.com/NativeScript/android-runtime/issues/1360)
- [Enable V8 symbols using from application's package.json file(#1368)](https://github.com/NativeScript/android-runtime/issues/1368)

## Bug Fixes

- [HashMaps improvements - fix for "Attempt to use cleared object reference"(#1345)](https://github.com/NativeScript/android-runtime/issues/1345)
- [Unable to start Service when the application process is killed by the OS(#1347)](https://github.com/NativeScript/android-runtime/pull/1347)
- [gradlew not compatible with sh(#1349)](https://github.com/NativeScript/android-runtime/issues/1349)
- [Memory leak in global.postMessage(#1358)](https://github.com/NativeScript/android-runtime/issues/1358)
- [memory leak java <-> javascript when java returns [] array(#1363)](https://github.com/NativeScript/android-runtime/issues/1363)
- [Bug when reifying some generic classes in the SBG(#1372)](https://github.com/NativeScript/android-runtime/issues/1372)
- [Extending an Android service fails if `onCreate` hasn't been overridden()](https://github.com/NativeScript/android-runtime/issues/1373)

5.3.1
==
## Bug Fixes
 - [5.3 build failing (Android) (#1329)](https://github.com/NativeScript/android-runtime/issues/1329)
 - [fix(build): Correct dependencies of `cleanupAllJars` gradle task (#1338)](https://github.com/NativeScript/android-runtime/pull/1338)

5.3.0
==

## What's New
 - [Upgrade v8 to 7.3.492.25(#1301)](https://github.com/NativeScript/android-runtime/issues/1301)
 - [Upgrade the android gradle plugin to the latest 3.3.2 version(#1304)](https://github.com/NativeScript/android-runtime/issues/1304)
 - [Fail SBG when there's no sbg-bindings.txt file generated(#1286)](https://github.com/NativeScript/android-runtime/issues/1286)
 - [Enable arm64-v8 in app.gradle(#1284)](https://github.com/NativeScript/android-runtime/issues/1284)
 - [Support external buildscript configurations(#1279)](https://github.com/NativeScript/android-runtime/issues/1279)
 - [Refactor SBG to support generics and proper handling of overridable methods(#1322)](https://github.com/NativeScript/android-runtime/issues/1322)

## Bug Fixes
 - [The minSdk version should not be declared in the android manifest file(#1316)](https://github.com/NativeScript/android-runtime/issues/1316)
 - ["Unable to resolve dependency" error when runtime is not build (#1309)](https://github.com/NativeScript/android-runtime/issues/1309)
 - [App crashes after tns debug android --debug-brk and trying to debug with "Step into/over"(#892)](https://github.com/NativeScript/android-runtime/issues/892)
 - [Unable to call plugin's native code if application has been build before adding the plugin(#1293)](https://github.com/NativeScript/android-runtime/issues/1293)
 - [Android build fails when tns-core-modules is updated(#1257)](https://github.com/NativeScript/android-runtime/issues/1257)
 - [Generate better code(#689)](https://github.com/NativeScript/android-runtime/issues/689)

5.2.1
==

## Bug Fixes
 - [Breakpoint stop to hit when you have two open tabs and close one(#1247)](https://github.com/NativeScript/android-runtime/issues/1247)

5.2.0
==

## What's New
 - [Upgrade v8 to 7.1.302.32(#1237)](https://github.com/NativeScript/android-runtime/issues/1237)
 - [Add OnDiscardedError handler(#1245)](https://github.com/NativeScript/android-runtime/issues/1245)
 - [Upgrade the android gradle plugin to the latest 3.3.1 version(#1251)](https://github.com/NativeScript/android-runtime/issues/1251)
 - [Add android X support(#1226)](https://github.com/NativeScript/android-runtime/issues/1226)
 - [Provide a JS helper function on the global object to release the native object wrapped by a JS instance(#1254)](https://github.com/NativeScript/android-runtime/issues/1254)

## Bug Fixes

 - [ClassNotFound exception when calling nested static class with correct argument(#1195)](https://github.com/NativeScript/android-runtime/issues/1195)
 - [If you refresh or close the chrome dev tools window an error will be log in the console (#1202)](https://github.com/NativeScript/android-runtime/issues/1202)
 - [Debug on Android fails when stopped on breakpoint and change in .xml/.css/.html is applied(#1243)](https://github.com/NativeScript/android-runtime/issues/1243)
 - [Upgrade V8 to v7 to fix unstable sort() method(#1176)](https://github.com/NativeScript/android-runtime/issues/1176)
 - [CodeCache option is broken since Android Runtime 4.1.0(#1235)](https://github.com/NativeScript/android-runtime/issues/1235)
 - [Snapshots with ABI splits do not work since Android Runtime 4.1.0(#1234)](https://github.com/NativeScript/android-runtime/issues/1234)

5.1.0
==

## What's New
 - [Add a setting to wrap calls to CallJSMethod in try catch(#1223)](https://github.com/NativeScript/android-runtime/issues/1223)
 - [Support for abstract interface with static methods(#1157)](https://github.com/NativeScript/android-runtime/issues/1157)
 - [Use gradle plugin 3.2.1 instead of 3.2.0(#1209)](https://github.com/NativeScript/android-runtime/pull/1209)
 - [Add a concrete exception when the runtime cannot be found(#1201)](https://github.com/NativeScript/android-runtime/pull/1201)

## Bug Fixes

 - [__extends not working as expected for non native inheritance(#1181)](https://github.com/NativeScript/android-runtime/issues/1181)

5.0.0
==

## What's New
 - [Upgrade v8 to 6.9.427.23(#1168)](https://github.com/NativeScript/android-runtime/issues/1168)
 - [Added support for before-plugins.gradle file applied before plugin(#1183)](https://github.com/NativeScript/android-runtime/pull/1185)
 - [Make JSParser in SBG fail the build when failing(#1152)](https://github.com/NativeScript/android-runtime/issues/1152)
 - [Generate interface names list in SBG in parallel(#1132)](https://github.com/NativeScript/android-runtime/issues/1132)
 - [Upgrade android gradle plugin to 3.2.0(#1147)](https://github.com/NativeScript/android-runtime/issues/1147)

## Bug Fixes

 - [Static Binding Generator fails if class has static properties that are used within the class(#1160)](https://github.com/NativeScript/android-runtime/issues/1160)
 - [Fixing NoClassDefFoundError when using older API(#1164)](https://github.com/NativeScript/android-runtime/pull/1164)

4.2.0
==

## What's New
 - [Upgrade v8 to 6.7.288.46(#1130)](https://github.com/NativeScript/android-runtime/issues/1130)
 - [Static binding generator now uses bundled npm packages(#1096)](https://github.com/NativeScript/android-runtime/issues/1096)
 - [Add gradle dependencies versions in package.json(#1102)](https://github.com/NativeScript/android-runtime/issues/1102)
 - [Introduce a setting for auto catching exceptions when calling JS method native(#1119)](https://github.com/NativeScript/android-runtime/issues/1119)
 - [Make livesync work entirely through named sockets(#932)](https://github.com/NativeScript/android-runtime/issues/932)

## Bug Fixes

 - [Unable to increase minSdk version by modifying AndroidManifest.xml(#1104)](https://github.com/NativeScript/android-runtime/issues/1104)
 - [UTF8 symbols in inspector protocol are not properly encoded(#1116)](https://github.com/NativeScript/android-runtime/issues/1116)
 - [ChromeDevTools: If you close the socket the app will crash on the device/emulator(#1122)](https://github.com/NativeScript/android-runtime/issues/1122)
 - [App tries to write in /data/local/tmp(#828)](https://github.com/NativeScript/android-runtime/issues/828)
 - [Rewrite livesync implementation(#929)](https://github.com/NativeScript/android-runtime/pull/929)

4.1.3
==

## Bug Fixes

 - Use google repository as primary gradle repository

4.1.2
==

## Bug Fixes

 - [Webview Crash With Android 8.1.0 / Chromium 67.0.3396.68 (#1075)](https://github.com/NativeScript/android-runtime/issues/1075)

4.1.1
==

## What's New

 - [Add support for java.nio.HeapByteBuffer to ArrayBuffer conversion(#1060)](https://github.com/NativeScript/android-runtime/issues/1060)
 - [Upgrade Gradle version (wrapper and plugin) to latest(#1054)](https://github.com/NativeScript/android-runtime/issues/1054)
 - [Accessing Native Packages starting with 'in'(#1046)](https://github.com/NativeScript/android-runtime/issues/1046)
 - [tns-android 4.0.1: undefined objects are dumped with console.log making the log unreadable(#1026)](https://github.com/NativeScript/android-runtime/issues/1026)
 - [Support new gradle dependency configuration(#993)](https://github.com/NativeScript/android-runtime/issues/993)
 - [new Date() does not work as expected after time zone change(#961)](https://github.com/NativeScript/android-runtime/issues/961)
 - [Update V8 to latest stable version(#808)](https://github.com/NativeScript/android-runtime/issues/808)
 - [Checking if java class implements java interface(#739)](https://github.com/NativeScript/android-runtime/issues/739)
 - [How to disable console.logs in release builds(#1024)](https://github.com/NativeScript/android-runtime/issues/1024)

## Bug Fixes

 - [Calling java method with incorrect params crashes with a JNI exception (#844)](https://github.com/NativeScript/android-runtime/issues/844)
 - [Chrome DevTools: App crashes after adding new view element(#1051)](https://github.com/NativeScript/android-runtime/issues/1051)
 - [Extraneous classes generated by SBG are not cleaned on rebuild(#904)](https://github.com/NativeScript/android-runtime/issues/904)
 - [Source files have different roots, while using debug command(896)](https://github.com/NativeScript/android-runtime/issues/896)

4.0.1
==

## Bug Fixes

 - [App crash on startup on Android 4.4](https://github.com/NativeScript/android-runtime/issues/999)

4.0.0
==

## Breaking Changes

 - [Rewrite the build script routine to no longer use flavors as the primary mechanism to apply nativescript plugin Android configurations (#890)](https://github.com/NativeScript/android-runtime/issues/890) - **If you see the `All flavors must now belong to a named flavor dimension.` build error, ensure that you are using the latest CLI. Plugins will be built implicitly by the CLI, version 4.0.0-rc or newer.**
 - [Application package outputs are now located at `platforms/android/app/build/outputs/<build-type>/<flavor - if any>/app-<build-type>.apk` (#938)](https://github.com/NativeScript/android-runtime/issues/938)

## What's New

 - [Respect `.jar` and `.aar` libraries from `App_Resources/Android/libs` (#899)](https://github.com/NativeScript/android-runtime/issues/899)
 - [Add user-defined Android project files - `.java`, resources, assets in `App_Resources/Android` (#700)](https://github.com/NativeScript/android-runtime/issues/700) - **Enabled after updating the App_Resources/Android subdirectory structure. Use `tns resources update android` with CLI 4.0.0-rc or newer.**
 - [Console API improvements - file name, line, column support in Chrome DevTools; Objects are expanded to JSON representations (#894) (#884)](https://github.com/NativeScript/android-runtime/pull/894) - **Replaces the console API in the `tns-core-modules`.**
 - [Update Gradle to 4.1 and Android plugin for Gradle to 3.0.1 (#938)](https://github.com/NativeScript/android-runtime/issues/938)

## Bug Fixes

 - [fix: static binding generator creating wrong files, when two extended classes have the same name (#692)](https://github.com/NativeScript/android-runtime/issues/692)

3.4.2
==

## Bug Fixes

 - [fix include gradle flavor generation for plugins with incomplete include.gradle scripts (#937)](https://github.com/NativeScript/android-runtime/pull/937)

3.4.1
==

## Bug Fixes

 - [Want help to access webview document height and cookies (#5243)](https://github.com/NativeScript/NativeScript/issues/5243)
 - [Question about plugin using native lib NS 3.4 (#5254)](https://github.com/NativeScript/NativeScript/issues/5254)

3.4.0
==

## What's New

 - [Android Studio Integration (#876)](https://github.com/NativeScript/android-runtime/issues/876)

## Bug Fixes

 - [Faulty Java class name when extending a class inside a file containing dots (#761)](https://github.com/NativeScript/android-runtime/issues/761)

3.3.1
==

## Bug Fixes

 - [app.gradle applies before other plugin gradle scripts (#878)](https://github.com/NativeScript/android-runtime/issues/878)

3.3.0
==

## Bug Fixes

 - [Provide better error message while parsing js files (#833)](https://github.com/NativeScript/android-runtime/issues/833)
 - [Improve JavaScript Metadata generation (#832)](https://github.com/NativeScript/android-runtime/issues/832)
 - [Improve Error handling incorrectly implementing Java interface (#836)](https://github.com/NativeScript/android-runtime/issues/836)

3.2.0
==

## Bug Fixes

 - [Static binding generator fails when using Webpack + Workers (#778)](https://github.com/NativeScript/android-runtime/issues/778)

3.1.1
==

## Bug Fixes
 - [APKS with ABI split crash on start up (#785)](https://github.com/NativeScript/android-runtime/issues/785)

3.1.0
==

## What's New
 - [Chrome DevTools Elements Tab Support (#746)](https://github.com/NativeScript/android-runtime/issues/746)

3.0.1
==

## Bug Fixes

 - [--debug-brk flag not working (#2741)](https://github.com/NativeScript/nativescript-cli/issues/2741)
 - [Clean app between different versions of application package. Ensure Android 6's AutoBackup feature doesn't restore files for NS apps](https://github.com/NativeScript/android-runtime/pull/771#issue-232247925)

3.0.0
==

## What's New

 - [Chrome DevTools Network Domain (#715)](https://github.com/NativeScript/android-runtime/issues/715)
 - [Chrome DevTools Scope Tab (#713)](https://github.com/NativeScript/android-runtime/issues/713)
 - [Enabling java source code or direct dex generation #663)](https://github.com/NativeScript/android-runtime/issues/663)
 - [Improve Gradle incremental build (#562)](https://github.com/NativeScript/android-runtime/issues/562)


## Bug Fixes

 - [Javascript array not marshalling to Java long[] properly  (#696)](https://github.com/NativeScript/android-runtime/issues/696)

2.5.0-RC
==

## What's New

 - [Error when running on real android device (#628)](https://github.com/NativeScript/android-runtime/issues/628)
 - [Updating v8 to 5.4/5.5 #631)](https://github.com/NativeScript/android-runtime/issues/631)

## Bug Fixes

 - [Can't use npm packages ending with ".js" (#666)](https://github.com/NativeScript/android-runtime/issues/666)
 - [Static binding generator crash build-time: clazz is null causes app to crash (#665)](https://github.com/NativeScript/android-runtime/issues/665)
 - [Decorators aren't respected when extending classes with TypeScript 2.1.4+   (#651)](https://github.com/NativeScript/android-runtime/issues/651)
 - [Samples SDK app crashes (#632)](https://github.com/NativeScript/android-runtime/issues/632)
 - [Missing stack trace on worker errors (#629)](https://github.com/NativeScript/android-runtime/issues/629)
 - [Classes using fields from compileSdk > Platform Sdk on device cause crash when extended in TS (#626)](https://github.com/NativeScript/android-runtime/issues/626)
 - [A failure building in debug and release in series (#649)](https://github.com/NativeScript/android-runtime/issues/649)

2.4.0
==

## What's New

 - [Update the V8 JavaScript Engine to 5.2.361 (97% ES6 support)](http://v8project.blogspot.bg/2016/06/release-52.html)
 - [[Experimental] Generate typings for android.jar and android support libs (--androidTypings) (#605)](https://github.com/NativeScript/android-runtime/pull/605)
 - [[Experimental] Multithreading support enabled with Web Workers API (#532)](https://github.com/NativeScript/android-runtime/issues/532)
 - [Enable enableProguardInReleaseBuilds in build.gradle (#567)](https://github.com/NativeScript/android-runtime/issues/567)
 - [Optimized default apk size (#529)](https://github.com/NativeScript/android-runtime/issues/529)
 - [Improved debug Error Activity (#293)](https://github.com/NativeScript/android-runtime/issues/293)

## Bug Fixes

 - [Build for armv7 and x86 only by default (#614)](https://github.com/NativeScript/android-runtime/issues/614)
 - [Make javascript parsing during build incremental (#572)](https://github.com/NativeScript/android-runtime/issues/572)
 - [App won't launch on Android 22 device (#592)](https://github.com/NativeScript/android-runtime/issues/592)
 - [Metadata isn't created for generated dex files (#552)](https://github.com/NativeScript/android-runtime/issues/552)
 - [App doesn't load with the new custom Application\Activity support (#546)](https://github.com/NativeScript/android-runtime/issues/546)

## Performance

 - [Enable enableProguardInReleaseBuilds in build.gradle (#567)](https://github.com/NativeScript/android-runtime/issues/567)
 - [Optimize default apk size  (#529)](https://github.com/NativeScript/android-runtime/issues/529)

2.3.0
==

## What's New

 - [Extend is not working as previous versions in all cases. (#514)](https://github.com/NativeScript/android-runtime/issues/514)
 - [JS: Binding: Run-time error occured in file: undefined at line: undefined and column: undefined (#443)](https://github.com/NativeScript/android-runtime/issues/443)

## Bug Fixes

 - [Crash when invoking a second (different) signature of an overloaded method (meta generator cache?) (#555)](https://github.com/NativeScript/android-runtime/issues/555)
 - [App crashes when set undefined to reference type field (#306)](https://github.com/NativeScript/android-runtime/issues/306)

2.2.0
==

## What's New

 - [Classes can implement multiple interfaces (#501)](https://github.com/NativeScript/android-runtime/pull/501)

## Performance

 - [Update gradle wrapper version to 2.10, and gradle plugin to 2.1.2 (#516)](https://github.com/NativeScript/android-runtime/pull/516)

2.1
==

## What's New

 - [Implement custom gradle clean (#459)](https://github.com/NativeScript/android-runtime/issues/459)

## Bug Fixes

 - [App crash (#476)](https://github.com/NativeScript/android-runtime/issues/476)
 - [The static binding generator should clean redundant files (#467)](https://github.com/NativeScript/android-runtime/issues/467)
 - [Android builds fail on nativescript 2.0  (#460)](https://github.com/NativeScript/android-runtime/issues/460)
 - [Need to add a Gradle Android.defaultConfig (#454)](https://github.com/NativeScript/android-runtime/issues/454)

## Performance

 - [Initial builds of ng2 apps are slow (#436)](https://github.com/NativeScript/android-runtime/issues/436)

2.0.0
==

## What's New

 - [Android N early developer preview (#378)](https://github.com/NativeScript/android-runtime/issues/378)
 - [[Proposal] Static binding generator specification. (#363)](https://github.com/NativeScript/android-runtime/issues/363)
 - [Android Runtime Support for older Android versions (#357)](https://github.com/NativeScript/android-runtime/issues/357)
 - [Data Marshalling: Support for typed arrays (#65)](https://github.com/NativeScript/android-runtime/issues/65)
 - [Support Android Widgets](https://github.com/NativeScript/android-runtime/issues/69)
 - [Add support for caching already compiled JS code](https://github.com/NativeScript/android-runtime/issues/257)
 - [Additional Intents Crashes app](https://github.com/NativeScript/android-runtime/issues/218)
 - [Enable Multidex support](https://github.com/NativeScript/android-runtime/issues/344)

## Bug Fixes

 - [Wrong object lifecycle management (#382)](https://github.com/NativeScript/android-runtime/issues/382)
 - [CLI can easily fail and blow project up on windows when you have multiple plugins. (#369)](https://github.com/NativeScript/android-runtime/issues/369)
 - [Provide method implementations for partially implemented interfaces. (#259)](https://github.com/NativeScript/android-runtime/issues/259)
 - [Generate metadata for protected interfaces (#236)](https://github.com/NativeScript/android-runtime/issues/236)
 - [Cannot resolve method/constructor signatures when null is passed (#90)](https://github.com/NativeScript/android-runtime/issues/90)
 - [App seems to load up with a white screen on run, but works in debug mode #397](https://github.com/NativeScript/android-runtime/issues/397)

## Performance

 - [Wrong object lifecycle management (#382)](https://github.com/NativeScript/android-runtime/issues/382)

1.7.1
==

## Bug Fixes

 - [Fix application initialization](https://github.com/NativeScript/android-runtime/issues/396)
 - [Fix error activity](https://github.com/NativeScript/android-runtime/issues/395)

1.7.0
==

## What's New
 - [Extendind Application and Activity classes](https://github.com/NativeScript/android-runtime/issues/226)
 - Gradle script improvements

## Bug Fixes

 - [App crashes with "NativeScriptApplication already initialized"](https://github.com/NativeScript/android-runtime/issues/362)
 - [Upgrade to Gradle 1.5.0](https://github.com/NativeScript/android-runtime/issues/375)


1.6.0
==

## What's New

 - [Build common test infrastructure for Android and iOS](https://github.com/NativeScript/android-runtime/issues/68)
 - [New syntax for Java arrays](https://github.com/NativeScript/android-runtime/issues/70)
 - [Improved debugger](https://github.com/NativeScript/android-runtime/issues/112)
 - [Log in the debugger console](https://github.com/NativeScript/android-runtime/issues/145)
 - [Update documentation](https://github.com/NativeScript/android-runtime/issues/290)
 - [Provide support for ARMv8a](https://github.com/NativeScript/android-runtime/issues/297)
 - [Imroved exception handling](https://github.com/NativeScript/android-runtime/issues/300)
 - Gradle script improvements

## Bug Fixes

 - [Fix app crash during debugging (#270)](https://github.com/NativeScript/android-runtime/issues/270)
 - [Fix app hang during array marshalling](https://github.com/NativeScript/android-runtime/issues/320)
 - [Fix incorrect module resolution](https://github.com/NativeScript/android-runtime/issues/334)
 - [Fix app crash during debugging (#338)](https://github.com/NativeScript/android-runtime/issues/338)

1.5.1
==

## What's New

 - [Enable requiring of JSON files (like in Node) (#217)](https://github.com/NativeScript/android-runtime/issues/217)
 - [Revisit the "assert" routine in the JNI part (#221)](https://github.com/NativeScript/android-runtime/issues/221)
 - [Android CallStack  (#228)](https://github.com/NativeScript/android-runtime/issues/228)
 - [error handling introducing c++ exceptions (#277)](https://github.com/NativeScript/android-runtime/pull/277)
 - [Simplify require errors (#287)](https://github.com/NativeScript/android-runtime/issues/287)
 - [Experimental: Support native modules (#291)](https://github.com/NativeScript/android-runtime/issues/291)
 - Gradle script improvements

## Bug Fixes

 - [Print meaningful error when metadata generator fails to reflect a class (#245)](https://github.com/NativeScript/android-runtime/issues/245)

1.5.0
==

## What's New

 - Improved LiveSync
 - [Improved error handling](https://github.com/NativeScript/android-runtime/issues/221)
 - Use Gradle Wrapper
 - Use V8 code cache (experimental)

 ## Bug Fixes

 - Proper handling of HTTP 401 status code
 - [Generate metadata for protected interfaces](https://github.com/NativeScript/android-runtime/issues/236)
 - [Fix loading module with NULL char in it](https://github.com/NativeScript/android-runtime/issues/271)

1.4.0
==

## Bug Fixes

 - [Generated metadata is not updated after initial build until after 'gradle clean' is called (#227)](https://github.com/NativeScript/android-runtime/issues/227)
 - [Incorrect behavior when getting or setting java fields from javascript (#219)](https://github.com/NativeScript/android-runtime/issues/219)
 - [Better handling of package.json main configuration (#190)](https://github.com/NativeScript/android-runtime/issues/190)
 - [Calling non existen ctor crashesh the runtime (#180)](https://github.com/NativeScript/android-runtime/issues/180)
 - [ClassCastException when tries to convert numeric return value of overridden methods (#139)](https://github.com/NativeScript/android-runtime/issues/139)

1.3.0
==

## What's New

 - [Expose public API for NativeScript Companion App for deleting old *.dex files (#187)](https://github.com/NativeScript/android-runtime/issues/187)
 - [Add support for AppBuilder LiveSync (#186)](https://github.com/NativeScript/android-runtime/issues/186)
 - [Create a new template project for Gradle build (#182)](https://github.com/NativeScript/android-runtime/issues/182)
 - [Support ~ path syntax in require (#177)](https://github.com/NativeScript/android-runtime/issues/177)
 - [Enable using the Google Design library (and alike) with "library add" command (#140)](https://github.com/NativeScript/android-runtime/issues/140)
 - [Implement support for CLI live sync feature (#137)](https://github.com/NativeScript/android-runtime/issues/137)
 - [Ahead-of-time generation of binding proxies (#103)](https://github.com/NativeScript/android-runtime/issues/103)
 - [Use pool of arrays for marshalling (#33)](https://github.com/NativeScript/android-runtime/issues/33)

## Bug Fixes

 - [Run after LiveSync starts the last synced app on the device/emulator (#214)](https://github.com/NativeScript/android-runtime/issues/214)
 - [Cannot load module with relative path on Android 6 (#206)](https://github.com/NativeScript/android-runtime/issues/206)
 - [App crashes when call overloaded method of a base class (#203)](https://github.com/NativeScript/android-runtime/issues/203)
 - [Fix file is external to application error on Android M (#185)](https://github.com/NativeScript/android-runtime/issues/185)
 - [App crash during GC (#184)](https://github.com/NativeScript/android-runtime/issues/184)
 - [JNI reference leaks when passing JavaScript arrays (#167)](https://github.com/NativeScript/android-runtime/issues/167)
 - [ArrayBuffer broken (#164)](https://github.com/NativeScript/android-runtime/issues/164)
 - [ClassCastException when tries to convert numeric return value of overridden methods (#139)](https://github.com/NativeScript/android-runtime/issues/139)
 - [Allow debugger reconnects (#136)](https://github.com/NativeScript/android-runtime/issues/136)
 - [__onUncaughtError is not called. (#108)](https://github.com/NativeScript/android-runtime/issues/108)

## Performance

 - [Cache parsed method signature (#181)](https://github.com/NativeScript/android-runtime/issues/181)
 - [Use pool of arrays for marshalling (#33)](https://github.com/NativeScript/android-runtime/issues/33)

# Android Runtime Changelog

1.2.1
==

## What's New

 - Updated android widgets library
 - [Allow verbose logging system property to enable debug messages early in engine bootstrap](https://github.com/NativeScript/android-runtime/issues/111)

## Bug Fixes

 - [Additional null checks in V8 to handle certain possible garbage collection issues](https://github.com/NativeScript/android-runtime/issues/111)
 - Fix sync support in runtime for specific (Samsung) Android devices where run-as is not working
 - [Fix JNI memory leak](https://github.com/NativeScript/android-runtime/issues/167)
 - Fix copy of correct android.jar referenced in project properties


1.2.0
==

## What's New

 - [Support http cookies in build-in http client (#159)](https://github.com/NativeScript/android-runtime/issues/159)
 - [Implement support for CLI live sync feature (#137)](https://github.com/NativeScript/android-runtime/issues/137)
 - [Rethink 0 day support for new android versions (#86)](https://github.com/NativeScript/android-runtime/issues/86)

## Bug Fixes

 - [Fix ErrorActivity not displayed on uncaught exceptions (#158)](https://github.com/NativeScript/android-runtime/issues/158)
 - [Fix JNI memory leak when resolving classes in metadata reader (#157)](https://github.com/NativeScript/android-runtime/issues/157)
 - [Application crash with JNI ERROR (app bug): local reference table overflow (max=512) (#149)](https://github.com/NativeScript/android-runtime/issues/149)
 - [Cannot set float field (#148)](https://github.com/NativeScript/android-runtime/issues/148)
 - [IndexedPropertySetter not called (#127)](https://github.com/NativeScript/android-runtime/issues/127)
 - [Fix GetDbgPort intent (#117)](https://github.com/NativeScript/android-runtime/issues/117)
 - [Recreating an Activity with fragments on same process crashes the runtime (#96)](https://github.com/NativeScript/android-runtime/issues/96)
 - [Grunt tasks fail on Windows (#61)](https://github.com/NativeScript/android-runtime/issues/61)

## Performance

 - [Optimize Strings marshaling between Java and V8 (#160)](https://github.com/NativeScript/android-runtime/issues/160)
 - [Improve required module loading (#156)](https://github.com/NativeScript/android-runtime/issues/156)
 - [Improve JNI String marshalling (#126)](https://github.com/NativeScript/android-runtime/issues/126)
 - [Cache folder-as-module resolved path (#121)](https://github.com/NativeScript/android-runtime/issues/121)


## 1.1.0 (2015, June 10)

### New

* Implemented [#58](https://github.com/NativeScript/android-runtime/issues/60) to remove the 3-seconds initial timeout for Debug builds.
* Implemented [#118](https://github.com/NativeScript/android-runtime/issues/118) to replace the MultiDex library with DexClassLoader.
* Started [#103](https://github.com/NativeScript/android-runtime/issues/103) AOT proxy generation to improve startup time and to enable new scenarios like BroadcastReceivers, BackgroundServices and arbitrary Activity types declared in the manifest.

### Fixed

* [#63](https://github.com/NativeScript/android-runtime/issues/63). An issue which prevented users to extend overloaded methods.
* [#64](https://github.com/NativeScript/android-runtime/issues/64). A JNI Crash when calling JS method with char.
* [#113](https://github.com/NativeScript/android-runtime/issues/113). Fixes the extend routine for an Activity.
* [#114](https://github.com/NativeScript/android-runtime/issues/114). Removes the redundant setNativeScriptOverrides method.

## 1.0.0 (2015, April 29)

### New

* Updated the V8 version to 4.1.0.27.
* Re-implemented debugger support (no more spontaneous dead locks).

### Fixed

* An issue with the error reporting routine.

### Breaking Changes

* Renamed global functions:
	* `__log` (was `Log`)
	* `__debugbreak` (was `waitForDebugger`)
	* `__enableVerboseLogging` (was `enableVerboseLogging`)
	* `__disableVerboseLogging` (was `disableVerboseLogging`)
	* `__exit` (was `fail`)

## 0.10.0 (2015, April 17)

### New

* Added Dynamic Generator for binding proxies. This boosts the initial loading time, especially on Android 5.0+ devices.
* Added several optimization techniques, which further optimize the loading time and the overall performance.
* Improved the error reporting mechanism for Debug builds.
* Added support for package.json and index.js for bootstrapping an application.

### Breaking Changes

  * Removed the simulated property-like support for Android types. E.g. the `android.content.Intent.getAction()` previously was accessible like `android.content.Intent.Action`. This is no longer valid as it contradicts with the Android APIs.
  * Changed the way `extend` constructs work
```javascript
// WRONG
var handler = new android.os.Handler.extend({...})();

// CORRECT
var handlerType = android.os.Handler.extend({...});
var handler = new handlerType();
```
  * The directory structure in the `assets` folder has changed. The `tns_modules` directory is now within the `assets/app` one. To migrate older CLI projects to the new structure simply move the content of the inner app folder one level up:

####Previous structure:
```
|--app
|--|--app
|--|--|--bootstrap.js
|--|--|--myFile.js
|--|--tns_modules
```

####New structure:
```
|--app
|--|--bootstrap.js
|--|--myFile.js
|--|--tns_modules
```

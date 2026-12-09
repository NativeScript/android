const { execFileSync } = require("child_process"),
    exec = require("child_process").exec,
    path = require("path"),
    fs = require("fs"),
    prefix = path.resolve(__dirname, "../cases/"),
    sbgBindingOutoutFile = path.resolve(__dirname, "../../../sbg-bindings.txt"),
    sbgProjectDir = path.resolve(__dirname, "../../../static-binding-generator"),
    gradleExecutable = path.resolve(__dirname, "../../../../../gradlew");

function execGradle(inputPath, generatedJavaClassesRoot, callback, javaDependencies) {
    const dependencies = javaDependencies ? ` "-PjavaDependencies=${javaDependencies}"` : "";
    const command = `${gradleExecutable} -p ${sbgProjectDir} -PappRoot=${inputPath} -PgeneratedJavaClassesRoot=${generatedJavaClassesRoot}${dependencies}`;
    const options = {
        cwd: path.dirname(gradleExecutable)
    };
    exec(command, options , callback);
}

function logExecResult(stdout, stderr) {
    // console.log(`stdout: ${stdout}`);
    if (stderr) {
        console.log(`stderr: ${stderr}`);
    }
}

function clearOutput() {
    try {
        fs.unlinkSync(sbgBindingOutoutFile);
    } catch (e) {
    }
}

describe("parser/js_parser tests", function () {
    beforeAll(() => {
        jasmine.DEFAULT_TIMEOUT_INTERVAL = 100 * 1000; // give enough time to start the gradle daemon
    });

    describe("Traversal tests", function () {
        it("Analyse files only in the correct folder structure", function (done) {

            let input = path.normalize(path.join(prefix, "mini_app", "app")),
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "mini_app", "src", "main", "java"));

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }

                logExecResult(stdout, stderr);

                let bindingsContent = fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim();

                let expectedExtends = [
                    "a.B.C.ButtonThatWillAlwaysBeExtended",
                    "a.B.C.ButtonThatIsExtendedComponent",
                    "a.B.C.ButtonThatIsExtendedComponent.Subcomponent",
                    "a.B.C.ButtonThatIsExtendedComponent1",
                    "a.B.C.ButtonThatIsExtendedComponent2",
                    "a.B.C.ButtonThatIsExtendedComponent2.Subcomponent21"
                ];
                let notExpectedExtends = [
                    "a.B.C.ButtonThatShouldNotBeExtended",
                    "a.B.C.ButtonThatShouldNotBeExtended.Submodule",
                    "a.B.C.ButtonThatShouldNotBeExtendedComponent.Subcomponent"
                ];

                for (let entry in expectedExtends) {
                    let expectedValue = expectedExtends[entry] + "*";
                    expect(bindingsContent).toContain(expectedValue);
                }

                for (let entry in notExpectedExtends) {
                    let notExpectedValue = notExpectedExtends[entry] + "*";
                    expect(bindingsContent).not.toContain(notExpectedExtends);
                }

                done();
            });
        });
    });

    describe("ns:native", function () {
        const caseDir = path.join(prefix, "ns_native");
        const appDir = path.join(caseDir, "app");
        const sbgWarningsFile = path.resolve(__dirname, "../../../sbg-warnings.txt");
        // <base>*<file>*<line>*<column>*<class name>*<methods>*<java name>*<path>*<interfaces>
        let rows;
        let warnings;
        let generatedFiles;

        function walk(dir) {
            return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
                entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
        }

        function rowWithMethod(method) {
            const found = rows.filter(row => row[5].split(",").indexOf(method) > -1);
            expect(found.length).withContext(method).toBe(1);
            return found[0] || [];
        }

        function lineOf(file, text) {
            const lines = fs.readFileSync(path.join(appDir, file), "utf-8").split("\n");
            const index = lines.findIndex(line => line.indexOf(text) > -1);
            expect(index).withContext(text).toBeGreaterThan(-1);
            return index + 1;
        }

        // The generator names a call site it found in a row by the row's file id.
        function warningsAt(file, text, rowFile) {
            const site = (rowFile || file) + ":" + lineOf(file, text) + ":";
            return warnings.filter(warning => warning.indexOf("Warning: " + site) === 0);
        }

        beforeAll(function (done) {
            const classesDir = path.join(caseDir, "classes");
            const generatedJavaClassesRoot = path.join(caseDir, "src", "main", "java");
            fs.rmSync(classesDir, { recursive: true, force: true });
            fs.rmSync(path.join(caseDir, "src"), { recursive: true, force: true });
            const sources = walk(path.join(caseDir, "java")).filter(file => file.endsWith(".java"));
            execFileSync("javac", ["-d", classesDir].concat(sources));

            // Deeper than any recursion the evaluator could do without its depth limit.
            const chain = ["// ns:native", "var a0 = require(\"./x\");"];
            for (let i = 1; i <= 10000; i++) {
                chain.push("var a" + i + " = a" + (i - 1) + ".next;");
            }
            chain.push("a10000.go();", "exports.ok = android.view.View.extend({ deepChainStillBound: function () { } });");
            fs.writeFileSync(path.join(appDir, "generated_deep_chain.js"), chain.join("\n") + "\n");

            clearOutput();
            try {
                fs.unlinkSync(sbgWarningsFile);
            } catch (e) {
            }
            execGradle(appDir, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    return done.fail(error);
                }
                rows = fs.readFileSync(sbgBindingOutoutFile, "utf-8").trim().split("\n").map(line => line.trim().split("*"));
                warnings = fs.existsSync(sbgWarningsFile) ? fs.readFileSync(sbgWarningsFile, "utf-8").trim().split("\n") : [];
                generatedFiles = fs.existsSync(generatedJavaClassesRoot) ? walk(generatedJavaClassesRoot) : [];
                done();
            }, classesDir);
        });

        it("names the base class and interfaces of every form webpack and the runtime accept", function () {
            const expected = {
                // ES module output, development: string module ids, `import * as` externals.
                esmDevTs: ["android.view.View", ""],
                esmDevExtend: ["android.view.View", ""],
                esmDevDestructured: ["android.widget.Button", ""],
                esmDevResolved: ["android.os.Handler", ""],
                esmDevDefault: ["android.view.ViewGroup", ""],
                esmDevInterfaces: ["android.view.View", "android.view.View.OnClickListener"],
                esmDevListener: ["android.view.View.OnClickListener", ""],
                esmDevNested: ["android.view.View.OnLongClickListener", ""],
                esmDevDynamic: ["android.text.TextWatcher", ""],
                esmDevCjsAlias: ["android.view.View", ""],
                esmDevCjsRequire: ["android.os.Handler.Callback", ""],
                esmDevCjsMember: ["android.view.ViewGroup", ""],
                // ES module output, production: minified, the namespace object webpack builds for a default import.
                esmProdTs: ["android.view.View", ""],
                esmProdExtend: ["android.view.View", ""],
                esmProdDestructured: ["android.widget.Button", ""],
                esmProdDefault: ["android.view.ViewGroup", ""],
                esmProdResolved: ["android.os.Handler", "android.view.View.OnClickListener,java.lang.Runnable"],
                esmProdListener: ["android.view.View.OnClickListener", ""],
                esmProdDynamic: ["android.text.TextWatcher", ""],
                // CommonJS output, development: `__webpack_require__.n` and `.t` interop.
                cjsDevExtend: ["android.view.View", ""],
                cjsDevDefault: ["android.view.ViewGroup", ""],
                cjsDevNested: ["android.view.View.OnLongClickListener", ""],
                cjsDevDynamic: ["android.text.TextWatcher", ""],
                // CommonJS output, production: numeric module ids defined in another chunk.
                cjsProdTs: ["android.view.View", ""],
                cjsProdDestructured: ["android.view.View", ""],
                cjsProdDefault: ["android.view.ViewGroup", ""],
                cjsProdResolved: ["android.widget.Button", "android.view.View.OnClickListener"],
                cjsProdNested: ["android.view.View.OnLongClickListener", ""],
                cjsProdDynamic: ["android.text.TextWatcher", ""],
                // Unbundled ES modules and CommonJS.
                rawDefault: ["android.view.View", ""],
                rawStar: ["android.view.ViewGroup", ""],
                rawAlias: ["android.view.View", ""],
                rawNested: ["android.view.View.OnClickListener", ""],
                rawStarFunction: ["android.view.View", ""],
                rawDefaultFunction: ["android.view.View", ""],
                rawDynamic: ["android.text.TextWatcher", ""],
                rawCjsRequire: ["android.view.View", ""],
                rawCjsSequence: ["android.view.View", ""],
                rawCjsImportDefault: ["android.view.ViewGroup", ""],
                rawCjsListed: ["android.view.View", "java.lang.Runnable"],
                rawCjsNamed: ["android.view.View", ""],
            };
            for (const method of Object.keys(expected)) {
                const row = rowWithMethod(method);
                expect([row[0], row[8]]).withContext(method).toEqual(expected[method]);
            }

            const named = rows.find(row => row[6] === "org.example.EsmDevNamed");
            expect(named[0]).toBe("android.widget.Button");
            expect(named[8]).toBe("android.view.View.OnClickListener,java.lang.Runnable");
            expect(rowWithMethod("rawCjsNamed")[6]).toBe("org.example.RawCjsNamed");
            expect(rowWithMethod("cjsProdNotNsNative")[0]).toBe(".Foo");

            expect(generatedFiles.some(file => file.endsWith(path.join("org", "example", "EsmDevNamed.java")))).toBe(true);
        });

        it("writes the rows the global chains of the same types write", function () {
            const strip = file => rows.filter(row => row[1] === file).map(row => [row[0], row[4], row[5], row[6], row[8]].join("*")).sort();
            expect(strip("equivalence_global").length).toBe(5);
            expect(strip("equivalence_ns")).toEqual(strip("equivalence_global"));
        });

        it("binds nothing for other platforms", function () {
            expect(rows.filter(row => /foreignPlatform|foreignShared/.test(row[5]))).toEqual([]);
            expect(warnings.filter(warning => warning.indexOf("UIView") > -1 || warning.indexOf("sqlite3") > -1)).toEqual([]);
        });

        it("warns about each specifier it cannot read statically", function () {
            for (const text of ["warnVarSpecifier", "warnConcatenated", "warnTemplate", "notUsedForABinding"]) {
                expect(warningsAt("warnings.js", text).filter(w => /specifier passed to ns:native's (namespace|tryResolve)\(\) is not a string literal/.test(w)).length)
                    .withContext(text).toBe(1);
            }
            expect(warningsAt("warnings.js", "warnRequire").filter(w => w.indexOf("require() specifier is not a string literal") > -1).length).toBe(1);
            expect(warningsAt("warnings.js", "warnVarSpecifier").filter(w => w.indexOf("the extend of nsNative.namespace(...).View is generated at runtime instead of prebuilt") > -1).length).toBe(1);
        });

        it("warns about each class it cannot prebuild, and names the reason", function () {
            const expectations = [
                ["warnings.js", "warnComputed", "a computed member is read from an ns:native value"],
                ["warnings.js", "warnReassigned", "'reassigned' is reassigned"],
                ["warnings.js", "warnMissing", "android.view.NoSuchView, which it reaches through ns:native, is not on the classpath the static binding generator reads"],
                ["warnings.js", "warnMissingInterface", "android.view.View.NoSuchListener, which it reaches through ns:native, is not on the classpath the static binding generator reads"],
                ["warnings.js", "warnSpread", "it has a spread or computed member"],
                ["warnings.js", "WarnClassSyntax", "with class syntax"],
                ["warnings.js", "warnGlobalTypo", "android.view.Viewz is not on the classpath the static binding generator reads", "warnings"],
                ["warnings.js", "warnGlobalSpread", "it has a spread or computed member"],
                ["warnings.js", "warnGlobalFinal", "android.widget.FinalWidget is final", "warnings"],
                ["warnings.js", "WarnGlobalClassSyntax", "with class syntax"],
                ["warnings.mjs", "warnNamedImport", "has only a default export"],
            ];
            for (const [file, text, reason, rowFile] of expectations) {
                expect(warningsAt(file, text, rowFile).filter(warning => warning.indexOf(reason) > -1).length).withContext(text).toBe(1);
            }
            expect(warningsAt("warnings.js", "WarnNamedUnknownBase").filter(w => w.indexOf("the class org.example.WarnNamedUnknownBase is generated at runtime instead of prebuilt: the static binding generator cannot tell its base class") > -1).length).toBe(1);
            expect(warningsAt("warnings.js", "exports.unresolvedInterface").filter(w => w.indexOf("cannot determine its Java interface(s) nsNative.namespace(...).View.OnClickListener") > -1).length).toBe(1);
            expect(rows.filter(row => /warnSpread|warnUnresolvedInterface|warnComputed|warnReassigned|warnNamedImport/.test(row[5]))).toEqual([]);
        });

        it("binds nothing the module namespace object or its wrappers lack, and warns that it is undefined at runtime", function () {
            const undefinedHandler = via => new RegExp(" fails at runtime, so no class is prebuilt for it: Handler is undefined at runtime: it is read from " + via +
                " ns:native/android/android\\.os, whose only member is default; read default\\.Handler, or import the module's default export");
            const expectations = [
                ["warnings_esm_bundle.mjs", "warnUndefinedMember", "the module namespace object of"],
                ["warnings_esm_bundle.mjs", "warnUndefinedDestructured", "the module namespace object of"],
                ["warnings.mjs", "warnNamespaceMember", "the module namespace object of"],
                ["warnings_wrappers.js", "warnImportStarMember", "the object __importStar makes of"],
                ["warnings_wrappers.js", "warnImportStarCallback", "the object __importStar makes of"],
                ["warnings_wrappers.js", "warnImportDefaultMember", "the object __importDefault makes of"],
            ];
            for (const [file, text, via] of expectations) {
                expect(warningsAt(file, text).filter(warning => undefinedHandler(via).test(warning)).length).withContext(text).toBe(1);
            }
            expect(warningsAt("warnings_cjs_bundle.js", "warnFakeNamespaceMember").filter(warning => warning.indexOf(" fails at runtime, so no class is prebuilt for it: Handler is undefined at runtime unless the app read it from ns:native/android/android.os before: it is read from the namespace object webpack's import() makes of ns:native/android/android.os, which copies only the members read so far; read default.Handler") > -1).length).toBe(1);
            expect(warningsAt("warnings_esm_bundle.mjs", "warnUndefinedInterface").filter(warning => warning.indexOf("fails at runtime, so no class is prebuilt for it: it lists os.Handler.Callback (Handler is undefined at runtime") > -1).length).toBe(1);
            expect(rows.filter(row => /warnUndefined|warnNamespaceMember|warnImport|warnFakeNamespace/.test(row[5]))).toEqual([]);
            for (const [file, text, base] of [
                ["warnings_esm_bundle.mjs", "esmBundleViaDefault", "android.os.Handler"],
                ["warnings_wrappers.js", "wrapperImportStarDefault", "android.os.Handler"],
                ["warnings_wrappers.js", "wrapperImportStarNamespace", "android.os.Handler"],
                ["warnings_cjs_bundle.js", "wrapperFakeNamespaceDefault", "android.os.Handler"],
            ]) {
                expect(rowWithMethod(text)[0]).withContext(text).toBe(base);
                expect(warningsAt(file, text)).withContext(text).toEqual([]);
            }
        });

        it("leaves JavaScript extends, tryResolve() results and supported forms unreported", function () {
            const unreported = [
                ["warnings.js", "notJava"], ["warnings.js", "notJavaEither"], ["warnings.js", "NotJava extends"], ["raw_cjs.js", "rawCjsOptional"],
                ["warnings_forms.js", "futureView"], ["warnings_forms.js", "localRootSpread"], ["warnings_forms.js", "LocalRootClass"],
            ];
            for (const [file, text] of unreported) {
                expect(warningsAt(file, text)).withContext(text).toEqual([]);
                expect(warningsAt(file, text, file.replace(/\.m?js$/, ""))).withContext(text).toEqual([]);
            }
            const supported = ["bundle_esm_dev.mjs", "bundle_esm_prod.mjs", "bundle_cjs_dev.js", "bundle_cjs_prod.js", "vendor_cjs_prod.js", "raw.mjs", "raw_cjs.js", "equivalence/"];
            expect(warnings.filter(warning => supported.some(file => warning.indexOf("Warning: " + file) === 0))).toEqual([]);
        });

        it("binds nothing the runtime would not find, and says why", function () {
            const generatedAt = text => generatedFiles.filter(file => new RegExp("_warnings_forms_[0-9a-f]+_" + lineOf("warnings_forms.js", text) + "_").test(path.basename(file)));
            expect(generatedAt("formsValid").length).toBe(1);
            const expectations = [
                ["warnSubpackage", "the class extending android.view.View fails at runtime, so no class is prebuilt for it: ns:native/android/android has no type view.View; android.view.View is a type of ns:native/android/android.view."],
                ["warnSplitResolve", "ns:native/android/android has no type view.View; android.view.View is a type of ns:native/android/android.view."],
                ["warnClassAsNamespace", "the implementation of android.view.View.OnClickListener fails at runtime, so no class is prebuilt for it: ns:native/android/android.view.View has no type OnClickListener"],
                ["warnImportDefaultFunctions", "fails at runtime, so no class is prebuilt for it: namespace is undefined at runtime: it is read from the object __importDefault makes of ns:native, whose only member is default"],
                ["warnBadPackage", "fails at runtime, so no class is prebuilt for it: 'ns:native/android/android-view' names no Java package, so every member of it is undefined at runtime"],
                ["exports.noArguments", "the implementation of android.view.View.OnClickListener gets no prebuilt class: it is passed 0 arguments"],
                ["warnBadName", "the extend of android.view.View gets no prebuilt class: 'not a name!' is not a class name the static binding generator accepts"],
            ];
            for (const [text, reason] of expectations) {
                expect(warningsAt("warnings_forms.js", text).filter(warning => warning.indexOf(reason) > -1).length).withContext(text).toBe(1);
                expect(generatedAt(text)).withContext(text).toEqual([]);
            }
            // A listed interface is reported where the list names it; the row is the extend's.
            expect(warningsAt("warnings_forms.js", "view.View.OnClickListener]").filter(warning => warning.indexOf("ns:native/android/android has no type view.View.OnClickListener") > -1).length).toBe(1);
            expect(generatedAt("exports.splitInterface")).toEqual([]);
            expect(rows.filter(row => /warnImportDefaultFunctions|warnBadPackage|warnBadName/.test(row[5]))).toEqual([]);
        });

        it("reads a module id a chunk defines itself from that chunk, and only webpack's helper as an exports object", function () {
            expect(rowWithMethod("cjsProdDefault")[0]).toBe("android.view.ViewGroup");
            expect(rowWithMethod("shadowedOwnModule")[0]).not.toBe("android.view.View");
            expect(warningsAt("shadow_cjs_prod.js", "shadowedOwnModule", "shadow_cjs_prod")).toEqual([]);
            expect(rowWithMethod("helperDevButton")[0]).toBe("android.widget.Button");
            expect(rowWithMethod("helperProdButton")[0]).toBe("android.widget.Button");
            expect(rowWithMethod("lookalikeView")[0]).not.toBe("android.view.View");
        });

        it("keeps a file's other bindings whatever the evaluator meets in it", function () {
            expect(rowWithMethod("deepChainStillBound")[0]).toBe("android.view.View");
        });
    });

    describe("es5-visitors tests", function () {
        it("Generated metadata for bindings should match the pattern JavaClass*extendPrefixLoc*methods*NewClass*Location", function (done) {
            const pattern = /^(([a-zA-Z_$][a-zA-Z\d_$]*\.)*[a-zA-Z_$][a-zA-Z\d_$]*\*([\_A-z0-9]*)\*(\d*)\*(\d*)\*([\_A-z][A-z0-9])*\*([\_A-z][A-z0-9]*)*(\,[\_A-z][A-z0-9]*)*\*(([a-zA-Z_$][a-zA-Z\d_$]*\.)*[a-zA-Z_$][a-zA-Z\d_$]*)*\*((?:[a-zA-Z]\:){0,1}(?:[\/]*[\w.]+){1,})*\*(([a-zA-Z_$][a-zA-Z\d_$]*\.)*[a-zA-Z_$][a-zA-Z\d_$]*)*)$/mi;

            let input = path.normalize(path.join(prefix, "extends", "app")),
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "extends", "src", "main", "java"));

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }

                logExecResult(stdout, stderr);

                let bindingsContent = fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim().split('\n');

                let allLines = [];

                for (let line in bindingsContent) {
                    var res = pattern.test(bindingsContent[line].trim());
                    allLines.push(res);
                }

                allLines = allLines.filter(function (val) {
                    if (val) {
                        return false;
                    } else {
                        return true;
                    }
                });

                expect(allLines.length).toBe(0);
                done();
            });
        });

        it("Files with dots in their names won't reflect in resulting java class names", function (done) {
            let input = path.normalize(path.join(prefix, "file_names_with_dots", "app")),
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "file_names_with_dots", "src", "main", "java"));

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }

                logExecResult(stdout, stderr)

                let bindingsContent = fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim().split('\n');

                let expectedPartialContent = "file_with_dots";
                let foundExpected = bindingsContent[0].indexOf(expectedPartialContent)

                expect(foundExpected).toBeGreaterThan(0);
                done();
            });
        });

        it("Files and folders with dashes in their names won't reflect in resulting java class names", function (done) {
            let input = path.normalize(path.join(prefix, "directory_with_dashes", "app")),
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "directory_with_dashes", "src", "main", "java"));

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }

                logExecResult(stdout, stderr)

                let bindingsContent = fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim().split('\n');

                let expectedPartialContent = "dir_with_dashes_file_with_dashes";
                let foundExpected = bindingsContent[0].indexOf(expectedPartialContent)

                expect(foundExpected).toBeGreaterThan(0);
                done();
            });
        });

        it("Generate valid metadata for bindings from a transpiled typescript file where multiple interfaces are implemented using a decorator", function (done) {
            let input = path.normalize(path.join(prefix, "extends_with_interfaces_ts", "app")),
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "extends_with_interfaces_ts", "src", "main", "java"));

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }

                logExecResult(stdout, stderr)

                let bindingsContent = fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim().split('\n');

                let bindings = bindingsContent[0].split('*');
                let implInterfacesStr = bindings[bindings.length - 1];

                expect(implInterfacesStr).toBeDefined();
                expect(implInterfacesStr.length).toBeGreaterThan(0);

                let implInterfaces = implInterfacesStr.split(',');

                let expectedInterfaces = [
                    "java.util.jar.Pack200.Unpacker",
                    "java.util.Formattable",
                    "java.util.Observer",
                    "java.util.jar.Pack200.Packer"
                ];

                for (let i in expectedInterfaces) {
                    expect(implInterfaces.indexOf(expectedInterfaces[i])).toBeGreaterThan(-1);
                }

                done();
            });
        });

        it("Generate bindings for interfaces listed through local aliases, and none for classes it cannot fully describe", function (done) {
            let input = path.normalize(path.join(prefix, "extends_with_interface_aliases", "app")),
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "extends_with_interface_aliases", "src", "main", "java"));

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }

                logExecResult(stdout, stderr);

                let lines = fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim().split('\n');
                // <base>*<file>*<line>*<column>*<class name>*<methods>*<java name>*<path>*<interfaces>
                let interfacesOf = function (predicate) {
                    let line = lines.find(l => predicate(l.split('*')));
                    return line === undefined ? undefined : line.split('*')[8].split(',');
                };

                expect(interfacesOf(parts => parts[4] === "AliasedObject")).toEqual(["java.util.Observer", "java.util.Formattable"]);
                expect(interfacesOf(parts => parts[5].split(',').indexOf("run") > -1)).toEqual(["java.lang.Runnable"]);
                expect(interfacesOf(parts => parts[4] === "ImportedInterfaceObject")).toBeUndefined();
                // A destructured binding names the member, not the object it is taken from.
                expect(interfacesOf(parts => parts[4] === "DestructuredObject")).toEqual(["java.io.Closeable", "java.util.Observer"]);
                expect(interfacesOf(parts => parts[4] === "DefaultedDestructuredObject")).toBeUndefined();
                expect(stdout + stderr).toContain("cannot determine the Java interface(s) _imported__WEBPACK_IMPORTED_MODULE_0__.Observer of class ImportedInterfaceObject");
                expect(lines.filter(l => l.indexOf("org.nativescript.aliases.") > -1)).toEqual([]);

                // Classes with members the parser cannot name are left to the runtime.
                let methodsOf = l => (l.split('*')[5] || "").split(',');
                expect(lines.filter(l => methodsOf(l).indexOf("toString") > -1)).toEqual([]);
                expect(lines.filter(l => methodsOf(l).indexOf("finalize") > -1)).toEqual([]);
                expect(interfacesOf(parts => parts[4] === "ComputedMember")).toBeUndefined();

                done();
            });
        });

        it("Generated metadata for bindings should return proper JavaClass name despite emitted TS ES5 code", function (done) {
            let input = path.normalize(path.join(prefix, "decorated_extends_ts", "app")),
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "decorated_extends_ts", "src", "main", "java"));

            const newClassNames = [
                "org.nativescript.a.MyCustomActivity",
                "org.nativescript.b.MyCustomActivity"
            ];

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }

                logExecResult(stdout, stderr)

                let bindingsContent = fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim().split('\n');

                expect(bindingsContent.length).toBe(2);


                for (let line of bindingsContent) {
                    var lineParts = line.split("*");
                    var tsExtendsPart = lineParts[1];
                    expect(tsExtendsPart).toBeFalsy();

                    var newClassNamePart = lineParts[6];
                    expect(newClassNames).toContain(newClassNamePart);
                }

                done();
            });
        });

        it("Generated metadata for a transpiled typescript class without a constructor should contain the super call location", function (done) {
            let input = path.normalize(path.join(prefix, "extends_ts_no_constructor", "app")),
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "extends_ts_no_constructor", "src", "main", "java"));

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }

                logExecResult(stdout, stderr)

                let bindingsContent = fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim().split('\n');

                // JavaClass*file*line*column*NewClass*...: the runtime names the class from
                // the location of the `_super.apply` call (the column of `apply`, 1-based).
                let locations = bindingsContent.map(line => line.split("*").slice(1, 5).join("*")).sort();
                expect(locations).toEqual([
                    "no_constructor*11*87*Minified",
                    "no_constructor*4*42*NoConstructor"
                ]);

                done();
            });
        });

        it("Generated metadata for bindings should return proper JavaClass name when there is a static property and double assignment", function (done) {
            let input = path.normalize(path.join(prefix, "decorated_double_assignment_ts", "app")),
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "decorated_double_assignment_ts", "src", "main", "java"));

            const newClassNames = [
                "org.nativescript.MyCustomActivity",
            ];

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }

                logExecResult(stdout, stderr)

                let bindingsContent = fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim().split('\n');

                expect(bindingsContent.length).toBe(1);


                for (let line of bindingsContent) {
                    var lineParts = line.split("*");
                    var tsExtendsPart = lineParts[1];
                    expect(tsExtendsPart).toBeFalsy();

                    var newClassNamePart = lineParts[6];
                    expect(newClassNames).toContain(newClassNamePart);
                }

                done();
            });
        });

        it("Generated metadata for bindings lists the own data properties the runtime sees", function (done) {
            let input = path.normalize(path.join(prefix, "content_members", "app")),
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "content_members", "src", "main", "java"));

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }
                logExecResult(stdout, stderr)

                // JavaClass*file*line*column*NewClass*methods*JavaProxyName*jsFile*interfaces
                let rows = {};
                for (let line of fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim().split('\n')) {
                    let parts = line.trim().split("*");
                    rows[parts[4]] = parts;
                }

                expect(rows["LiteralMembers"][5]).toBe("identifierMember,quotedMember,shorthandMember,dataMember,~getterMember,~setterMember,run");
                expect(rows["LiteralMembers"][8]).toBe("java.lang.Runnable");
                // The runtime finds this class by call site, so a list missing members would be wrong.
                expect(rows["UnnamedMembers"]).toBeUndefined();

                // Accessors are marked with `~`; a redefined name keeps its first
                // position and the kind of its last definition.
                expect(rows["AccessorMembers"][5]).toBe("~getOnly,~setOnly,~pair,~quotedAccessor,accessorThenData,~dataThenAccessor,~toString");
                expect(rows["AccessorInterface"][0]).toBe("java.lang.Runnable");
                expect(rows["AccessorInterface"][5]).toBe("~run");

                expect(rows["PrototypeMembers"][5]).toBe("toString,quotedPrototypeMember,chainedA,chainedB,sequenceA,sequenceB");
                expect(rows["PrototypeMembers"][8]).toBe("java.lang.Runnable");

                let source = fs.readFileSync(path.join(input, "members.js"), "utf-8").split("\n");
                let applyLine = source.findIndex(line => line.indexOf("_super.apply(this, arguments) || this;") > 0);
                expect(rows["ApplyInDeclaration"][5]).toBe("toString");
                expect(rows["ApplyInDeclaration"][2]).toBe(String(applyLine + 1));
                expect(rows["ApplyInDeclaration"][3]).toBe(String(source[applyLine].indexOf("apply(") + 1));

                done();
            });
        });

        it("Generate valid metadata for bindings where multiple interfaces are implemented using array", function (done) {
            let input = path.normalize(path.join(prefix, "extends_with_interfaces", "app"));
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "extends_with_interfaces", "src", "main", "java"));

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }
                logExecResult(stdout, stderr)

                let bindingsContent = fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim().split('\n');

                let bindings = bindingsContent[0].split('*');
                let implInterfacesStr = bindings[bindings.length - 1];

                expect(implInterfacesStr).toBeDefined();
                expect(implInterfacesStr.length).toBeGreaterThan(0);

                var implInterfaces = implInterfacesStr.split(',');

                var expectedInterfaces = [
                    "java.util.jar.Pack200.Unpacker",
                    "java.util.Formattable",
                    "java.util.Observer",
                    "java.util.jar.Pack200.Packer"
                ];

                for (var i in expectedInterfaces) {
                    expect(implInterfaces.indexOf(expectedInterfaces[i])).toBeGreaterThan(-1);
                }

                done();
            });
        });

    });
});

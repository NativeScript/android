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

            // Reads each binding twice: without a bound on its work the evaluator would take 2^40 steps.
            const branching = ["// ns:native", "var b0 = require(\"./x\");"];
            for (let i = 1; i <= 40; i++) {
                branching.push("var b" + i + " = b" + (i - 1) + " || b" + (i - 1) + ";");
            }
            branching.push("b40.View.extend({ branchingChainNotBound: function () { } });",
                "exports.ok = android.view.View.extend({ branchingChainStillBound: function () { } });");
            fs.writeFileSync(path.join(appDir, "generated_branching_chain.js"), branching.join("\n") + "\n");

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
        });

        it("warns only about classes on its classpath that it cannot prebuild", function () {
            const expectations = [
                ["sites.js", "reportedSpread", "the class extending android.view.View is generated at runtime instead of prebuilt: it has a spread or computed member"],
                ["sites.js", "ReportedClassSyntax", "class ReportedClassSyntax extends android.view.View but is not decorated with NativeClass"],
                ["sites.js", "reportedGlobalSpread", "the class extending android.view.View is generated at runtime instead of prebuilt: it has a spread or computed member"],
                ["sites.js", "reportedGlobalFinal", "android.widget.FinalWidget is final", "sites"],
                ["sites.js", "ReportedGlobalClassSyntax", "class ReportedGlobalClassSyntax extends android.view.View but is not decorated with NativeClass"],
                ["sites.js", "reportedNamedSpread", "the prebuilt class org.example.ReportedNamedSpread extending android.view.View bridges only the members the static binding generator can name, and it has a spread or computed member"],
                ["sites.js", "reportedGlobalNamedSpread", "the prebuilt class org.example.ReportedGlobalNamedSpread extending android.view.View bridges only the members the static binding generator can name, and it has a spread or computed member"],
                ["sites.js", "__extends(ReportedNamedTs", "the prebuilt class org.example.ReportedNamedTs extending android.view.View bridges only the members the static binding generator can name, and it has a computed prototype member"],
            ];
            for (const [file, text, reason, rowFile] of expectations) {
                expect(warningsAt(file, text, rowFile).filter(warning => warning.indexOf(reason) > -1).length).withContext(text).toBe(1);
            }
            expect(warnings.length).withContext(warnings.join("\n")).toBe(expectations.length);
            // Android may create a named class by its name before any script runs.
            expect(rowWithMethod("reportedNamedSpread")[0]).toBe("android.view.View");
            expect(rowWithMethod("reportedGlobalNamedSpread")[0]).toBe("android.view.View");
            expect(rowWithMethod("reportedNamedTs")[0]).toBe("android.view.View");
            expect(rowWithMethod("boundNamed")[0]).toBe("android.view.View");
        });

        it("binds the other sites of a file with malformed ns:native sites", function () {
            expect(rowWithMethod("boundBesideMalformedSites")[0]).toBe("android.view.View");
            expect(rows.filter(row => /silentBadName/.test(row[5]))).toEqual([]);
        });

        it("binds nothing the module namespace object or its wrappers lack", function () {
            expect(rows.filter(row => /^undefined/.test(row[5]))).toEqual([]);
            for (const text of ["esmBundleViaDefault", "wrapperImportStarDefault", "wrapperImportStarNamespace", "wrapperFakeNamespaceDefault"]) {
                expect(rowWithMethod(text)[0]).withContext(text).toBe("android.os.Handler");
            }
        });

        it("keeps a file's other bindings whatever the evaluator meets in it", function () {
            expect(rowWithMethod("deepChainStillBound")[0]).toBe("android.view.View");
            expect(rowWithMethod("branchingChainStillBound")[0]).toBe("android.view.View");
            expect(rows.filter(row => row[5].indexOf("branchingChainNotBound") > -1)).toEqual([]);
        });
    });

    describe("NativeClass ES classes", function () {
        const caseDir = path.join(prefix, "es_classes");
        const appDir = path.join(caseDir, "app");
        const generatedJavaClassesRoot = path.join(caseDir, "src", "main", "java");
        const sbgWarningsFile = path.resolve(__dirname, "../../../sbg-warnings.txt");
        // <base>*<file>*<line>*<column>*<class name>*<methods>*<java name>*<path>*<interfaces>*es
        let rows;
        let warnings;
        let generatedFiles;

        function walk(dir) {
            return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
                entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
        }

        function rowsWithMethod(method) {
            return rows.filter(row => row[5].split(",").indexOf(method) > -1);
        }

        function warningAt(site) {
            return warnings.filter(warning => warning.indexOf("Warning: " + site + ":") === 0);
        }

        function generated(pattern) {
            return generatedFiles.filter(file => pattern.test(file.split(path.sep).join("/")));
        }

        beforeAll(function (done) {
            const classesDir = path.join(caseDir, "classes");
            fs.rmSync(classesDir, { recursive: true, force: true });
            fs.rmSync(path.join(caseDir, "src"), { recursive: true, force: true });
            const sources = walk(path.join(caseDir, "java")).filter(file => file.endsWith(".java"));
            execFileSync("javac", ["-d", classesDir].concat(sources));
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

        it("binds the classes NativeClass decorates in every form compiled output has", function () {
            const expected = {
                // TypeScript, experimentalDecorators: `X = __decorate([NativeClass(...)], X)`.
                legacyNamedDraw: ["android.view.View", "", "", "", "", "com.example.LegacyNamed", "tsc_legacy.js", "android.view.View.OnClickListener"],
                legacyBareDraw: ["android.view.View", "tsc_legacy", "16", "18", "LegacyBare", "", "", ""],
                // TypeScript, standard decorators: `__esDecorate` in a static block, `_classSuper` for the base.
                standardDraw: ["android.view.View", "tsc_standard", "19", "20", "StandardView", "", "", ""],
                // Plain calls, through ns:interop and the global.
                plainAnonymousDraw: ["android.view.View", "plain", "3", "26", "", "", "", ""],
                globalDraw: ["android.view.View", "plain", "11", "9", "GlobalView", "", "", ""],
                onClick: ["android.view.View.OnClickListener", "plain", "14", "34", "", "", "", ""],
                // Decorator syntax.
                syntaxNamedDraw: ["android.view.View", "", "", "", "", "com.example.SyntaxNamed", "plain.js", ""],
                // webpack production output: ns:interop as an external module.
                minifiedDraw: ["android.view.View", "", "", "", "", "com.example.Minified", "webpack_prod.js", ""],
                // Interfaces declared the legacy way, still read when the options have none.
                staticInterfacesDraw: ["android.view.View", "problems", "5", "38", "", "", "", "android.view.View.OnClickListener"],
                assignedStaticDraw: ["android.view.View", "legacy_interfaces", "7", "22", "AssignedStatic", "", "", "android.view.View.OnClickListener"],
                decoratedInterfacesDraw: ["android.view.View", "legacy_interfaces", "14", "27", "DecoratedInterfaces", "", "", "android.view.View.OnLongClickListener"],
                syntaxInterfacesDraw: ["android.view.View", "legacy_interfaces", "23", "1", "SyntaxInterfaces", "", "", "android.view.View.OnClickListener"],
                prototypeAssignedDraw: ["android.view.View", "legacy_interfaces", "26", "1", "PrototypeAssigned", "", "", "android.view.View.OnClickListener"],
                staticBlockDraw: ["android.view.View", "legacy_interfaces", "35", "1", "StaticBlock", "", "", "android.view.View.OnLongClickListener"],
                bothDraw: ["android.view.View", "legacy_interfaces", "31", "90", "", "", "", "android.view.View.OnClickListener"],
                namedComputedDraw: ["android.view.View", "", "", "", "", "com.example.NamedComputed", "problems.js", ""],
                parentDraw: ["android.view.View", "problems", "23", "28", "", "", "", ""],
            };
            Object.keys(expected).forEach(method => {
                const found = rowsWithMethod(method);
                expect(found.length).withContext(method).toBe(1);
                const row = found[0] || [];
                const e = expected[method];
                expect([row[0], row[1], row[2], row[3], row[4], row[6], row[7], row[8]]).withContext(method).toEqual(e);
                expect(row[9]).withContext(method).toBe("es");
            });
        });

        it("reads only the methods the runtime reads from the prototype", function () {
            expect(rowsWithMethod("plainAnonymousDraw")[0][5]).toBe("plainAnonymousDraw");
        });

        it("does not bind classes it cannot name statically, or that are not decorated", function () {
            ["undecoratedDraw", "dynamicNameDraw", "computedDraw", "childDraw", "unknownInterfaceDraw", "topLevelDraw"].forEach(method => {
                expect(rowsWithMethod(method).length).withContext(method).toBe(0);
            });
            expect(rowsWithMethod("init").filter(row => row[0] === "android.view.View").length).toBe(0);
        });

        it("binds the classes of webpack chunks that only define the ns:interop module", function () {
            const expected = {
                splitMinifiedDraw: ["android.view.View", "", "", "", "", "com.example.SplitMinified", "webpack_split_consumer.js", ""],
                spacedRequireDraw: ["android.view.View", "", "", "", "", "com.example.SpacedRequire", "webpack_spaced.js", ""],
            };
            Object.keys(expected).forEach(method => {
                const found = rowsWithMethod(method);
                expect(found.length).withContext(method).toBe(1);
                const row = found[0] || [];
                expect([row[0], row[1], row[2], row[3], row[4], row[6], row[7], row[8]]).withContext(method).toEqual(expected[method]);
            });
        });

        it("binds the members, interfaces and names the runtime reads when the class registers", function () {
            const expected = {
                // The last static interfaces in the class body, read in the scope it is written in.
                staticTwiceDraw: ["android.view.View", "options_and_members", "9", "33", "", "", "", "android.view.View.OnLongClickListener"],
                blockScopedDraw: ["android.view.View", "options_and_members", "21", "1", "BlockScoped", "", "", "android.view.View.OnLongClickListener"],
                // The last android.interfaces: nullish leaves the legacy list in force, [] does not.
                lastNullDraw: ["android.view.View", "options_and_members", "41", "112", "", "", "", "android.view.View.OnLongClickListener"],
                lastEmptyDraw: ["android.view.View", "options_and_members", "45", "111", "", "", "", ""],
                lastAndroidDraw: ["android.view.View", "options_and_members", "49", "110", "", "", "", ""],
                stableListDraw: ["android.view.View", "", "", "", "", "com.example.StableList", "options_and_members.js", "android.view.View.OnClickListener"],
                shorthandListDraw: ["android.view.View", "", "", "", "", "com.example.ShorthandList", "options_and_members.js", "android.view.View.OnClickListener"],
                nullAndroidDraw: ["android.view.View", "", "", "", "", "com.example.NullAndroid", "options_and_members.js", ""],
                nullOptionsDraw: ["android.view.View", "options_and_members", "78", "37", "", "", "", ""],
                globalThisDraw: ["android.view.View", "", "", "", "", "com.example.GlobalThisNamed", "options_and_members.js", ""],
                globalNamedDraw: ["android.view.View", "", "", "", "", "com.example.GlobalNamed", "options_and_members.js", ""],
                voidAndroidDraw: ["android.view.View", "", "", "", "", "com.example.VoidAndroid", "options_and_members.js", ""],
                computedAccessorDraw: ["android.view.View", "options_and_members", "103", "38", "", "", "", ""],
                listenerInitDraw: ["android.view.View.OnClickListener", "", "", "", "", "com.example.ListenerWithInit", "options_and_members.js", ""],
                selfAppliedDraw: ["android.view.View", "", "", "", "", "com.example.SelfApplied", "options_and_members.js", ""],
                interfacesDecoratedDraw: ["android.view.View", "", "", "", "", "com.example.InterfacesDecorated", "options_and_members.js", "android.view.View.OnClickListener"],
                // Named after the `class` keyword, past the export modifiers.
                exportedDraw: ["android.view.View", "exported", "2", "8", "ExportedView", "", "", ""],
                exportedDefaultDraw: ["android.view.View", "exported", "6", "16", "ExportedDefault", "", "", ""],
            };
            Object.keys(expected).forEach(method => {
                const found = rowsWithMethod(method);
                expect(found.length).withContext(method).toBe(1);
                const row = found[0] || [];
                expect([row[0], row[1], row[2], row[3], row[4], row[6], row[7], row[8]]).withContext(method).toEqual(expected[method]);
            });
            expect(rowsWithMethod("accessorReplacedDraw")[0][5].split(",")).toEqual(["accessorReplacedDraw"]);
            expect(rowsWithMethod("methodRestoredDraw")[0][5].split(",").sort()).toEqual(["methodRestoredDraw", "onAttachedToWindow"]);
        });

        it("does not prebuild a class whose Java class it cannot tell from the source", function () {
            ["reassignedFirstDraw", "reassignedSecondDraw", "digitNameDraw", "keywordNameDraw",
                "spaceNameDraw", "dollarNameDraw", "shadowedGlobalThisDraw", "initAccessorDraw",
                "replacedByCallDraw", "replacedByDecorateDraw"].forEach(method => {
                expect(rowsWithMethod(method).length).withContext(method).toBe(0);
            });
            const expected = {
                "options_and_members.js:2:18": "it is assigned to a variable that holds another value too",
                "options_and_members.js:5:14": "it is assigned to a variable that holds another value too",
                "options_and_members.js:29:62": "a NativeClass name the static binding generator cannot generate a Java class under (com.example.1Widget)",
                "options_and_members.js:32:62": "a NativeClass name the static binding generator cannot generate a Java class under (com.example.class)",
                "options_and_members.js:35:63": "which the runtime rejects",
                "options_and_members.js:38:69": "a NativeClass name the static binding generator cannot generate a Java class under (com.example.Dollar$Widget)",
                "options_and_members.js:99:34": "it has an init() method",
                "options_and_members.js:112:22": "it is assigned to a variable that holds another value too",
                "options_and_members.js:125:26": "it is assigned to a variable that holds another value too",
            };
            Object.keys(expected).forEach(site => {
                expect(warningAt(site).filter(warning => warning.indexOf(expected[site]) > -1).length).withContext(site).toBe(1);
            });
        });

        it("explains every class it does not prebuild, and every interfaces it reads the legacy way", function () {
            const expected = {
                "problems.js:2:1": "class Undecorated extends android.view.View but is not decorated with NativeClass",
                "problems.js:5:38": "an anonymous class declares its interfaces as a static interfaces, which is deprecated",
                "legacy_interfaces.js:7:22": "class AssignedStatic declares its interfaces as a static interfaces, which is deprecated",
                "legacy_interfaces.js:14:27": "class DecoratedInterfaces declares its interfaces as an interfaces on its prototype",
                "legacy_interfaces.js:21:1": "class SyntaxInterfaces declares its interfaces as an interfaces on its prototype",
                "legacy_interfaces.js:26:1": "class PrototypeAssigned declares its interfaces as an interfaces on its prototype",
                "legacy_interfaces.js:35:1": "class StaticBlock declares its interfaces as a static interfaces, which is deprecated",
                "legacy_interfaces.js:31:90": "an anonymous class has a static interfaces, which is ignored because NativeClass({ android: { interfaces } }) sets its interfaces",
                "problems.js:9:56": "it has a NativeClass name that is not a string literal",
                "problems.js:12:30": "it has members with computed names",
                "problems.js:16:72": "the prebuilt class com.example.NamedComputed",
                "problems.js:20:30": "it has an init() method",
                "problems.js:24:27": "is decorated with NativeClass but extends Parent",
                "problems.js:27:82": "it has android.interfaces the static binding generator cannot name (someInterface)",
                "problems.js:30:91": "it has a top-level NativeClass interfaces option",
            };
            Object.keys(expected).forEach(site => {
                const found = warningAt(site);
                expect(found.length).withContext(site).toBe(1);
                expect(found[0] || "").withContext(site).toContain(expected[site]);
            });
        });

        it("generates the classes under the names the runtime looks them up by", function () {
            expect(generated(/com\/example\/LegacyNamed\.java$/).length).toBe(1);
            expect(generated(/com\/example\/SyntaxNamed\.java$/).length).toBe(1);
            expect(generated(/com\/example\/Minified\.java$/).length).toBe(1);
            const bare = generated(/com\/tns\/gen\/android\/view\/View_tsc_legacy_[0-9a-f]{6}_16_18_LegacyBare\.java$/);
            expect(bare.length).toBe(1);
            const source = bare.length ? fs.readFileSync(bare[0], "utf-8") : "";
            expect(source).toContain("extends android.view.View");
            expect(source).toContain("com.tns.Runtime.initInstance(this, \"");
            const named = generated(/com\/example\/LegacyNamed\.java$/);
            expect(named.length ? fs.readFileSync(named[0], "utf-8") : "").toContain("android.view.View.OnClickListener");
        });

        it("finds NativeClass through decorator helpers a bundler renamed", function () {
            const expected = {
                renamedControlDraw: ["com.example.RenamedControl", ""],
                rollupRenamedDraw: ["com.example.RollupRenamed", ""],
                esbuildRenamedDraw: ["com.example.EsbuildRenamed", ""],
                renamedDecorateClassDraw: ["com.example.RenamedDecorateClass", ""],
                renamedInterfacesDraw: ["com.example.RenamedInterfaces", "android.view.View.OnClickListener"],
                renamedEsDecorateDraw: ["com.example.RenamedEsDecorate", ""],
            };
            Object.keys(expected).forEach(method => {
                const found = rowsWithMethod(method);
                expect(found.length).withContext(method).toBe(1);
                const row = found[0] || [];
                expect([row[0], row[6], row[7], row[8]]).withContext(method)
                    .toEqual(["android.view.View", expected[method][0], "renamed_helpers.mjs", expected[method][1]]);
            });
        });

        it("binds the options and interfaces nothing can change before the runtime reads them", function () {
            const expected = {
                ownProtoKeyDraw: ["com.example.OwnProtoKey", ""],
                sharedOptionsDraw: ["com.example.SharedOptions", "android.view.View.OnClickListener"],
                sharedAndroidDraw: ["com.example.SharedAndroid", "android.view.View.OnClickListener"],
                eagerBeforeDraw: ["com.example.EagerBefore", "android.view.View.OnClickListener"],
                lazyAfterDraw: ["com.example.LazyAfter", "android.view.View.OnClickListener"],
                eagerInnerInterfacesDraw: ["com.example.EagerInnerInterfaces", "android.view.View.OnClickListener"],
                eagerDecoratedDraw: ["com.example.EagerDecorated", "android.view.View.OnClickListener"],
                sharedListDraw: ["com.example.SharedList", "android.view.View.OnClickListener"],
                deepSharedDraw: ["com.example.DeepShared", "android.view.View.OnClickListener"],
                ownListDraw: ["com.example.OwnList", "android.view.View.OnClickListener"],
                ownPrototypeListDraw: ["com.example.OwnPrototypeList", "android.view.View.OnLongClickListener"],
                ownDecoratedDraw: ["com.example.OwnDecorated", "android.view.View.OnClickListener"],
                syntaxDecoratedDraw: ["com.example.SyntaxDecorated", "android.view.View.OnLongClickListener"],
            };
            Object.keys(expected).forEach(method => {
                const found = rowsWithMethod(method);
                expect(found.length).withContext(method).toBe(1);
                const row = found[0] || [];
                expect([row[6], row[8]]).withContext(method).toEqual(expected[method]);
            });
        });

        it("prebuilds from the options and interfaces the source states, which the runtime checks as the class registers", function () {
            const listener = "android.view.View.OnClickListener";
            const longListener = "android.view.View.OnLongClickListener";
            const expected = {
                // The prototype of an options object is not read.
                protoAndroidDraw: ["com.example.ProtoAndroid", ""],
                protoOptionsDraw: ["", ""],
                // Options and lists held by constants are read as initialized.
                mutatedAndroidDraw: ["com.example.MutatedAndroid", listener],
                mutatedOptionsDraw: ["com.example.MutatedOptions", ""],
                heldAndroidDraw: ["com.example.HeldAndroid", listener],
                heldListDraw: ["com.example.HeldList", listener],
                assignedListDraw: ["com.example.AssignedList", listener],
                fieldListDraw: ["com.example.FieldList", listener],
                otherHeldDraw: ["com.example.OtherHeld", listener],
                helperListDraw: ["com.example.HelperList", listener],
                decoratorListDraw: ["com.example.DecoratorList", listener],
                mutatedListDraw: ["com.example.MutatedList", listener],
                // A legacy interfaces is read wherever the source sets it, however the class registers.
                eagerAfterDraw: ["com.example.EagerAfter", listener],
                eagerPrototypeAfterDraw: ["com.example.EagerPrototypeAfter", listener],
                eagerUnknownDraw: ["com.example.EagerUnknown", listener],
                eagerOuterInterfacesDraw: ["com.example.EagerOuterInterfaces", listener],
                eagerListOrderDraw: ["com.example.EagerListOrder", listener],
                // Set more than once: the last in the source, the static one over the prototype's.
                protoTwiceDraw: ["com.example.ProtoTwice", longListener],
                decoratedThenAssignedDraw: ["com.example.DecoratedThenAssigned", longListener],
                staticOutsideDraw: ["", longListener],
            };
            Object.keys(expected).forEach(method => {
                const found = rowsWithMethod(method);
                expect(found.length).withContext(method).toBe(1);
                const row = found[0] || [];
                expect([row[6], row[8]]).withContext(method).toEqual(expected[method]);
            });
            expect(warnings.filter(warning => warning.indexOf("option_sources.js:") > -1 &&
                warning.indexOf("instead of prebuilt") > -1)).toEqual([]);
        });

        it("prebuilds with the lists and options a spread takes from the same file, each interface once", function () {
            const click = "android.view.View.OnClickListener";
            const longClick = "android.view.View.OnLongClickListener";
            const hover = "android.view.View.OnHoverListener";
            const expected = {
                spreadListsDraw: ["com.example.SpreadLists", [click, longClick, hover].join(",")],
                nestedSpreadDraw: ["com.example.NestedSpread", [click, longClick, hover].join(",")],
                staticSpreadDraw: ["com.example.StaticSpread", [longClick, hover].join(",")],
                legacySpreadDraw: ["com.example.LegacySpread", [click, longClick].join(",")],
                anonymousSpreadDraw: ["", [longClick, hover].join(",")],
                spreadOptionsDraw: ["com.example.SpreadOptions", [click, longClick].join(",")],
                overriddenSpreadDraw: ["com.example.OverriddenSpread", [longClick, hover].join(",")],
                overridingSpreadDraw: ["com.example.FromSpread", ""],
            };
            Object.keys(expected).forEach(method => {
                const found = rowsWithMethod(method);
                expect(found.length).withContext(method).toBe(1);
                const row = found[0] || [];
                expect([row[6], row[8]]).withContext(method).toEqual(expected[method]);
            });
        });

        it("reads a constant spread many times over once", function () {
            expect([rowsWithMethod("doubledDraw").length, (rowsWithMethod("doubledDraw")[0] || [])[6]]).toEqual([1, "com.example.Doubled"]);
            const list = rowsWithMethod("doubledListDraw")[0] || [];
            expect([list[6], list[8]]).toEqual(["com.example.DoubledList", "android.view.View.OnClickListener"]);
        });

        it("reads a constant the same wherever the file first reaches it", function () {
            const expected = {
                shallowDraw: ["com.example.Shallow", ""],
                shallowListDraw: ["com.example.ShallowList", "android.view.View.OnClickListener"],
            };
            Object.keys(expected).forEach(method => {
                const found = rowsWithMethod(method);
                expect(found.length).withContext(method).toBe(1);
                const row = found[0] || [];
                expect([row[6], row[8]]).withContext(method).toEqual(expected[method]);
            });
            ["tooDeepDraw", "tooDeepListDraw"].forEach(method => {
                expect(rowsWithMethod(method).length).withContext(method).toBe(0);
            });
            expect(warningAt("spread_limits.js:37:38").join("\n")).toContain("NativeClass options built with a spread, a method or a computed key");
            expect(warningAt("spread_limits.js:77:108").join("\n")).toContain("android.interfaces the static binding generator cannot name (shallowList");
        });

        it("names an entry it cannot resolve once, however many spreads repeat it", function () {
            expect(rowsWithMethod("unnamedDoubledDraw").length).toBe(0);
            const found = warningAt("spread_limits.js:110:110");
            expect(found.length).toBe(1);
            expect(found[0] || "").toContain("android.interfaces the static binding generator cannot name (<CallExpression>);");
        });

        it("does not prebuild a class whose spread it cannot follow in the same file", function () {
            ["importedSpreadDraw", "reassignedSpreadDraw", "calledSpreadDraw", "mixedSpreadDraw",
                "importedOptionsDraw", "methodOptionsDraw"].forEach(method => {
                expect(rowsWithMethod(method).length).withContext(method).toBe(0);
            });
            const expected = {
                "spreads.js:40:125": "it has android.interfaces the static binding generator cannot name (external.INTERFACES)",
                "spreads.js:45:120": "it has android.interfaces the static binding generator cannot name (reassigned)",
                "spreads.js:48:123": "it has android.interfaces the static binding generator cannot name (<CallExpression>)",
                "spreads.js:52:105": "it has android.interfaces the static binding generator cannot name (external.Listener)",
                "spreads.js:55:97": "it has NativeClass options built with a spread, a method or a computed key",
                "spreads.js:59:56": "it has NativeClass options built with a spread, a method or a computed key",
            };
            Object.keys(expected).forEach(site => {
                const found = warningAt(site);
                expect(found.length).withContext(site).toBe(1);
                expect(found[0] || "").withContext(site).toContain(expected[site]);
            });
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

        it("Generated metadata for bindings should return the JavaProxy name when a bundler renamed __extends or __decorate", function (done) {
            let input = path.normalize(path.join(prefix, "decorated_extends_renamed", "app")),
                generatedJavaClassesRoot = path.normalize(path.join(prefix, "decorated_extends_renamed", "src", "main", "java"));

            clearOutput();

            execGradle(input, generatedJavaClassesRoot, function (error, stdout, stderr) {
                if (error) {
                    console.error(`exec error: ${error}`);
                    return done.fail(error);
                }

                logExecResult(stdout, stderr)

                let rows = fs.readFileSync(sbgBindingOutoutFile, "utf-8").toString().trim().split('\n').map(line => line.split("*"));
                let byName = {};
                for (let row of rows) {
                    byName[row[6]] = row;
                }

                expect(Object.keys(byName).sort()).toEqual([
                    "org.example.ControlActivity",
                    "org.example.InnerRunnable",
                    "org.example.OuterActivity",
                    "org.example.OuterRenamedActivity",
                    "org.example.RenamedDecorateActivity",
                    "org.example.RenamedExtendsActivity"
                ]);
                expect((byName["org.example.InnerRunnable"] || [])[0]).toBe("java.lang.Object");
                for (let name in byName) {
                    if (name === "org.example.InnerRunnable") {
                        continue;
                    }
                    expect(byName[name][0]).withContext(name).toBe("android.app.Activity");
                    expect(byName[name][1]).withContext(name).toBeFalsy();
                }
                expect((byName["org.example.RenamedExtendsActivity"] || [])[5]).toBe("onCreate");
                expect((byName["org.example.RenamedExtendsActivity"] || [])[8]).toBe("android.view.View.OnClickListener");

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

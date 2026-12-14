// Type-checks the expected output against the published Android platform typings.
//
// The generated declarations must never contain syntax or grammar errors (TS1xxx). The Kotlin
// fixture must type-check cleanly as well, in its global and ns:native module forms, each
// with and without --generics, one library's module form under --per-library and its package
// split across two libraries, and so must each output's android-declarations.d.ts next to
// the platform's. The module form is checked through a usage file that mixes module imports with
// the global aliases. The AndroidX
// output is generated without --super, so the generator cannot repeat the overloads of the
// platform classes it extends; only its syntax is checked. The ns:interop declarations two module
// form outputs write must merge with each other, with a global form output's, with the runtime's
// and with older androidNative.Array forms, and alone they must still declare androidNative.Array.
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const platform = path.join(here, "node_modules/@nativescript/types-android/lib/android");

const moduleFilesOf = (dir) => fs
    .readdirSync(path.join(here, dir))
    .filter((file) => /^(ns|global)!.*\.d\.ts$/.test(file))
    .sort()
    .map((file) => `${dir}/${file}`);
const modules = "../expected-output/kotlin-fixture-modules";
const moduleFiles = moduleFilesOf(modules);
const moduleGenericsFiles = moduleFilesOf("../expected-output/kotlin-fixture-modules-generics");
const moduleDeclarations = `${modules}/android-declarations.d.ts`;
// A second module form output, such as a library's next to the platform's, writes the same file.
const moduleDeclarationsCopy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dts-typecheck-")), "android-declarations.d.ts");
fs.copyFileSync(path.join(here, moduleDeclarations), moduleDeclarationsCopy);

const checks = [
    { files: ["../expected-output/kotlin-fixture/android.d.ts"], allErrors: true },
    { files: ["../expected-output/kotlin-fixture-generics/android.d.ts"], allErrors: true },
    { files: ["../expected-output/android.d.ts"], allErrors: false },
    // A library's file alone, then with another library's next to it.
    { files: ["../expected-output/per-library/android!kotlin-fixture.d.ts"], allErrors: true },
    {
        files: ["../expected-output/per-library/android!kotlin-fixture.d.ts", "../expected-output/per-library/android!collection.d.ts"],
        allErrors: false,
    },
    {
        files: [...moduleFiles, "ns-native-usage.ts"],
        extraRoots: ["ns-native-bridge.d.ts"],
        allErrors: true,
    },
    {
        files: [...moduleGenericsFiles, "ns-native-usage.ts"],
        extraRoots: ["ns-native-bridge.d.ts"],
        allErrors: true,
    },
    // A library's module form, and the fixture's package split across two libraries.
    {
        files: [...moduleFilesOf("../expected-output/per-library-modules").filter((file) => file.includes("kotlin-fixture")), "ns-native-usage.ts"],
        extraRoots: ["ns-native-bridge.d.ts"],
        allErrors: true,
    },
    {
        files: [...moduleFilesOf("../expected-output/split-package"), "ns-native-usage.ts"],
        extraRoots: ["ns-native-bridge.d.ts"],
        allErrors: true,
    },
    {
        declarations: moduleDeclarations,
        files: ["../expected-output/kotlin-fixture/android-declarations.d.ts", "ns-interop-runtime.d.ts", "interop-merge.ts"],
        extraRoots: [moduleDeclarationsCopy, "legacy-declarations.d.ts"],
        allErrors: true,
    },
    {
        declarations: moduleDeclarations,
        files: ["java-array-alias.ts"],
        withoutPlatform: true,
        allErrors: true,
    },
];

let failed = false;
for (const check of checks) {
    const files = check.files.map((file) => path.resolve(here, file));
    const declarations = check.declarations
        ? path.resolve(here, check.declarations)
        : path.join(path.dirname(files[0]), "android-declarations.d.ts");
    const program = ts.createProgram({
        rootNames: [
            ...(check.withoutPlatform ? [] : [
                path.join(platform, "android-declarations.d.ts"),
                path.join(platform, "android-platform-37.d.ts"),
            ]),
            declarations,
            ...(check.extraRoots ?? []).map((file) => path.resolve(here, file)),
            ...files,
        ],
        options: { noEmit: true, strict: true, skipLibCheck: false, noResolve: true, lib: ["lib.es2020.d.ts"], types: [] },
    });

    const checked = [[declarations, true], ...files.map((file) => [file, check.allErrors])];
    for (const [file, allErrors] of checked) {
        const source = program.getSourceFile(file);
        const diagnostics = [
            ...program.getSyntacticDiagnostics(source),
            ...program.getSemanticDiagnostics(source),
        ].filter((d) => allErrors || d.code < 2000);

        const name = path.relative(here, file);
        for (const d of diagnostics) {
            const { line, character } = source.getLineAndCharacterOfPosition(d.start ?? 0);
            console.log(`${name}(${line + 1},${character + 1}): TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
        }
        console.log(`${name}: ${diagnostics.length} error(s)`);
        failed ||= diagnostics.length > 0;
    }
}
process.exit(failed ? 1 : 0);

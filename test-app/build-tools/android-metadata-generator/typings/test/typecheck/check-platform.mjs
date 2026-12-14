// Type-checks the platform typings platform-typings.sh writes: node check-platform.mjs <out>.
//
// Every set of each variant must check without errors, declarations included, alone and with
// the usage files: the global spelling for both variants, and the ns:native imports for the
// module variant. legacy-declarations.d.ts stands in for the android-declarations.d.ts that
// @nativescript/types-android keeps by hand; it is not the generator's, so it is not checked.
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(process.argv[2] ?? "");

let failed = false;
let checked = 0;
for (const variant of ["global", "modules"]) {
    const android = path.join(out, variant, "lib", "android");
    const sets = fs.readdirSync(android)
        .map((file) => /^android-platform-(.+?)\.d\.ts$/.exec(file)?.[1])
        .filter((name) => name && !name.endsWith(".globals"));
    if (sets.length === 0) {
        console.log(`${variant}: no platform typings in ${android}`);
        failed = true;
    }
    for (const name of sets) {
        const platform = path.join(android, `android-platform-${name}.d.ts`);
        const legacy = path.join(here, "legacy-declarations.d.ts");
        const rootNames = [legacy, platform, path.join(here, "platform-usage.ts")];
        if (variant === "modules") {
            rootNames.push(
                path.join(android, "ns-native-declarations.d.ts"),
                path.join(android, `android-platform-${name}.globals.d.ts`),
                path.join(here, "platform-module-usage.ts"),
            );
        }
        const program = ts.createProgram({
            rootNames,
            options: {
                noEmit: true, strict: true, skipLibCheck: false, noResolve: true, types: [],
                lib: ["lib.es2020.d.ts"], module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
            },
        });
        const diagnostics = [
            ...program.getOptionsDiagnostics(),
            ...program.getGlobalDiagnostics(),
            ...rootNames.filter((file) => file !== legacy).flatMap((file) => {
                const source = program.getSourceFile(file);
                return [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)];
            }),
        ];
        for (const d of diagnostics.slice(0, 20)) {
            const where = d.file ? `${path.basename(d.file.fileName)}(${d.file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1})` : "";
            console.log(`${where}: TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
        }
        console.log(`${variant}/android-${name}: ${diagnostics.length} error(s)`);
        failed ||= diagnostics.length > 0;
        checked++;
    }
}
process.exit(failed || checked === 0 ? 1 : 0);

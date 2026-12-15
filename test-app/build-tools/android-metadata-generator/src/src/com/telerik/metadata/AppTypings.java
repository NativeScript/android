package com.telerik.metadata;

import com.telerik.InputParameters;
import com.telerik.dts.ClassMap;
import com.telerik.dts.FileHelper;
import com.telerik.dts.Library;
import com.telerik.metadata.parsing.NativeClassDescriptor;
import com.telerik.metadata.parsing.bytecode.classes.NativeClassBytecodeDescriptor;
import com.telerik.metadata.security.classes.SecuredClassRepository;

import org.apache.bcel.classfile.JavaClass;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Typings for every class of the app the metadata was just built for, the platform's included, a file
 * per library, declaring only what that metadata exposes. The runtime's own classes are referred to
 * but not declared.
 */
final class AppTypings {
    enum Format {
        /** ns:native modules only: {@code ns!<library>.d.ts} and index.d.ts. */
        MODULES,
        /** Global declarations only, {@code android!<library>.d.ts}, with android.d.ts referencing them all. */
        GLOBAL,
        /**
         * MODULES, plus their global aliases ({@code global!<library>.d.ts}, globals.d.ts) and GLOBAL's file
         * names referencing those aliases, so a project that references them gets both forms.
         */
        MODULE_GLOBAL_COMPAT;

        static Format parse(String value) {
            switch (value.toLowerCase(Locale.ROOT)) {
                case "modules":
                    return MODULES;
                case "global":
                    return GLOBAL;
                case "moduleglobalcompat":
                    return MODULE_GLOBAL_COMPAT;
                default:
                    throw new IllegalArgumentException("Unknown typings format '" + value + "': use modules, global or moduleGlobalCompat.");
            }
        }
    }

    private static final String ENTRY_FILE_NAME = "android.d.ts";
    private static final String LEGACY_PREFIX = "android!";
    private static final String GLOBAL_PREFIX = "global!";

    // The runtime's classes, including the bindings it generates, and the HTTP server and dex writer
    // it embeds.
    private static final String[] RUNTIME_PACKAGES = { "com.tns.", "fi.iki.elonen.", "org.ow2.asmdex." };

    private AppTypings() {
    }

    /**
     * @param librariesFile lines of a path, the library name its typings file is named after and what
     *                      the file's header shows, tab separated: a jar or class directory belongs to
     *                      the longest path it is under. Paths it lacks are named after their file.
     */
    static void write(File outputDir, File librariesFile, Format format) throws Exception {
        Map<String, Library> libraries = readLibraries(librariesFile);

        List<com.telerik.dts.ClassMapProvider> inputs = new ArrayList<>();
        List<com.telerik.dts.ClassMapProvider> supers = new ArrayList<>();
        for (ClassMapProvider provider : SecuredClassRepository.INSTANCE.getProviders()) {
            Map<String, JavaClass> declared = new HashMap<>();
            Map<String, JavaClass> referred = new HashMap<>();
            for (Map.Entry<String, NativeClassDescriptor> entry : provider.getClassMap().entrySet()) {
                if (!(entry.getValue() instanceof NativeClassBytecodeDescriptor)) {
                    continue;
                }
                JavaClass bytecode = ((NativeClassBytecodeDescriptor) entry.getValue()).getBytecode();
                (isRuntime(entry.getKey()) ? referred : declared).put(entry.getKey(), bytecode);
            }
            if (!declared.isEmpty()) {
                inputs.add(new ClassMap(provider.getPath(), declared, libraryOf(provider.getPath(), libraries)));
            }
            if (!referred.isEmpty()) {
                supers.add(new ClassMap(provider.getPath(), referred));
            }
        }

        if (!outputDir.isDirectory() && !outputDir.mkdirs()) {
            throw new IllegalStateException("Cannot create the typings directory " + outputDir);
        }
        removeGeneratedFiles(outputDir);

        InputParameters parameters = new InputParameters();
        parameters.setOutputDir(outputDir);
        parameters.setPerLibrary(true);
        parameters.setNsNativeModules(format != Format.GLOBAL);
        parameters.setGlobalAliases(format == Format.MODULE_GLOBAL_COMPAT);
        new com.telerik.dts.Generator().start(parameters, inputs, supers, ExposedApi.fromLastBuild());

        if (format == Format.GLOBAL) {
            writeEntry(outputDir, libraryFiles(outputDir, LEGACY_PREFIX));
        } else if (format == Format.MODULE_GLOBAL_COMPAT) {
            writeEntry(outputDir, Collections.singletonList("globals.d.ts"));
            for (String globalFile : libraryFiles(outputDir, GLOBAL_PREFIX)) {
                String library = globalFile.substring(GLOBAL_PREFIX.length());
                writeReferences(new File(outputDir, LEGACY_PREFIX + library), Collections.singletonList(globalFile));
            }
        }
    }

    private static void writeEntry(File outputDir, List<String> files) throws IOException {
        writeReferences(new File(outputDir, ENTRY_FILE_NAME), files);
    }

    private static void writeReferences(File file, List<String> referenced) throws IOException {
        StringBuilder content = new StringBuilder();
        for (String name : referenced) {
            content.append("/// <reference path=\"./").append(name).append("\" />\n");
        }
        Files.write(file.toPath(), content.toString().getBytes(StandardCharsets.UTF_8));
    }

    private static List<String> libraryFiles(File outputDir, String prefix) {
        List<String> names = new ArrayList<>();
        File[] files = outputDir.listFiles((dir, name) -> name.startsWith(prefix) && name.endsWith(".d.ts"));
        if (files != null) {
            for (File file : files) {
                names.add(file.getName());
            }
        }
        Collections.sort(names);
        return names;
    }

    private static Map<String, Library> readLibraries(File librariesFile) throws IOException {
        Map<String, Library> libraries = new LinkedHashMap<>();
        if (librariesFile == null || !librariesFile.isFile()) {
            return libraries;
        }
        for (String line : Files.readAllLines(librariesFile.toPath(), StandardCharsets.UTF_8)) {
            String[] parts = line.split("\t");
            if (parts.length == 3) {
                libraries.put(normalize(parts[0]), new Library(parts[1], parts[2]));
            }
        }
        return libraries;
    }

    private static Library libraryOf(String path, Map<String, Library> libraries) {
        String normalized = normalize(path);
        String bestPath = null;
        for (String libraryPath : libraries.keySet()) {
            boolean contains = normalized.equals(libraryPath) || normalized.startsWith(libraryPath + "/");
            if (contains && (bestPath == null || libraryPath.length() > bestPath.length())) {
                bestPath = libraryPath;
            }
        }
        return bestPath != null ? libraries.get(bestPath) : Library.fromPath(path);
    }

    private static String normalize(String path) {
        String normalized = path.replace('\\', '/');
        return normalized.endsWith("/") ? normalized.substring(0, normalized.length() - 1) : normalized;
    }

    // Files of libraries the app no longer depends on would otherwise stay and still be included, the
    // global form clashes with the module form's global aliases, and the generator appends to the
    // declarations file rather than replacing it.
    private static void removeGeneratedFiles(File outputDir) throws IOException {
        List<String> generated = Arrays.asList(ENTRY_FILE_NAME, "index.d.ts", "globals.d.ts",
                FileHelper.DEFAULT_DECLARATIONS_FILE_NAME);
        File[] files = outputDir.listFiles((dir, name) -> generated.contains(name) || (name.endsWith(".d.ts")
                && (name.startsWith("android!") || name.startsWith("ns!") || name.startsWith("global!"))));
        if (files == null) {
            return;
        }
        for (File file : files) {
            Files.delete(file.toPath());
        }
    }

    private static boolean isRuntime(String className) {
        for (String runtimePackage : RUNTIME_PACKAGES) {
            if (className.startsWith(runtimePackage)) {
                return true;
            }
        }
        return false;
    }
}

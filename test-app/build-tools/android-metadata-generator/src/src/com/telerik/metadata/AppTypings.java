package com.telerik.metadata;

import com.telerik.InputParameters;
import com.telerik.dts.ClassMap;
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
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Typings for every class of the app the metadata was just built for, the platform's included, as
 * ns:native modules a file per library, declaring only what that metadata exposes. The runtime's own
 * classes are referred to but not declared.
 */
final class AppTypings {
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
    static void write(File outputDir, File librariesFile) throws Exception {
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
        removeLibraryFiles(outputDir);

        InputParameters parameters = new InputParameters();
        parameters.setOutputDir(outputDir);
        parameters.setPerLibrary(true);
        parameters.setNsNativeModules(true);
        new com.telerik.dts.Generator().start(parameters, inputs, supers, ExposedApi.fromLastBuild());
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

    // Files of libraries the app no longer depends on would otherwise stay and still be included, and
    // android! files, the global form, clash with the module form's global aliases.
    private static void removeLibraryFiles(File outputDir) throws IOException {
        File[] files = outputDir.listFiles((dir, name) -> name.endsWith(".d.ts")
                && (name.startsWith("android!") || name.startsWith("ns!") || name.startsWith("global!")));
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

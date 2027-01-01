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
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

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
    private static final List<String> ENTRY_FILE_NAMES = Arrays.asList(ENTRY_FILE_NAME, "index.d.ts", "globals.d.ts");
    private static final String LEGACY_PREFIX = "android!";
    private static final String NS_PREFIX = "ns!";
    private static final String GLOBAL_PREFIX = "global!";
    private static final Pattern REFERENCE_LINE = Pattern.compile("///\\s*<reference\\s+path=\"(?:\\./)?([^\"/]+)\"\\s*/>");

    // The runtime's classes, including the bindings it generates, and the HTTP server and dex writer
    // it embeds.
    private static final String[] RUNTIME_PACKAGES = { "com.tns.", "fi.iki.elonen.", "org.ow2.asmdex." };

    private AppTypings() {
    }

    /**
     * @param librariesFile lines of a path, the library name its typings file is named after and what
     *                      the file's header shows, tab separated: a jar or class directory belongs to
     *                      the longest path it is under. Paths it lacks are named after their file.
     * @param nativeTypings a folder with the module of each C library, or null.
     */
    static void write(File outputDir, File librariesFile, Format format, File nativeTypings) throws Exception {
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
        removeGeneratedFiles(outputDir, format);

        InputParameters parameters = new InputParameters();
        parameters.setOutputDir(outputDir);
        parameters.setPerLibrary(true);
        parameters.setNsNativeModules(format != Format.GLOBAL);
        parameters.setGlobalAliases(format == Format.MODULE_GLOBAL_COMPAT);
        new com.telerik.dts.Generator().start(parameters, inputs, supers, ExposedApi.fromLastBuild());

        // C libraries have no global form.
        if (nativeTypings != null && format != Format.GLOBAL) {
            addNativeTypings(outputDir, nativeTypings);
        }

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

    private static void addNativeTypings(File outputDir, File nativeTypings) throws IOException {
        StringBuilder references = new StringBuilder();
        for (String name : libraryFiles(nativeTypings, NS_PREFIX)) {
            Files.copy(new File(nativeTypings, name).toPath(), new File(outputDir, name).toPath(), StandardCopyOption.REPLACE_EXISTING);
            references.append("/// <reference path=\"./").append(name).append("\" />\n");
        }
        // References only count above everything that is not a comment.
        File index = new File(outputDir, "index.d.ts");
        String content = new String(Files.readAllBytes(index.toPath()), StandardCharsets.UTF_8);
        Files.write(index.toPath(), (references + content).getBytes(StandardCharsets.UTF_8));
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

    private static List<String> libraryFiles(File outputDir, String prefix) throws IOException {
        List<String> names = new ArrayList<>();
        for (File file : list(outputDir)) {
            if (isLibraryFile(file.getName(), prefix)) {
                names.add(file.getName());
            }
        }
        Collections.sort(names);
        return names;
    }

    private static File[] list(File dir) throws IOException {
        File[] files = dir.listFiles();
        if (files == null) {
            throw new IOException("Cannot list the typings directory " + dir);
        }
        return files;
    }

    private static boolean isLibraryFile(String name, String prefix) {
        return name.startsWith(prefix) && name.endsWith(".d.ts");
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
    // one form's files clash with another's. The declarations file differs between forms and the
    // generator only appends to it. The entry files have common names, so one is only removed when it
    // holds nothing but references to generated files: the user may have written it, and a build
    // that would write over such a file fails before changing anything.
    private static void removeGeneratedFiles(File outputDir, Format format) throws IOException {
        File[] files = list(outputDir);
        List<File> generated = new ArrayList<>();
        for (File file : files) {
            String name = file.getName();
            if (isGeneratedLibraryFile(name) || name.equals(FileHelper.DEFAULT_DECLARATIONS_FILE_NAME)) {
                generated.add(file);
            } else if (ENTRY_FILE_NAMES.contains(name) && file.isFile()) {
                if (referencesGeneratedFilesOnly(file)) {
                    generated.add(file);
                } else if (entryFilesWritten(format).contains(name)) {
                    throw new IllegalStateException(file + " was not generated, and this typings format writes "
                            + name + ". Move it, or write the typings to another directory.");
                }
            }
        }
        for (File file : generated) {
            Files.delete(file.toPath());
        }
    }

    private static List<String> entryFilesWritten(Format format) {
        switch (format) {
            case GLOBAL:
                return Collections.singletonList(ENTRY_FILE_NAME);
            case MODULE_GLOBAL_COMPAT:
                return ENTRY_FILE_NAMES;
            default:
                return Collections.singletonList("index.d.ts");
        }
    }

    private static boolean isGeneratedLibraryFile(String name) {
        return isLibraryFile(name, LEGACY_PREFIX) || isLibraryFile(name, NS_PREFIX) || isLibraryFile(name, GLOBAL_PREFIX);
    }

    private static boolean referencesGeneratedFilesOnly(File file) throws IOException {
        List<String> lines;
        try {
            lines = Files.readAllLines(file.toPath(), StandardCharsets.UTF_8);
        } catch (CharacterCodingException e) {
            return false;
        }
        for (String line : lines) {
            String trimmed = line.trim();
            // index.d.ts ends with the generics information, as `//<class>:<count>` comments.
            if (trimmed.isEmpty() || (trimmed.startsWith("//") && !trimmed.startsWith("///"))) {
                continue;
            }
            Matcher reference = REFERENCE_LINE.matcher(trimmed);
            if (!reference.matches()) {
                return false;
            }
            String referenced = reference.group(1);
            if (!isGeneratedLibraryFile(referenced) && !ENTRY_FILE_NAMES.contains(referenced)
                    && !referenced.equals(FileHelper.DEFAULT_DECLARATIONS_FILE_NAME)) {
                return false;
            }
        }
        return true;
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

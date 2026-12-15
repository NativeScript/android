package com.telerik.dts;

import com.telerik.InputParameters;
import com.telerik.Main;
import com.telerik.metadata.ClassDescriptors;
import com.telerik.metadata.ExposedApi;

import org.apache.bcel.classfile.JavaClass;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipInputStream;

/**
 * Created by plamen5kov on 6/17/16.
 */
public class Generator {

    private static File inputGenericsFile;
    private FileHelper fileHelper;
    private DtsApi dtsApi;
    private boolean allGenericImplements;
    private boolean skipDeclarations;
    private boolean classMode;
    private String outFileName;
    private String declarationsFileName;
    private boolean nsNativeModules;
    private boolean globalAliases;
    private boolean perLibrary;

    public void start(InputParameters inputParameters) throws Exception {
        init(inputParameters);

        loadJavaClasses(inputParameters.getInputJars());
        loadSuperClasses(inputParameters.getSuperJars());

        List<com.telerik.metadata.ClassMapProvider> classes = new ArrayList<>();
        for (ClassMapProvider provider : ClassRepo.providers()) {
            classes.add(ClassDescriptors.provider(provider.getPath(), provider.getClassMap()));
        }
        generate(ExposedApi.build(classes));
    }

    /**
     * Writes the typings of classes the metadata generator has read, which exposedApi describes the
     * metadata of. The supers are only referred to, as the --super jars are.
     */
    public void start(InputParameters inputParameters, List<ClassMapProvider> inputs, List<ClassMapProvider> supers, ExposedApi exposedApi) throws Exception {
        init(inputParameters);

        for (ClassMapProvider provider : inputs) {
            ClassRepo.cacheJarFile(provider);
        }
        for (ClassMapProvider provider : supers) {
            ClassRepo.cacheSuperJarFile(provider);
        }
        generate(exposedApi);
    }

    private void init(InputParameters inputParameters) throws Exception {
        Generator.inputGenericsFile = inputParameters.getInputGenerics();
        this.allGenericImplements = inputParameters.isAllGenericImplementsEnabled();
        this.skipDeclarations = inputParameters.getSkipDeclarations();
        this.classMode = inputParameters.getClassMode();
        this.fileHelper = new FileHelper(inputParameters.getOutputDir());
        this.dtsApi = new DtsApi(allGenericImplements, inputParameters);
        this.outFileName = FileHelper.DEFAULT_DTS_FILE_NAME;
        this.declarationsFileName = FileHelper.DEFAULT_DECLARATIONS_FILE_NAME;
        this.nsNativeModules = inputParameters.getNsNativeModules();
        this.globalAliases = inputParameters.getGlobalAliases();
        this.perLibrary = inputParameters.getPerLibrary();
    }

    private void generate(ExposedApi exposedApi) throws Exception {
        this.dtsApi.setExposedApi(exposedApi);
        ClassRepo.sortCachedProviders();

        if (nsNativeModules) {
            generateModules();
        } else if (perLibrary) {
            generateDtsPerLibrary();
        } else {
            generateDts();
        }
    }

    private static void loadGenerics() throws Exception {
        if(inputGenericsFile == null) {
            InputStream stream = Main.class.getClassLoader().getResourceAsStream("generics.txt");
            DtsApi.loadGenericsFromStream(stream);
        }
        if(inputGenericsFile != null){
            DtsApi.loadGenerics(inputGenericsFile);
        }
        DtsApi.loadGenericsFromClasses(ClassRepo.superClasses());
    }

    private void generateModules() throws Exception {
        loadGenerics();

        Map<String, Library> libraries = new HashMap<>();
        while (ClassRepo.hasNext()) {
            List<JavaClass> classFiles = ClassRepo.getNextClassGroup();
            if (perLibrary && !classFiles.isEmpty()) {
                Library library = ClassRepo.libraryOf(classFiles.get(0).getClassName());
                if (library == null) {
                    continue;
                }
                libraries.putIfAbsent(library.getName(), library);
                this.dtsApi.setLibrary(library.getName());
            }
            this.dtsApi.generateDtsContent(classFiles);
        }

        // Without --per-library every package is one unit, named after itself.
        Map<String, Map<String, StringBuilder2>> bodies = new TreeMap<>();
        Map<String, Map<String, List<NsNativeModules.Declaration>>> declarations = new TreeMap<>();
        for (Map.Entry<String, Map<String, StringBuilder2>> library : this.dtsApi.getPackageBodies().entrySet()) {
            for (Map.Entry<String, StringBuilder2> pkg : library.getValue().entrySet()) {
                String unit = perLibrary ? library.getKey() : pkg.getKey();
                bodies.computeIfAbsent(unit, k -> new TreeMap<>()).put(pkg.getKey(), pkg.getValue());
                List<NsNativeModules.Declaration> declared = this.dtsApi.getPackageDeclarations()
                        .getOrDefault(library.getKey(), Collections.emptyMap()).get(pkg.getKey());
                declarations.computeIfAbsent(unit, k -> new TreeMap<>())
                        .put(pkg.getKey(), declared != null ? declared : Collections.emptyList());
            }
        }

        Set<String> knownPackages = ClassRepo.knownPackages();
        Map<String, Set<String>> filesOfPackage = new HashMap<>();
        for (Map.Entry<String, Map<String, StringBuilder2>> unit : bodies.entrySet()) {
            for (String pkg : unit.getValue().keySet()) {
                knownPackages.add(pkg);
                filesOfPackage.computeIfAbsent(pkg, k -> new TreeSet<>()).add(NsNativeModules.moduleFileName(unit.getKey()));
            }
        }

        Set<String> moduleFiles = new LinkedHashSet<>();
        Set<String> globalFiles = new LinkedHashSet<>();
        for (Map.Entry<String, Map<String, StringBuilder2>> unit : bodies.entrySet()) {
            String moduleFileName = NsNativeModules.moduleFileName(unit.getKey());
            List<NsNativeModules.Module> modules = new ArrayList<>();
            Set<String> dependencies = new TreeSet<>();
            for (Map.Entry<String, StringBuilder2> pkg : unit.getValue().entrySet()) {
                NsNativeModules.Module module = new NsNativeModules.Module(pkg.getKey(),
                        DtsApi.replaceGenericsInText(pkg.getValue().toString()), knownPackages);
                modules.add(module);
                dependencies.addAll(module.dependencies);
            }
            Set<String> referencedFiles = new LinkedHashSet<>();
            for (String dependency : dependencies) {
                referencedFiles.addAll(filesOfPackage.getOrDefault(dependency, Collections.emptySet()));
            }
            referencedFiles.remove(moduleFileName);

            Library library = libraries.get(unit.getKey());
            String description = library != null ? library.getDescription() : null;
            this.fileHelper.writeToFile(NsNativeModules.moduleFile(description, modules, referencedFiles, !this.skipDeclarations),
                    moduleFileName, false);
            moduleFiles.add(moduleFileName);

            if (this.globalAliases) {
                String globalFileName = NsNativeModules.globalFileName(unit.getKey());
                this.fileHelper.writeToFile(NsNativeModules.globalFile(moduleFileName, declarations.get(unit.getKey()), knownPackages),
                        globalFileName, false);
                globalFiles.add(globalFileName);
            }
        }

        String serializedGenerics = DtsApi.serializeGenerics();
        this.fileHelper.writeToFile(NsNativeModules.indexFile(moduleFiles, serializedGenerics), "index.d.ts", false);
        if (this.globalAliases) {
            this.fileHelper.writeToFile(NsNativeModules.globalsFile(globalFiles), "globals.d.ts", false);
        }

        if (!this.skipDeclarations) {
            writeDeclarations();
        }
    }

    private void generateDts() throws Exception {
        loadGenerics();

        // Generated overloads and namespace merges trip lint rules no one can act on in this file.
        this.fileHelper.writeToFile("/* eslint-disable */\n", this.outFileName, false);
        if(!this.skipDeclarations) {
            this.fileHelper.writeToFile(String.format("/// <reference path=\"%s\"/>\n", this.declarationsFileName), this.outFileName, true);
        }

        while (ClassRepo.hasNext()) {
            List<JavaClass> classFiles = ClassRepo.getNextClassGroup();
            String generatedContent = this.dtsApi.generateDtsContent(classFiles);
            if (generatedContent.length() > 0) {
                this.fileHelper.writeToFile(generatedContent, this.outFileName, true);
            }
        }

        String content = this.fileHelper.readFileContent(this.outFileName);
        if(content != null) {
            String replacedContent = DtsApi.replaceGenericsInText(content);
            if(!content.equals(replacedContent)) {
                this.fileHelper.writeToFile(replacedContent, this.outFileName, false);
            }

            String serializedGenerics = DtsApi.serializeGenerics();
            if(!serializedGenerics.equals("")) {
                this.fileHelper.writeToFile(serializedGenerics, this.outFileName, true);
            }
        }

        if(!this.skipDeclarations) {
            this.writeDeclarations();
        }
    }

    private void generateDtsPerLibrary() throws Exception {
        loadGenerics();

        Map<String, Set<String>> classesByFile = new LinkedHashMap<>();
        while (ClassRepo.hasNext()) {
            List<JavaClass> classFiles = ClassRepo.getNextClassGroup();
            if (classFiles.isEmpty()) {
                continue;
            }
            Library library = ClassRepo.libraryOf(classFiles.get(0).getClassName());
            String generatedContent = this.dtsApi.generateDtsContent(classFiles);
            if (library == null || generatedContent.length() == 0) {
                continue;
            }

            String fileName = library.getFileName();
            if (!classesByFile.containsKey(fileName)) {
                // Generated overloads and namespace merges trip lint rules no one can act on in this file.
                StringBuilder header = new StringBuilder("/* eslint-disable */\n// ").append(library.getDescription()).append('\n');
                if (!this.skipDeclarations) {
                    header.append(String.format("/// <reference path=\"%s\"/>\n", this.declarationsFileName));
                }
                this.fileHelper.writeToFile(header.toString(), fileName, false);
                classesByFile.put(fileName, new HashSet<>());
            }
            this.fileHelper.writeToFile(generatedContent, fileName, true);
            for (JavaClass javaClass : classFiles) {
                classesByFile.get(fileName).add(javaClass.getClassName().replace('$', '.'));
            }
        }

        for (Map.Entry<String, Set<String>> file : classesByFile.entrySet()) {
            String fileName = file.getKey();
            String content = this.fileHelper.readFileContent(fileName);
            String replacedContent = DtsApi.replaceGenericsInText(content);
            if (!content.equals(replacedContent)) {
                this.fileHelper.writeToFile(replacedContent, fileName, false);
            }

            StringBuilder generics = new StringBuilder();
            for (Tuple<String, Integer> generic : DtsApi.generics) {
                if (file.getValue().contains(generic.x)) {
                    generics.append(String.format("//%s:%s\n", generic.x, generic.y));
                }
            }
            if (generics.length() > 0) {
                this.fileHelper.writeToFile("//Generics information:\n" + generics, fileName, true);
            }
        }

        if (!this.skipDeclarations) {
            this.writeDeclarations();
        }
    }

    private void writeDeclarations() {
        // Every output writes its own copy, and a program can include several (the platform's and each
        // library's), so these merge with each other and, for ns:native modules, with the runtime's
        // full ns:interop typings. An index signature declared twice does not merge; one inherited
        // from Record does.
        String[] declarations;
        if (nsNativeModules) {
            // A string-keyed optional brand keeps each options type weak, so an ordinary argument does
            // not match it, and unlike a unique symbol it can be declared in every copy of this file.
            String optionsDeclaration = "declare module \"ns:interop\" {\n"
                    + "\t/** The options a native subclass passes on to super() of a class with a no-argument constructor. The runtime's ns:interop typings add its keys. */\n"
                    + "\tinterface ClassOptions { readonly \"ns:interop.ClassOptions\"?: never }\n"
                    + "\t/** The options a native subclass passes on to super() of a class without a no-argument constructor: only the ones Java passes when it creates the instance. The runtime's ns:interop typings add its keys. */\n"
                    + "\tinterface NativeOptions { readonly \"ns:interop.NativeOptions\"?: never }\n"
                    + "}\n";
            // A heritage clause cannot name an import type, so the deprecated alias is declared from
            // inside the module, and it merges with the `class` and `interface` forms earlier
            // generators wrote.
            String arrayDeclaration = "declare module \"ns:interop/android\" {\n"
                    + "\t/** A Java array: `ns:interop/android`'s `newJavaArray` creates one, and Java methods take and return them. */\n"
                    + "\tinterface JavaArray<T> extends Record<number, T> { length: number; }\n"
                    + "\tglobal {\n"
                    + "\t\tnamespace androidNative {\n"
                    + "\t\t\t/** @deprecated Use `JavaArray` from `ns:interop/android`. */\n"
                    + "\t\t\tinterface Array<T> extends JavaArray<T> {}\n"
                    + "\t\t}\n"
                    + "\t}\n"
                    + "}\n";
            declarations = new String[] { optionsDeclaration, arrayDeclaration };
        } else {
            declarations = new String[] { "declare namespace androidNative {\tinterface Array<T> extends Record<number, T> { length: number; } }\n" };
        }

        for (String declaration : declarations) {
            String existingContent = this.fileHelper.readFileContent(this.declarationsFileName);
            if (existingContent == null || !existingContent.contains(declaration)) {
                this.fileHelper.writeToFile(declaration, this.declarationsFileName, true);
            }
        }
    }

    private void loadJavaClasses(List<File> jars) throws IOException {
        for (File file : jars) {
            if (file.exists()) {
                if (file.isFile() && file.getName().endsWith(".aar")) {
                    try {
                        ZipFile zipFile = new ZipFile(file);

                        Enumeration<? extends ZipEntry> entries = zipFile.entries();
                        while(entries.hasMoreElements()){
                            ZipEntry entry = entries.nextElement();
                            if (entry.getName().equals("classes.jar")) {
                                JarFile jar = JarFile.readJarInputStream(file.getAbsolutePath(), zipFile.getInputStream(entry));
                                ClassRepo.cacheJarFile(jar);
                                break;
                            }
                        }
                    } catch (Exception e) {
                        e.printStackTrace();
                    }
                }
                if (file.isFile() && file.getName().endsWith(".jar")) {
                    JarFile jar = JarFile.readJar(file.getAbsolutePath());
                    ClassRepo.cacheJarFile(jar);
                } else if (file.isDirectory()) {
                    if(this.classMode) {
                        ClassDirectrory dir = ClassDirectrory.readDirectory(file.getAbsolutePath());
                        ClassRepo.cacheJarFile(dir);
                    } else {
                        loadJavaClasses(Arrays.asList(file.listFiles()));
                    }
                }
            } else {
                throw new IOException(String.format("File %s does not exist", file.getName()));
            }
        }
    }

    private void loadSuperClasses(List<File> jars) throws IOException {
        for (File file : jars) {
            if (file.exists()) {
                if (file.isFile() && file.getName().endsWith(".jar")) {
                    JarFile jar = JarFile.readJar(file.getAbsolutePath());
                    ClassRepo.cacheSuperJarFile(jar);
                } else if (file.isDirectory()) {
                    if(this.classMode) {
                        ClassDirectrory dir = ClassDirectrory.readDirectory(file.getAbsolutePath());
                        ClassRepo.cacheSuperJarFile(dir);
                    } else {
                        loadSuperClasses(Arrays.asList(file.listFiles()));
                    }
                }
            } else {
                throw new IOException(String.format("File %s does not exist", file.getName()));
            }
        }
    }
}

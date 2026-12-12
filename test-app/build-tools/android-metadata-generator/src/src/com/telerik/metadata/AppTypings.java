package com.telerik.metadata;

import com.telerik.InputParameters;
import com.telerik.dts.ClassMap;
import com.telerik.metadata.parsing.NativeClassDescriptor;
import com.telerik.metadata.parsing.bytecode.classes.NativeClassBytecodeDescriptor;
import com.telerik.metadata.security.classes.SecuredClassRepository;

import org.apache.bcel.classfile.JavaClass;

import java.io.File;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Typings for the classes of the app the metadata was just built for, declaring only what that
 * metadata exposes. The platform's classes and the runtime's own are referred to but not declared:
 * the platform's come from @nativescript/types-android, and declaring them here as well would
 * clash with those.
 */
final class AppTypings {
    // The runtime's classes, including the bindings it generates, and the HTTP server it embeds.
    private static final String[] RUNTIME_PACKAGES = { "com.tns.", "fi.iki.elonen." };

    private AppTypings() {
    }

    static void write(File outputDir) throws Exception {
        List<com.telerik.dts.ClassMapProvider> inputs = new ArrayList<>();
        List<com.telerik.dts.ClassMapProvider> supers = new ArrayList<>();

        for (ClassMapProvider provider : SecuredClassRepository.INSTANCE.getProviders()) {
            boolean platform = isPlatform(provider.getPath());
            Map<String, JavaClass> declared = new HashMap<>();
            Map<String, JavaClass> referred = new HashMap<>();
            for (Map.Entry<String, NativeClassDescriptor> entry : provider.getClassMap().entrySet()) {
                if (!(entry.getValue() instanceof NativeClassBytecodeDescriptor)) {
                    continue;
                }
                JavaClass bytecode = ((NativeClassBytecodeDescriptor) entry.getValue()).getBytecode();
                (platform || isRuntime(entry.getKey()) ? referred : declared).put(entry.getKey(), bytecode);
            }
            if (!declared.isEmpty()) {
                inputs.add(new ClassMap(provider.getPath(), declared));
            }
            if (!referred.isEmpty()) {
                supers.add(new ClassMap(provider.getPath(), referred));
            }
        }

        if (!outputDir.isDirectory() && !outputDir.mkdirs()) {
            throw new IllegalStateException("Cannot create the typings directory " + outputDir);
        }
        InputParameters parameters = new InputParameters();
        parameters.setOutputDir(outputDir);
        new com.telerik.dts.Generator().start(parameters, inputs, supers, ExposedApi.fromLastBuild());
    }

    // The SDK's platforms/android-N[.M] directory: android.jar and the optional platform libraries.
    private static boolean isPlatform(String path) {
        return path.replace('\\', '/').matches(".*/platforms/android-[^/]+/.*\\.jar");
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

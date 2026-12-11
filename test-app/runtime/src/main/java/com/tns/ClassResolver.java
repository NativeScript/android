package com.tns;

import com.tns.system.classes.loading.ClassStorageService;
import com.tns.system.classes.loading.LookedUpClassNotFound;

import java.io.IOException;

class ClassResolver {
    private final ClassStorageService classStorageService;

    ClassResolver(ClassStorageService classStorageService) {
        this.classStorageService = classStorageService;
    }

    Class<?> resolveClass(String baseClassName, String fullClassName, DexFactory dexFactory, String[] methodOverrides, String[] implementedInterfaces, String[] valueMembers, boolean isInterface, boolean hasExplicitName) throws ClassNotFoundException, IOException {
        String canonicalClassName = fullClassName.replace('/', '.');
        String canonicalBaseClassName = baseClassName.replace('/', '.');
        String name = "";
        String className = canonicalClassName;

        Class<?> clazz = null;
        boolean isBindingClass = canonicalClassName.startsWith(DexFactory.COM_TNS_GEN_PREFIX);

        // if binding generate proxy or load pregenerated
        if (isBindingClass) {
            clazz = dexFactory.resolveClass(canonicalBaseClassName, name, className, methodOverrides, implementedInterfaces, valueMembers, isInterface, hasExplicitName);
        }

        if (clazz == null) {
            try {
                clazz = classStorageService.retrieveClass(className);
                if (hasExplicitName) {
                    clazz = dexFactory.resolveNamedClass(clazz, canonicalBaseClassName, name, className, methodOverrides, implementedInterfaces, valueMembers, isInterface);
                }
            } catch (LookedUpClassNotFound notFound) {
                // A named proxy (`Base.extend('a.b.C', {...})` / @JavaProxy)
                // whose class the static binding generator never compiled — it
                // only scans assets/app, and dev servers keep most source off
                // disk. The proxy generator accepts dotted names for classes
                // and interfaces alike, so supply the class the same way
                // anonymous extends are supplied.
                try {
                    clazz = dexFactory.resolveClass(canonicalBaseClassName, name, className, methodOverrides, implementedInterfaces, valueMembers, isInterface, hasExplicitName);
                } catch (Throwable generationFailure) {
                    // The precise not-found is the actionable error; a failed
                    // generation attempt is its detail, not its replacement.
                    notFound.addSuppressed(generationFailure);
                    throw notFound;
                }
                if (clazz == null) {
                    throw notFound;
                }
            }
        }

        return clazz;
    }
}

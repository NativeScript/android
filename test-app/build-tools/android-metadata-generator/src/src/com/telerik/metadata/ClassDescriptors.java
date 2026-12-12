package com.telerik.metadata;

import com.telerik.metadata.analytics.AnalyticsCollectorProvider;
import com.telerik.metadata.parsing.NativeClassDescriptor;
import com.telerik.metadata.parsing.java.classes.JavaClassDescriptor;
import com.telerik.metadata.parsing.kotlin.classes.KotlinClassDescriptor;
import com.telerik.metadata.parsing.kotlin.metadata.bytecode.BytecodeMetadataAnnotation;

import org.apache.bcel.classfile.AnnotationEntry;
import org.apache.bcel.classfile.JavaClass;

import java.util.HashMap;
import java.util.Map;

public final class ClassDescriptors {
    private ClassDescriptors() {
    }

    /** Must run after Builder has recorded the packages of the app's own classes. */
    public static NativeClassDescriptor describe(JavaClass javaClass) {
        boolean isPackagePrivate = Builder.getIsPackagePrivate(javaClass.getPackageName());

        AnnotationEntry[] annotationEntries = javaClass.getAnnotationEntries();
        if (annotationEntries != null) {
            for (AnnotationEntry annotationEntry : annotationEntries) {
                if ("Lkotlin/Metadata;".equals(annotationEntry.getAnnotationType())) {
                    AnalyticsCollectorProvider.getInstance().provideAnalyticsCollector().markHasKotlinRuntimeClassesIfNotMarkedAlready();
                    return new KotlinClassDescriptor(javaClass, new BytecodeMetadataAnnotation(annotationEntry), isPackagePrivate);
                }
            }
        }

        return new JavaClassDescriptor(javaClass, isPackagePrivate);
    }

    /** Classes another reader has already parsed, keyed by binary name. */
    public static ClassMapProvider provider(String path, Map<String, JavaClass> classes) {
        Map<String, NativeClassDescriptor> classMap = new HashMap<>();
        for (Map.Entry<String, JavaClass> entry : classes.entrySet()) {
            classMap.put(entry.getKey(), describe(entry.getValue()));
        }

        return new ClassMapProvider() {
            @Override
            public Map<String, NativeClassDescriptor> getClassMap() {
                return classMap;
            }

            @Override
            public String getPath() {
                return path;
            }
        };
    }
}

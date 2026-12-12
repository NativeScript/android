package com.telerik.metadata.parsing.kotlin;

import kotlin.Metadata;
import kotlin.metadata.Attributes;
import kotlin.metadata.ClassKind;
import kotlin.metadata.KmClass;
import kotlin.metadata.KmConstructor;
import kotlin.metadata.KmDeclarationContainer;
import kotlin.metadata.KmFunction;
import kotlin.metadata.KmProperty;
import kotlin.metadata.KmPropertyAccessorAttributes;
import kotlin.metadata.KmType;
import kotlin.metadata.KmValueParameter;
import kotlin.metadata.Visibility;

import java.util.Collections;
import java.util.List;
import java.util.function.Function;
import kotlin.metadata.jvm.JvmExtensionsKt;
import kotlin.metadata.jvm.JvmFieldSignature;
import kotlin.metadata.jvm.JvmMetadataUtil;
import kotlin.metadata.jvm.JvmMethodSignature;
import kotlin.metadata.jvm.KotlinClassMetadata;

import org.apache.bcel.classfile.AnnotationEntry;
import org.apache.bcel.classfile.ArrayElementValue;
import org.apache.bcel.classfile.ElementValue;
import org.apache.bcel.classfile.ElementValuePair;
import org.apache.bcel.classfile.JavaClass;
import org.apache.bcel.classfile.SimpleElementValue;
import org.apache.bcel.generic.Type;

/**
 * What a class's @kotlin.Metadata annotation says about its declarations, for the things the
 * bytecode alone cannot express. The metadata the runtime reads and the typings are both decided
 * from it, so the two agree on which Kotlin declarations JavaScript can reach.
 *
 * The JVM has no `internal` modifier — Kotlin compiles internal declarations down to public ones —
 * so without this an internal type is indistinguishable from public API. Nullability is the same
 * story in reverse: Java carries it only where someone wrote an annotation, while Kotlin records it
 * on every type, so a Kotlin declaration never has to be guessed at.
 */
public class KotlinTypeInfo {

    private static final String KOTLIN_METADATA_ANNOTATION = "Lkotlin/Metadata;";

    private static final String CONSTRUCTOR_NAME = "<init>";

    public static final KotlinTypeInfo NOT_KOTLIN = new KotlinTypeInfo(null, null, null, false);

    private final String className;
    private final KmDeclarationContainer container;
    // Constructors live beside the functions rather than among them, and only a class has any.
    private final KmClass kmClass;
    private final boolean internalClass;
    private KotlinTypeInfo companionInfo;

    private KotlinTypeInfo(String className, KmDeclarationContainer container, KmClass kmClass, boolean internalClass) {
        this.className = className;
        this.container = container;
        this.kmClass = kmClass;
        this.internalClass = internalClass;
    }

    public static KotlinTypeInfo of(JavaClass clazz) {
        AnnotationEntry annotation = findMetadataAnnotation(clazz);
        if (annotation == null) {
            return NOT_KOTLIN;
        }

        KotlinClassMetadata metadata;
        try {
            // readLenient accepts metadata from any Kotlin newer than the one bundled here;
            // readStrict would reject those classes outright.
            metadata = KotlinClassMetadata.readLenient(toMetadata(annotation));
        } catch (Exception e) {
            return NOT_KOTLIN;
        }

        return of(clazz.getClassName(), metadata);
    }

    /** For a class whose metadata has already been read; className is its binary name, with '$'. */
    public static KotlinTypeInfo of(String className, KotlinClassMetadata metadata) {
        if (metadata instanceof KotlinClassMetadata.Class) {
            KmClass kmClass = ((KotlinClassMetadata.Class) metadata).getKmClass();
            return new KotlinTypeInfo(className, kmClass, kmClass, Attributes.getVisibility(kmClass) == Visibility.INTERNAL);
        }
        if (metadata instanceof KotlinClassMetadata.FileFacade) {
            return new KotlinTypeInfo(className, ((KotlinClassMetadata.FileFacade) metadata).getKmPackage(), null, false);
        }
        if (metadata instanceof KotlinClassMetadata.MultiFileClassPart) {
            return new KotlinTypeInfo(className, ((KotlinClassMetadata.MultiFileClassPart) metadata).getKmPackage(), null, false);
        }

        return NOT_KOTLIN;
    }

    public boolean isKotlin() {
        return container != null;
    }

    public boolean isInternalClass() {
        return internalClass;
    }

    public boolean isCompanionObject() {
        return kmClass != null && Attributes.getKind(kmClass) == ClassKind.COMPANION_OBJECT;
    }

    public boolean isInternalMember(String name, String descriptor) {
        if (container == null) {
            return false;
        }

        if (kmClass != null) {
            for (KmConstructor constructor : kmClass.getConstructors()) {
                if (matches(JvmExtensionsKt.getSignature(constructor), name, descriptor)) {
                    return Attributes.getVisibility(constructor) == Visibility.INTERNAL;
                }
            }
        }

        for (KmFunction function : container.getFunctions()) {
            if (matches(JvmExtensionsKt.getSignature(function), name, descriptor)) {
                return Attributes.getVisibility(function) == Visibility.INTERNAL;
            }
        }

        // Property accessors are absent from getFunctions(), and an accessor may also narrow the
        // property's own visibility, as in `var x: String = "" ; internal set`.
        for (KmProperty property : container.getProperties()) {
            if (matches(JvmExtensionsKt.getGetterSignature(property), name, descriptor)) {
                return isInternal(property, property.getGetter());
            }
            if (matches(JvmExtensionsKt.getSetterSignature(property), name, descriptor)) {
                return isInternal(property, property.getSetter());
            }
        }

        return false;
    }

    /** The Kotlin property a JVM field stores, as far as which callers may reach it goes. */
    public static final class BackingProperty {
        public final boolean internal;
        public final boolean lateinit;

        BackingProperty(boolean internal, boolean lateinit) {
            this.internal = internal;
            this.lateinit = lateinit;
        }
    }

    /**
     * The property a field of this class stores, or null when it stores none. A companion object's
     * const and @JvmField properties are stored on the class that declares the companion, so they
     * are looked up in the companion's metadata, which classInfo gives for a binary class name.
     * A public @JvmField or const of an internal companion is still public: it is placed on the
     * outer class for Java to use.
     */
    public BackingProperty backingProperty(String name, String descriptor, Function<String, KotlinTypeInfo> classInfo) {
        BackingProperty own = ownBackingProperty(name, descriptor);
        if (own != null) {
            return own;
        }

        String companion = kmClass == null ? null : kmClass.getCompanionObject();
        if (companion == null) {
            return null;
        }
        if (companionInfo == null) {
            KotlinTypeInfo info = classInfo.apply(className + "$" + companion);
            companionInfo = info == null ? NOT_KOTLIN : info;
        }
        return companionInfo.ownBackingProperty(name, descriptor);
    }

    public boolean isInternalField(String name, String descriptor, Function<String, KotlinTypeInfo> classInfo) {
        BackingProperty property = backingProperty(name, descriptor, classInfo);
        return property != null && property.internal;
    }

    private BackingProperty ownBackingProperty(String name, String descriptor) {
        for (KmProperty property : properties()) {
            JvmFieldSignature field = JvmExtensionsKt.getFieldSignature(property);
            if (field != null && field.getName().equals(name) && field.getDescriptor().equals(descriptor)) {
                boolean lateinit = Attributes.isLateinit(property);
                // A lateinit property's backing field takes its setter's visibility.
                boolean internal = lateinit
                        ? isInternal(property, property.getSetter())
                        : Attributes.getVisibility(property) == Visibility.INTERNAL;
                return new BackingProperty(internal, lateinit);
            }
        }
        return null;
    }

    /**
     * Whether the value a member returns may be null, or null when this is not a Kotlin declaration.
     * Kotlin records nullability on the type itself, so unlike the Java annotations it is always
     * present and never has to be guessed at.
     */
    public Boolean isReturnNullable(String name, String descriptor) {
        KmFunction function = findFunction(name, descriptor);
        if (function != null) {
            return Attributes.isNullable(function.getReturnType());
        }

        for (KmProperty property : properties()) {
            if (matches(JvmExtensionsKt.getGetterSignature(property), name, descriptor)) {
                return Attributes.isNullable(property.getReturnType());
            }
        }

        return null;
    }

    /**
     * Whether the parameter at a descriptor index accepts null, or null when this is not a Kotlin
     * declaration. Kotlin's value parameters leave out what the JVM passes ahead of them: an inner
     * class constructor's outer instance, which is never null, and an extension's receiver.
     */
    public Boolean isParameterNullable(String name, String descriptor, int index) {
        if (CONSTRUCTOR_NAME.equals(name)) {
            KmConstructor constructor = findConstructor(name, descriptor);
            if (constructor == null) {
                return null;
            }
            List<KmValueParameter> parameters = constructor.getValueParameters();
            int outer = Math.max(0, Type.getArgumentTypes(descriptor).length - parameters.size());
            if (index < outer) {
                return false;
            }
            return index - outer < parameters.size() ? Attributes.isNullable(parameters.get(index - outer).getType()) : null;
        }

        KmFunction function = findFunction(name, descriptor);
        if (function != null) {
            KmType receiver = function.getReceiverParameterType();
            if (receiver != null && index == 0) {
                return Attributes.isNullable(receiver);
            }
            int valueIndex = receiver != null ? index - 1 : index;
            List<KmValueParameter> parameters = function.getValueParameters();
            if (valueIndex < parameters.size()) {
                return Attributes.isNullable(parameters.get(valueIndex).getType());
            }
            return null;
        }

        for (KmProperty property : properties()) {
            if (matches(JvmExtensionsKt.getSetterSignature(property), name, descriptor) && index == 0) {
                return Attributes.isNullable(property.getReturnType());
            }
        }

        return null;
    }

    private KmConstructor findConstructor(String name, String descriptor) {
        if (kmClass == null) {
            return null;
        }

        for (KmConstructor constructor : kmClass.getConstructors()) {
            if (matches(JvmExtensionsKt.getSignature(constructor), name, descriptor)) {
                return constructor;
            }
        }

        return null;
    }

    private KmFunction findFunction(String name, String descriptor) {
        if (container == null) {
            return null;
        }

        for (KmFunction function : container.getFunctions()) {
            if (matches(JvmExtensionsKt.getSignature(function), name, descriptor)) {
                return function;
            }
        }

        return null;
    }

    private List<KmProperty> properties() {
        return container == null ? Collections.<KmProperty>emptyList() : container.getProperties();
    }

    private static boolean isInternal(KmProperty property, KmPropertyAccessorAttributes accessor) {
        if (Attributes.getVisibility(property) == Visibility.INTERNAL) {
            return true;
        }
        return accessor != null && Attributes.getVisibility(accessor) == Visibility.INTERNAL;
    }

    private static boolean matches(JvmMethodSignature signature, String name, String descriptor) {
        return signature != null && signature.getName().equals(name) && signature.getDescriptor().equals(descriptor);
    }

    private static AnnotationEntry findMetadataAnnotation(JavaClass clazz) {
        AnnotationEntry[] annotations = clazz.getAnnotationEntries();
        if (annotations == null) {
            return null;
        }

        for (AnnotationEntry annotation : annotations) {
            if (KOTLIN_METADATA_ANNOTATION.equals(annotation.getAnnotationType())) {
                return annotation;
            }
        }

        return null;
    }

    private static Metadata toMetadata(AnnotationEntry annotation) {
        Integer kind = 1;
        int[] metadataVersion = new int[0];
        String[] data1 = new String[0];
        String[] data2 = new String[0];
        String extraString = "";
        String packageName = "";
        Integer extraInt = 0;

        ElementValuePair[] pairs = annotation.getElementValuePairs();
        if (pairs != null) {
            for (ElementValuePair pair : pairs) {
                ElementValue value = pair.getValue();
                switch (pair.getNameString()) {
                    case "k":
                        kind = ((SimpleElementValue) value).getValueInt();
                        break;
                    case "mv":
                        metadataVersion = readIntArray(value);
                        break;
                    case "d1":
                        data1 = readStringArray(value);
                        break;
                    case "d2":
                        data2 = readStringArray(value);
                        break;
                    case "xs":
                        extraString = ((SimpleElementValue) value).getValueString();
                        break;
                    case "pn":
                        packageName = ((SimpleElementValue) value).getValueString();
                        break;
                    case "xi":
                        extraInt = ((SimpleElementValue) value).getValueInt();
                        break;
                    default:
                        break;
                }
            }
        }

        return JvmMetadataUtil.Metadata(kind, metadataVersion, data1, data2, extraString, packageName, extraInt);
    }

    private static int[] readIntArray(ElementValue value) {
        ElementValue[] values = ((ArrayElementValue) value).getElementValuesArray();
        int[] result = new int[values.length];
        for (int i = 0; i < values.length; i++) {
            result[i] = ((SimpleElementValue) values[i]).getValueInt();
        }
        return result;
    }

    private static String[] readStringArray(ElementValue value) {
        ElementValue[] values = ((ArrayElementValue) value).getElementValuesArray();
        String[] result = new String[values.length];
        for (int i = 0; i < values.length; i++) {
            result[i] = ((SimpleElementValue) values[i]).getValueString();
        }
        return result;
    }
}

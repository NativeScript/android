package com.telerik.metadata;

import com.telerik.metadata.parsing.NativeClassDescriptor;
import com.telerik.metadata.parsing.bytecode.classes.NativeClassBytecodeDescriptor;
import com.telerik.metadata.security.classes.SecuredClassRepository;

import org.apache.bcel.classfile.Field;
import org.apache.bcel.classfile.JavaClass;
import org.apache.bcel.classfile.Method;

import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * What the metadata built from a set of classes lets JavaScript reach: the runtime installs a class,
 * method or field only if the metadata has it. The typings ask this before declaring anything, so
 * they never promise what the runtime does not provide.
 *
 * Only what the metadata generator saw and left out is rejected. A class or member its copy of the
 * class does not have, such as one from another API level's platform jar, is not its to judge.
 */
public final class ExposedApi {
    private final Map<String, TreeNode> classNodes;
    private final Map<TreeNode, Set<String>> methods = new IdentityHashMap<>();
    private final Map<TreeNode, Set<String>> fields = new IdentityHashMap<>();

    private ExposedApi(Map<String, TreeNode> classNodes) {
        this.classNodes = classNodes;
    }

    /** Builds the metadata of classes another reader has loaded, without writing it. */
    public static ExposedApi build(List<ClassMapProvider> providers) throws Exception {
        Builder.build(providers);
        return fromLastBuild();
    }

    /** What the tree Builder built last exposes; a later build does not change it. */
    static ExposedApi fromLastBuild() {
        return new ExposedApi(new HashMap<>(Builder.getClassNodes()));
    }

    public boolean rejectsClass(String className) {
        return seen(className) != null && classNodes.get(className) == null;
    }

    /**
     * A class that is not public itself but that an exposed signature, or a subclass, refers to has a
     * node without members: JavaScript can name it and receive its instances, but neither call its
     * members nor construct it.
     */
    public boolean rejectsMembersOf(String className) {
        if (seen(className) == null) {
            return false;
        }
        TreeNode node = classNodes.get(className);
        return node == null || !node.hasWentThroughSettingMembers();
    }

    public boolean rejectsMethod(String className, String name, String descriptor) {
        JavaClass seen = seen(className);
        if (seen == null || !declaresMethod(seen, name, descriptor)) {
            return false;
        }

        TreeNode node = classNodes.get(className);
        return node == null || !methodsOf(node).contains(name + descriptor);
    }

    public boolean rejectsField(String className, String name, String descriptor) {
        JavaClass seen = seen(className);
        if (seen == null || !declaresField(seen, name, descriptor)) {
            return false;
        }

        TreeNode node = classNodes.get(className);
        return node == null || !fieldsOf(node).contains(name);
    }

    private static JavaClass seen(String className) {
        NativeClassDescriptor clazz = SecuredClassRepository.INSTANCE.findClassIgnoringFilters(className);
        return clazz instanceof NativeClassBytecodeDescriptor ? ((NativeClassBytecodeDescriptor) clazz).getBytecode() : null;
    }

    private static boolean declaresMethod(JavaClass clazz, String name, String descriptor) {
        for (Method method : clazz.getMethods()) {
            if (method.getName().equals(name) && method.getSignature().equals(descriptor)) {
                return true;
            }
        }
        return false;
    }

    private static boolean declaresField(JavaClass clazz, String name, String descriptor) {
        for (Field field : clazz.getFields()) {
            if (field.getName().equals(name) && field.getSignature().equals(descriptor)) {
                return true;
            }
        }
        return false;
    }

    private Set<String> methodsOf(TreeNode node) {
        return methods.computeIfAbsent(node, n -> {
            Set<String> keys = new HashSet<>();
            for (TreeNode.MethodInfo method : n.getInstanceMethods()) {
                keys.add(method.name + method.sig);
            }
            for (TreeNode.MethodInfo method : n.getStaticMethods()) {
                keys.add(method.name + method.sig);
            }
            return keys;
        });
    }

    // A Kotlin property reads and writes under the name of the field it may store.
    private Set<String> fieldsOf(TreeNode node) {
        return fields.computeIfAbsent(node, n -> {
            Set<String> names = new HashSet<>();
            for (TreeNode.FieldInfo field : n.getInstanceFields()) {
                names.add(field.name);
            }
            for (TreeNode.FieldInfo field : n.getStaticFields()) {
                names.add(field.name);
            }
            for (TreeNode.PropertyInfo property : n.getProperties()) {
                names.add(property.getPropertyName());
            }
            return names;
        });
    }
}

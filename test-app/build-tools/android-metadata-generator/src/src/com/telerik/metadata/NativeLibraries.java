package com.telerik.metadata;

import java.util.List;

final class NativeLibraries {
    private NativeLibraries() {
    }

    /**
     * A JVM package and a C library share the names after {@code ns:native/android/}, and the
     * runtime gives a name to the package.
     *
     * @param libraries names without dots, which only a top-level package can have too.
     */
    static void checkNames(List<String> libraries, TreeNode root) {
        for (String library : libraries) {
            TreeNode child = root.getChild(library);
            if (child != null && child.nodeType == TreeNode.Package) {
                throw new IllegalArgumentException("The C library '" + library + "' has the name of a Java package, and only one of them can be ns:native/android/"
                        + library + ". Give the library another name in its native-libraries.json.");
            }
        }
    }
}

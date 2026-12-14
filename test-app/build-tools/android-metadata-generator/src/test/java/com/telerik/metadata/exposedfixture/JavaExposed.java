package com.telerik.metadata.exposedfixture;

public class JavaExposed {
    public static final int CONSTANT = 1;
    static final int PACKAGE_CONSTANT = 2;

    public int visible() {
        return 0;
    }

    int packageMethod() {
        return 0;
    }

    public void takesPackagePrivate(JavaPackagePrivate value) {
    }

    public static class Nested {
        public int nestedMethod() {
            return 0;
        }
    }

    static class PackagePrivateNested {
        public int method() {
            return 0;
        }
    }

    public Object makePrivateNested() {
        return new PrivateNested();
    }

    public PrivateNested privateNestedResult() {
        return new PrivateNested();
    }

    public static class ExposedBase {
        public int baseMethod() {
            return 0;
        }
    }

    static class PackagePrivateOuter {
        public static class Unnamed extends ExposedBase {
        }
    }

    public PackagePrivateOuter.Unnamed unnamedResult() {
        return new PackagePrivateOuter.Unnamed();
    }

    public PackagePrivateOuter.Unnamed unnamedField;

    public KotlinInternalClass kotlinInternalResult() {
        return null;
    }

    private static class PrivateNested {
        public int privateNestedMethod() {
            return 0;
        }
    }

    private interface PrivateCallback {
        void callback();
    }

    public static class ImplementsPrivate implements PrivateCallback {
        public void callback() {
        }
    }
}

class JavaPackagePrivate {
    public int method() {
        return 0;
    }

    public static class NestedInPackagePrivate {
        public int method() {
            return 0;
        }
    }
}

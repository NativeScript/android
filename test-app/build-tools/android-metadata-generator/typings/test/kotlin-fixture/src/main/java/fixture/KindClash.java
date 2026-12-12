package fixture;

// Members whose kind, field or method, differs from a supertype's member of the same name.
public final class KindClash {
    public static class LabelBase {
        public String label;
    }

    public static class LabelMethods extends LabelBase {
        public String label() {
            return "";
        }

        public String label(int index) {
            return "";
        }
    }

    public static class CountBase {
        public int count() {
            return 0;
        }
    }

    public static class CountField extends CountBase {
        public String count;
    }

    // A superclass is written with the methods of its interfaces.
    public interface Titled {
        String title();
    }

    public abstract static class TitledBase implements Titled {
    }

    public abstract static class TitledField extends TitledBase {
        public String title;
    }

    public static class TitleHolder {
        public String title;
    }

    public abstract static class TitledHolder extends TitleHolder implements Titled {
    }

    // Each level clashes with an ancestor further up than its direct base.
    public static class Level1 {
        public String code() {
            return "";
        }
    }

    public static class Level2 extends Level1 {
        public String code;
    }

    public static class Level3 extends Level2 {
        public String code(int radix) {
            return "";
        }
    }

    // The base is written with the method alone, which leaves no field to clash with.
    public static class SizeBase {
        protected int size;

        public int size() {
            return size;
        }
    }

    public static class SizeLeaf extends SizeBase {
        @Override
        public int size() {
            return 1;
        }
    }
}

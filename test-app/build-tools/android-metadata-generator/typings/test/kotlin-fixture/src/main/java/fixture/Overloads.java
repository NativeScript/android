package fixture;

// Overloads that differ only in parameter names, which the typings list once.
public class Overloads {
    public interface Listener {
        void onEvent(String tag, int id);

        @Deprecated
        void onLegacy(String tag);

        void onCurrent(String tag);
    }

    // The interface's declarations have no parameter names, and their tags are not this class's.
    public static class Handler implements Listener {
        public void onEvent(String tag, int id) {
        }

        public void onLegacy(String tag) {
        }

        @Deprecated
        public void onCurrent(String tag) {
        }
    }

    // Two methods that render the same: either one serves the call, so it is deprecated only
    // when both are.
    public static class Sizes {
        @Deprecated
        public void resize(int width) {
        }

        public void resize(long size) {
        }
    }

    public interface Named {
        default void label(String text, int index) {
        }
    }

    // The class's own declaration is abstract, so only the interface's names its parameters.
    public abstract static class Labeler implements Named {
        public abstract void label(String text, int index);
    }
}

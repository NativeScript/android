package fixture.shadow;

import Upper.pkg.Widget;

// In a module the package is no namespace, but a nested class still hides a root package.
public class Holder {
    public static class Upper {
        public Widget widget() {
            return null;
        }
    }
}

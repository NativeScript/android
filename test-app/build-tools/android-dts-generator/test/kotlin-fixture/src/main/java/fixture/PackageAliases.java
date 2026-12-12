package fixture;

// Packages whose module aliases would collide under a lossy encoding, and one whose root
// segment starts with a capital.
public class PackageAliases {
    public static void take(fixture.aliases.a_.b.Left left, fixture.aliases.a._b.Right right) {
    }

    public static Upper.pkg.Widget widget() {
        return null;
    }
}

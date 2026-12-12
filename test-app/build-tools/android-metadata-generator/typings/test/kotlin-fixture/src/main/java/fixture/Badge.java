package fixture;

// Only positional constructors, which a native subclass's options object must not be mistaken for.
public class Badge {
    public Badge(String label) {
    }

    public Badge(String label, int count) {
    }
}

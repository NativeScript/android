package fixture;

// TypeScript constructors take no type parameters, so this one is always written erased.
public class GenericJava {
    public <T extends Number> GenericJava(T value) {
    }

    public <T extends Number> T pick(T value) {
        return value;
    }

    // Wildcards: ? super T and ? extends T are written as T, an unbounded ? as any.
    public static <T> int copy(java.util.List<? super T> destination, java.util.List<? extends T> source, java.util.List<?> skipped) {
        return 0;
    }
}

package fixture;

// The default narrows get()'s return, so javac adds a get()Object bridge that implements Source.get().
public interface Greeting extends Source {
    default String get() {
        return "hello " + name();
    }
}

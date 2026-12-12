package fixture;

// An implementation provides rank(T), may provide the default methods and the redeclared Object
// methods, and has no say in the static ones.
public interface Ranker<T> {
    int rank(T value);

    // A default overload of an abstract method still has to be provided.
    default int rank(T value, int weight) {
        return rank(value) * weight;
    }

    default Ranker<T> reversed() {
        return value -> -rank(value);
    }

    static <T> Ranker<T> constant(int rank) {
        return value -> rank;
    }

    private int doubled(T value) {
        return rank(value) * 2;
    }

    boolean equals(Object other);

    int hashCode();

    String toString();
}

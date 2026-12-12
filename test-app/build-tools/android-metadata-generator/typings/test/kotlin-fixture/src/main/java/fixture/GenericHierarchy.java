package fixture;

import java.util.List;

// A class type variable under a parent other than Object.
public class GenericHierarchy<T> {
    public void put(T value) {
    }

    public void put(T value, int count) {
    }

    public static class Builder<T> {
        public Builder<T> add(T value) {
            return this;
        }

        public Builder<T> add(T... values) {
            return this;
        }

        public GenericHierarchy<T> build() {
            return new GenericHierarchy<>();
        }
    }

    // Passes a different type argument to its parent, so the parent's put overloads, copied in
    // next to its own, take a List<E> rather than an E.
    public static class Lists<E> extends GenericHierarchy<List<E>> {
        public void put(List<E> value, String tag) {
        }

        public static class Builder<E> extends GenericHierarchy.Builder<E> {
            public Builder<E> addAll(Iterable<E> values) {
                return this;
            }
        }
    }
}

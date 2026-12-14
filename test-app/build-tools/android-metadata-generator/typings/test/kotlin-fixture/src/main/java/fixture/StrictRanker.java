package fixture;

// Redeclares the inherited default reversed() as abstract.
public interface StrictRanker<T> extends Ranker<T> {
    Ranker<T> reversed();
}

package fixture;

// Inherits reversed() as a default.
public interface ScoredRanker<T> extends Ranker<T> {
    double score(T value);
}

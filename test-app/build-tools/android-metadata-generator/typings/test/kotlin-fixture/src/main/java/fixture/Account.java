package fixture;

// A final class's static side, Builder included, still has to be assignable to its base's.
public final class Account extends Document {
    public Account(String id) {
        super(id);
    }

    public static final class Builder extends Document.Builder {
        public Builder(String id) {
            super(id);
        }
    }
}

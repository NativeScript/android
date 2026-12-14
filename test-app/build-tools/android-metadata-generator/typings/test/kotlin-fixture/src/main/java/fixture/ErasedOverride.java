package fixture;

// Java lets a non-generic method override a generic one through its erasure.
public class ErasedOverride extends GenericJava {
    public ErasedOverride() {
        super(0);
    }

    @Override
    @SuppressWarnings("unchecked")
    public Number pick(Number value) {
        return value;
    }
}

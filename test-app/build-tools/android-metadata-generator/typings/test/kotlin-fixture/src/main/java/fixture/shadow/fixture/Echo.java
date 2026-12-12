package fixture.shadow.fixture;

public class Echo implements fixture.Copyable<Echo> {
    @Override
    public Echo copyOf() {
        return this;
    }

    public Upper.pkg.Widget widget() {
        return null;
    }
}

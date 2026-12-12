package fixture.shadow;

// The packages fixture.shadow.Upper and fixture.shadow.fixture hide the root packages Upper and
// fixture from everything inside the fixture.shadow namespace.
public class Sibling {
    public Upper.pkg.Widget widget() {
        return null;
    }

    public fixture.JavaOuter outer() {
        return null;
    }
}

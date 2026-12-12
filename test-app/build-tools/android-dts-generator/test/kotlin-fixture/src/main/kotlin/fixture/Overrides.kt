package fixture

interface PanelCallback {
    fun createPanel(featureId: Int): String?
}

// Narrows the interface's nullable return: the class has both overloads, and a subclass that
// inherits the interface method still has to repeat the narrower one.
open class Panel : PanelCallback {
    override fun createPanel(featureId: Int): String = ""
}

open class AlertPanel : Panel()

// A nested class that shadows an unrelated nested class of the base.
open class Shape {
    class Builder {
        fun corners(count: Int): Builder = this
    }
}

class Circle : Shape() {
    class Builder {
        fun radius(value: Double): Builder = this
    }
}

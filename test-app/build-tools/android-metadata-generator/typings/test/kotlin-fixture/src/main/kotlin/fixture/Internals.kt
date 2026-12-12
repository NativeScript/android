package fixture

// Kotlin compiles internal declarations to public JVM members; only the public ones are written.
class Internals internal constructor(val id: Int) {
    constructor() : this(0)

    internal constructor(name: String) : this(name.length)

    fun visible(): Int = id

    internal fun hidden(): Int = id

    var counter: Int = 0
        internal set

    internal var secret: Int = 0

    @JvmField
    var openField: Int = 0

    @JvmField
    internal var hiddenField: Int = 0

    lateinit var openLate: String

    internal lateinit var hiddenLate: String

    lateinit var narrowedLate: String
        internal set

    companion object {
        const val OPEN_CONST = 1
        internal const val HIDDEN_CONST = 2

        @JvmField
        val openShared: String = ""

        @JvmField
        internal val hiddenShared: String = ""
    }
}

// The companion object is internal, but its @JvmField and const fields are placed on the outer
// class for Java, so they are written.
class InternalCompanion {
    internal companion object {
        const val CONST = 3

        @JvmField
        val shared: String = ""
    }
}

object InternalObject {
    const val OPEN = 4
    internal const val HIDDEN = 5
}

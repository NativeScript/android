package fixture

// A body compiles to a JVM default method under the fixture's -jvm-default mode.
interface Formatter {
    fun format(value: String): String

    fun prefix(): String = ""
}

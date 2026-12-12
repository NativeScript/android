package fixture

// A sub-interface inherits the companion object of the interface it extends.
interface Session {
    fun close()

    companion object Key
}

interface TimedSession : Session {
    fun timeout(): Long
}

// A value class's members compile to statics that still use the class's type parameter.
@JvmInline
value class Outcome<T>(private val holder: Any?) {
    @Suppress("UNCHECKED_CAST")
    fun valueOrNull(): T? = holder as T?
}

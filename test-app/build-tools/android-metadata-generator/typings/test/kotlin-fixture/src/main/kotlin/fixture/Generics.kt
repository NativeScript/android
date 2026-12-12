package fixture

// A method's own type parameters, which --generics declares and the default output erases.
class Generics {
    fun <T> identity(value: T): T = value

    fun <T : Number> widest(values: List<T>): T = values.first()

    fun <T : Comparable<T>> larger(a: T, b: T): T = if (a > b) a else b

    fun <K, V : K> widen(value: V): K = value

    fun <T> firstOrNull(values: List<T>): T? = values.firstOrNull()
}

class Box<T>(val value: T) {
    // A bound naming the class's own type parameter.
    fun <R : T> narrow(value: R): R = value

    // The method's T shadows the class's.
    @Suppress("TYPE_PARAMETER_SHADOWS_CLASS_TYPE_PARAMETER")
    fun <T> other(value: T): T = value
}

object GenericStatics {
    @JvmStatic
    fun <T> pair(first: T, second: T): List<T> = listOf(first, second)
}

// Written into the interface's implementation object as well as onto the interface.
interface Converter {
    fun <T> convert(value: Any, type: Class<T>): T
}

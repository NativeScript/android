package com.telerik.metadata.exposedfixture

open class KotlinExposed internal constructor(val id: Int) {
    constructor() : this(0)

    fun visible(): Int = id
    protected fun forSubclasses(): Int = id
    internal fun internalMethod(): Int = id
    @Suppress("unused")
    private fun privateMethod(): Int = id

    var counter: Int = 0
    internal var internalCounter: Int = 0
    lateinit var late: String

    @JvmField val jvmField: Int = 1
    @JvmField internal val internalJvmField: Int = 2

    companion object {
        const val CONST = 1
        internal const val INTERNAL_CONST = 2
        @JvmField val companionField = 3
        @JvmStatic fun staticVisible(): Int = 4
    }
}

@Suppress("unused")
private class KotlinPrivateClass {
    fun method(): Int = 0
}

@Suppress("unused")
private class KotlinPrivateOuter {
    class NestedInPrivate {
        fun method(): Int = 0
    }
}

fun topLevelFunction(): Int = 0

internal class KotlinInternalClass {
    fun internalClassMethod(): Int = 0
}

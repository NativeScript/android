package com.tns.tests.kotlin.fields

class KotlinFieldKinds {
    @JvmField
    var jvmField: Int = 1

    @JvmField
    internal var internalJvmField: Int = 2

    lateinit var lateField: String

    init {
        lateField = "late"
    }

    companion object {
        const val CONST_FIELD = 3
        internal const val INTERNAL_CONST_FIELD = 4

        @JvmField
        var companionJvmField: String = "companion"

        @JvmField
        internal val internalCompanionJvmField: String = "internalCompanion"
    }
}

object KotlinObjectFields {
    const val OBJECT_CONST = 5

    @JvmField
    val objectJvmField: String = "object"
}

class KotlinInternalCompanionFields {
    internal companion object {
        const val CONST = 6

        @JvmField
        val shared: String = "shared"
    }
}

interface KotlinInterfaceWithConst {
    companion object {
        const val INTERFACE_CONST = 7
    }
}

const val TOP_LEVEL_CONST = 8

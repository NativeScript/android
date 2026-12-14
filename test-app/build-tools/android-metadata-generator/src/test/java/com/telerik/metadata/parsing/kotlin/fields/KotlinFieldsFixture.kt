package com.telerik.metadata.parsing.kotlin.fields

class KotlinFieldsFixture {
    @JvmField
    var jvmField = 1

    @JvmField
    internal var internalJvmField = 2

    var plainProperty = 3

    lateinit var lateField: String

    companion object {
        const val CONST_FIELD = 4
        internal const val INTERNAL_CONST_FIELD = 5
        private const val PRIVATE_CONST_FIELD = 6

        @JvmField
        var companionJvmField = 7

        @JvmField
        internal var internalCompanionJvmField = 8

        val companionProperty = 9
    }
}

object KotlinObjectFieldsFixture {
    const val OBJECT_CONST = 1

    @JvmField
    val objectJvmField = "object"

    internal const val INTERNAL_OBJECT_CONST = 2
}

class KotlinInternalCompanionFieldsFixture {
    internal companion object {
        const val CONST = 1

        @JvmField
        val shared = "shared"
    }
}

package com.telerik.metadata.parsing.kotlin.fields

import com.telerik.metadata.parsing.bytecode.fields.NativeFieldBytecodeDescriptor
import org.apache.bcel.classfile.Field

/** A field storing a Kotlin property: a const, a @JvmField, or an object's or companion's. */
class KotlinPropertyFieldDescriptor(field: Field,
                                    override val isInternal: Boolean,
                                    override val isPackagePrivate: Boolean
) : NativeFieldBytecodeDescriptor(field) {
    override val isPublic = field.isPublic && !isInternal
    override val isProtected = field.isProtected && !isInternal
    override val isPrivate = field.isPrivate
}

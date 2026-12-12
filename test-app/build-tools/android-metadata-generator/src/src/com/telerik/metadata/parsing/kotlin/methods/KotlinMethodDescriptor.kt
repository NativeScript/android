package com.telerik.metadata.parsing.kotlin.methods

import com.telerik.metadata.parsing.bytecode.methods.NativeMethodBytecodeDescriptor
import com.telerik.metadata.parsing.kotlin.classes.KotlinClassDescriptor
import org.apache.bcel.classfile.Method

class KotlinMethodDescriptor(private val method: Method, private val originClass: KotlinClassDescriptor,
                             override val isPackagePrivate: Boolean
) : NativeMethodBytecodeDescriptor(method, originClass) {

    override val isPublic by lazy {
        method.isPublic && !isInternal
    }

    override val isProtected by lazy {
        method.isProtected && !isInternal
    }

    override val isPrivate by lazy {
        method.isPrivate && !isInternal
    }

    override val isInternal by lazy {
        originClass.kotlinInfo.isInternalMember(method.name, method.signature)
    }
}

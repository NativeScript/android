package com.telerik.metadata

import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeLibrariesTest {

    private val root = TreeNode.getRoot().apply {
        createChild("com").nodeType = TreeNode.Package
        createChild("InTheDefaultPackage").nodeType = TreeNode.Class
    }

    @Test
    fun `a library cannot have the name of a package`() {
        val error = assertThrows(IllegalArgumentException::class.java) {
            NativeLibraries.checkNames(listOf("sqlite3", "com"), root)
        }
        assertTrue(error.message, error.message!!.contains("'com' has the name of a Java package"))
    }

    @Test
    fun `other names are free`() {
        NativeLibraries.checkNames(listOf("sqlite3", "liblog", "float", "InTheDefaultPackage"), root)
    }
}

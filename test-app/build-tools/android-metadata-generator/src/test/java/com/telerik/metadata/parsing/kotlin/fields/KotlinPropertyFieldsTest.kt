package com.telerik.metadata.parsing.kotlin.fields

import com.telerik.metadata.ClassMapProvider
import com.telerik.metadata.parsing.NativeClassDescriptor
import com.telerik.metadata.parsing.NativeFieldDescriptor
import com.telerik.metadata.parsing.kotlin.classes.KotlinClassDescriptor
import com.telerik.metadata.parsing.kotlin.metadata.bytecode.BytecodeMetadataAnnotation
import com.telerik.metadata.security.classes.SecuredClassRepository
import org.apache.bcel.classfile.ClassParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.BeforeClass
import org.junit.Test

class KotlinPropertyFieldsTest {

    companion object {
        private val fixtures = listOf(
                KotlinFieldsFixture::class.java,
                KotlinFieldsFixture.Companion::class.java,
                KotlinObjectFieldsFixture::class.java,
                KotlinInternalCompanionFieldsFixture::class.java,
                Class.forName(KotlinInternalCompanionFieldsFixture::class.java.name + "\$Companion"))
                .associate { it.name to descriptorFor(it) }

        @BeforeClass
        @JvmStatic
        fun addFixturesToRepository() {
            SecuredClassRepository.addToCache(object : ClassMapProvider {
                override fun getClassMap(): Map<String, NativeClassDescriptor> = fixtures
                override fun getPath() = "fixtures"
            })
        }

        private fun descriptorFor(clazz: Class<*>): KotlinClassDescriptor {
            val resource = clazz.name.replace('.', '/') + ".class"
            val javaClass = clazz.classLoader.getResourceAsStream(resource).use {
                ClassParser(it, resource).parse()
            }
            val metadataEntry = javaClass.annotationEntries.single { it.annotationType == "Lkotlin/Metadata;" }
            return KotlinClassDescriptor(javaClass, BytecodeMetadataAnnotation(metadataEntry), false)
        }
    }

    @Test
    fun `const and JvmField fields of the class and its companion are exposed`() {
        val fields = fieldsOf(KotlinFieldsFixture::class.java)

        assertPublic(fields["jvmField"])
        assertPublic(fields["CONST_FIELD"])
        assertPublic(fields["companionJvmField"])
        assertPublic(fields["Companion"])
    }

    @Test
    fun `internal ones are internal and private ones are absent`() {
        val fields = fieldsOf(KotlinFieldsFixture::class.java)

        assertInternal(fields["internalJvmField"])
        assertInternal(fields["INTERNAL_CONST_FIELD"])
        assertInternal(fields["internalCompanionJvmField"])
        assertNull(fields["PRIVATE_CONST_FIELD"])
        assertNull(fields["companionProperty"])
    }

    @Test
    fun `property accessors stay the way to reach ordinary and lateinit properties`() {
        val descriptor = fixtures.getValue(KotlinFieldsFixture::class.java.name)
        val fields = fieldsOf(KotlinFieldsFixture::class.java)

        assertNull(fields["plainProperty"])
        assertNull(fields["lateField"])
        assertTrue(descriptor.properties.any { it.name == "plainProperty" })
        assertTrue(descriptor.properties.any { it.name == "lateField" })
    }

    @Test
    fun `an object's const and JvmField fields are exposed`() {
        val fields = fieldsOf(KotlinObjectFieldsFixture::class.java)

        assertPublic(fields["OBJECT_CONST"])
        assertPublic(fields["objectJvmField"])
        assertPublic(fields["INSTANCE"])
        assertInternal(fields["INTERNAL_OBJECT_CONST"])
    }

    @Test
    fun `the public fields an internal companion puts on its class are exposed`() {
        val fields = fieldsOf(KotlinInternalCompanionFieldsFixture::class.java)

        assertPublic(fields["CONST"])
        assertPublic(fields["shared"])
        assertInternal(fields["Companion"])
    }

    private fun fieldsOf(clazz: Class<*>): Map<String, NativeFieldDescriptor> {
        val fields = fixtures.getValue(clazz.name).fields
        assertEquals("Duplicate field names", fields.size, fields.map { it.name }.toSet().size)
        return fields.associateBy { it.name }
    }

    private fun assertPublic(field: NativeFieldDescriptor?) {
        assertTrue("Expected the field", field != null)
        assertTrue("${field!!.name} should be public", field.isPublic)
        assertFalse("${field.name} should not be internal", field.isInternal)
    }

    private fun assertInternal(field: NativeFieldDescriptor?) {
        assertTrue("Expected the field", field != null)
        assertTrue("${field!!.name} should be internal", field.isInternal)
        assertFalse("${field.name} should not be public", field.isPublic)
    }
}

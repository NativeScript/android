package com.telerik.metadata

import com.telerik.InputParameters
import com.telerik.dts.ClassMap
import org.apache.bcel.classfile.ClassParser
import org.apache.bcel.classfile.JavaClass
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.BeforeClass
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** Every class and member the typings declare must be one the metadata lets JavaScript reach. */
class TypingsFollowMetadataTest {

    companion object {
        private const val FIXTURE_PACKAGE = "com.telerik.metadata.exposedfixture"

        private lateinit var classNodes: Map<String, TreeNode>
        private lateinit var fixtureClasses: Map<String, JavaClass>
        private lateinit var typings: String

        @BeforeClass
        @JvmStatic
        fun buildMetadataAndTypings() {
            fixtureClasses = loadFixtureClasses()

            val exposedApi = ExposedApi.build(listOf(ClassDescriptors.provider("fixture", fixtureClasses)))
            classNodes = HashMap(Builder.getClassNodes())

            val output = Files.createTempDirectory("typings").toFile()
            try {
                val parameters = InputParameters()
                parameters.outputDir = output
                com.telerik.dts.Generator().start(parameters, listOf(ClassMap("fixture", fixtureClasses)), emptyList(), exposedApi)
                typings = File(output, "android.d.ts").readText()
            } finally {
                output.deleteRecursively()
            }
        }

        private fun loadFixtureClasses(): Map<String, JavaClass> {
            val classes = HashMap<String, JavaClass>()
            val packagePath = FIXTURE_PACKAGE.replace('.', '/')
            for (url in TypingsFollowMetadataTest::class.java.classLoader.getResources(packagePath)) {
                File(url.toURI()).listFiles { file -> file.name.endsWith(".class") }!!.forEach { file ->
                    val javaClass = ClassParser(file.absolutePath).parse()
                    classes[javaClass.className] = javaClass
                }
            }
            assertTrue("No fixture classes found", classes.isNotEmpty())
            return classes
        }
    }

    @Test
    fun `every declared member is in the metadata`() {
        val declared = declaredMembers()
        assertTrue("Expected typings for the fixture", declared.isNotEmpty())

        for ((className, members) in declared) {
            val node = classNodes[className]
            assertTrue("$className is typed but has no metadata", node != null)
            val reachable = reachableNames(className)
            for (member in members) {
                if (member == "constructor") {
                    assertTrue("$className can be constructed in the typings only", node!!.hasWentThroughSettingMembers())
                } else {
                    assertTrue("$className.$member is typed but not in the metadata", member in reachable)
                }
            }
        }
    }

    @Test
    fun `what the metadata leaves out is not typed`() {
        for (name in listOf("internalMethod", "privateMethod", "internalCounter", "internalJvmField", "INTERNAL_CONST",
                "KotlinPrivateClass", "NestedInPrivate", "packageMethod", "PACKAGE_CONSTANT", "NestedInPackagePrivate",
                "privateNestedMethod", "PrivateCallback", "Unnamed", "internalClassMethod")) {
            assertFalse("$name should not be typed", Regex("\\b$name\\b").containsMatchIn(typings))
        }
    }

    @Test
    fun `what the metadata exposes is typed`() {
        // JNI ignores Java's access checks, so the metadata keeps package-private classes and what uses them.
        for (declaration in listOf("public visible(): number;", "public forSubclasses(): number;",
                "public static readonly CONST = 1;", "public static companionField: number;", "public jvmField: number;",
                "public static staticVisible(): number;", "public static readonly CONSTANT = 1;",
                "public nestedMethod(): number;", "export class JavaPackagePrivate ", "export class PackagePrivateNested ",
                "public takesPackagePrivate(value: com.telerik.metadata.exposedfixture.JavaPackagePrivate): void;",
                "public privateNestedResult(): com.telerik.metadata.exposedfixture.JavaExposed.PrivateNested;",
                "export class PrivateNested ", "export class ImplementsPrivate extends java.lang.Object {", "public callback(): void;",
                "public unnamedResult(): com.telerik.metadata.exposedfixture.JavaExposed.ExposedBase;",
                "public unnamedField: com.telerik.metadata.exposedfixture.JavaExposed.ExposedBase;",
                "public kotlinInternalResult(): com.telerik.metadata.exposedfixture.KotlinInternalClass;",
                "export class KotlinInternalClass ")) {
            assertTrue("Expected `$declaration`", typings.contains(declaration))
        }
    }

    // Class binary name to the names of the methods and fields its declaration lists.
    private fun declaredMembers(): Map<String, Set<String>> {
        val classDeclaration = Regex("^\\s*export (?:abstract )?(?:class|interface) (\\w+)")
        val scope = Regex("^\\s*(?:declare |export )namespace ([\\w.]+) \\{")
        val member = Regex("^\\s*public (?:static )?(?:abstract )?(?:readonly )?(\\w+)\\s*[(:<=]")

        val result = LinkedHashMap<String, MutableSet<String>>()
        val names = ArrayList<String>()
        var current: MutableSet<String>? = null
        for (line in typings.lines()) {
            val trimmed = line.trim()
            val classMatch = classDeclaration.find(line)
            val scopeMatch = scope.find(line)
            when {
                classMatch != null -> {
                    names.add(classMatch.groupValues[1])
                    current = result.getOrPut(binaryName(names)) { LinkedHashSet() }
                }
                scopeMatch != null -> {
                    names.add(scopeMatch.groupValues[1])
                    current = null
                }
                trimmed == "}" -> {
                    if (names.isNotEmpty()) {
                        names.removeAt(names.size - 1)
                    }
                    current = null
                }
                current != null -> member.find(line)?.groupValues?.get(1)
                        ?.takeIf { it != "class" }
                        ?.let { current.add(it) }
            }
        }
        return result
    }

    // Typings nest a class's nested classes in a namespace named after it.
    private fun binaryName(names: List<String>): String {
        for (nested in 0 until names.size) {
            val outer = names.subList(0, names.size - nested).joinToString(".")
            val name = (listOf(outer) + names.subList(names.size - nested, names.size)).joinToString("$")
            if (name in fixtureClasses) {
                return name
            }
        }
        throw AssertionError("${names.joinToString(".")} is typed but is not a fixture class")
    }

    private fun reachableNames(className: String): Set<String> {
        val names = HashSet<String>()
        var node = classNodes[className]
        while (node != null) {
            node.instanceMethods.forEach { names.add(it.name) }
            node.staticMethods.forEach { names.add(it.name) }
            node.instanceFields.forEach { names.add(it.name) }
            node.staticFields.forEach { names.add(it.name) }
            node.properties.forEach { names.add(it.propertyName) }
            node = node.baseClassNode
        }
        return names
    }
}

package com.telerik.dts;

import com.telerik.InputParameters;
import com.telerik.metadata.ExposedApi;
import com.telerik.metadata.parsing.kotlin.KotlinTypeInfo;

import org.apache.bcel.classfile.AnnotationEntry;
import org.apache.bcel.classfile.Attribute;
import org.apache.bcel.classfile.Constant;
import org.apache.bcel.classfile.ConstantDouble;
import org.apache.bcel.classfile.ConstantFloat;
import org.apache.bcel.classfile.ConstantInteger;
import org.apache.bcel.classfile.ConstantLong;
import org.apache.bcel.classfile.ConstantString;
import org.apache.bcel.classfile.ConstantValue;
import org.apache.bcel.classfile.Field;
import org.apache.bcel.classfile.FieldOrMethod;
import org.apache.bcel.classfile.JavaClass;
import org.apache.bcel.classfile.LocalVariable;
import org.apache.bcel.classfile.LocalVariableTable;
import org.apache.bcel.classfile.Method;
import org.apache.bcel.classfile.Signature;
import org.apache.bcel.generic.ArrayType;
import org.apache.bcel.generic.BasicType;
import org.apache.bcel.generic.ObjectType;
import org.apache.bcel.generic.ReferenceType;
import org.apache.bcel.generic.Type;
import org.apache.bcel.util.BCELComparator;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.Queue;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Created by plamen5kov on 6/17/16.
 */
public class DtsApi {
    public static List<Tuple<String, Integer>> externalGenerics = new ArrayList<>();
    public static List<Tuple<String, Integer>> generics = new ArrayList<>();
    public static String JavaLangObject = "java.lang.Object";

    private static Map<String, String> globalAliases = new HashMap<>();

    private Map<String, String> extendsOverrides = new HashMap<>();
    private Map<String, String> superOverrides = new HashMap<>();
    private Map<String, String> typeOverrides = new HashMap<>();

    private StringBuilder2 sbContent;
    private Set<String> references;
    private String currentFileClassname;
    private Set<String> baseMethodNames;
    private List<Method> baseMethods;
    private Map<String, Method> mapNameMethod;
    // By identity: BCEL's Method.equals compares only name and descriptor.
    private Set<Method> copiedBaseMethods;
    // Each declared line, mapped to the JVM methods (name + descriptor) it was rendered from.
    private Map<String, Set<String>> declaredMethodContents;
    private Set<String> ownMethodContents;
    // By identity, for the same reason as copiedBaseMethods.
    private Set<Method> ownMethods;
    // Whether the class itself declares a written no-argument constructor. Constructors copied from
    // its bases are written too, but Java does not inherit them.
    private boolean hasOwnNoArgConstructor;
    // The instance members the supertypes are written with, by name and kind. TypeScript rejects a
    // member whose kind differs from a supertype's (TS2416, TS2425), so the class writes all its
    // instance members of such a name as one `any` property.
    private Set<String> supertypeFieldNames;
    private Set<String> supertypeMethodNames;
    private Set<String> clashingFieldNames;
    // Keyed by the property's line.
    private Map<String, AnyProperty> anyProperties;
    private final Map<String, KotlinTypeInfo> kotlinInfoCache = new HashMap<>();
    private ExposedApi exposedApi;
    private KotlinTypeInfo currentClassKotlin = KotlinTypeInfo.NOT_KOTLIN;
    private boolean mergeClassVersions;
    private boolean nullableUnknownTypes;
    private String[] namespaceParts;
    private final Map<String, Boolean> shadowedRoots = new HashMap<>();
    private final List<String> openNamespaces = new ArrayList<>();
    private int indent = 0;
    private boolean allGenericImplements;
    private Pattern isWordPattern = Pattern.compile("^[\\w\\d]+$");
    private int ignoreObfuscatedNameLength;
    private HashSet<String> warnedMissing = new HashSet<>();
    private Pattern jsFieldPattern = Pattern.compile("^[a-zA-Z$_][a-zA-Z0-9$_]*$");

    private final ApiLevels apiLevels;

    // ns:native module output: each class is written into its package's body, and its package
    // segments are the module rather than namespaces.
    private final boolean nsNativeModules;
    // Whether a method's own type parameters are declared and a wildcard is written as its bound,
    // rather than the method written with the erasure of its signature and the wildcard as any.
    private final boolean writeGenerics;
    // The type parameters of the method being written, which its signature refers to by name.
    private Set<String> methodTypeVariables = Collections.emptySet();
    // The class each collected method was declared in: the metadata decides a member by its
    // declaring class, and a member written into a subtype has its declaring class's type variables
    // replaced with what the subtype passes for them.
    private final Map<Method, JavaClass> declaringClasses = new IdentityHashMap<>();
    // While a member declared in a supertype is written: that supertype's type variables, mapped to
    // the type arguments they receive from the class being written. Null while writing own members.
    private Map<String, Type> memberSubstitution;
    private final Map<String, Map<String, Map<String, Type>>> supertypeArgumentsCache = new HashMap<>();
    // Keyed by library, then package: under --per-library a package's classes can come from several.
    private final Map<String, Map<String, StringBuilder2>> packageBodies = new LinkedHashMap<>();
    private final Map<String, Map<String, List<NsNativeModules.Declaration>>> packageDeclarations = new LinkedHashMap<>();
    private String currentLibrary = "";
    private String currentPackage;
    private String currentPackageLibrary;

    private Set<String> reservedJsKeywords = Set.of(
            "abstract", "arguments", "await", "boolean",
            "break", "byte", "case", "catch",
            "char", "class", "const", "continue",
            "debugger", "default", "delete", "do",
            "double", "else", "enum", "eval",
            "export", "extends", "false", "final",
            "finally", "float", "for", "function",
            "goto", "if", "implements", "import",
            "in", "instanceof", "int", "interface",
            "let", "long", "native", "new",
            "null", "package", "private", "protected",
            "public", "return", "short", "static",
            "super", "switch", "synchronized", "this",
            "throw", "throws", "transient", "true",
            "try", "typeof", "var", "void",
            "volatile", "while", "with", "yield"
    );

    public DtsApi(boolean allGenericImplements, InputParameters inputParameters) throws Exception {
        this.allGenericImplements = allGenericImplements;
        File apiVersions = inputParameters.getApiVersions();
        this.apiLevels = apiVersions == null ? null : ApiLevels.read(apiVersions, inputParameters.getMinSdk());
        if (this.apiLevels != null) {
            // Naming the level makes an api-versions.xml taken from an older platform than the jars
            // visible, which otherwise just degrades the annotations quietly.
            System.out.println("Read API levels up to " + this.apiLevels.highestLevel() + " from " + apiVersions);
        }
        this.ignoreObfuscatedNameLength = inputParameters.getIgnoreObfuscatedNameLength();
        this.mergeClassVersions = inputParameters.getMergeClassVersions();
        this.nullableUnknownTypes = inputParameters.getNullableUnknownTypes();
        this.nsNativeModules = inputParameters.getNsNativeModules();
        this.writeGenerics = inputParameters.getGenerics();
        this.indent = 0;

        overrideFieldComparator();
        setOverrides();
        setTypeOverrides();
        setGlobalAliases();

    }

    /** What the runtime installs for the same classes: nothing it leaves out is declared. */
    public void setExposedApi(ExposedApi exposedApi) {
        this.exposedApi = exposedApi;
    }

    public String generateDtsContent(List<JavaClass> javaClasses) {
        if ((javaClasses != null) && (javaClasses.size() > 0)) {
            references = new HashSet<>();
            if (!nsNativeModules) {
                sbContent = new StringBuilder2();
            }

            // process class scope
            for (int i = 0; i < javaClasses.size(); i++) {
                // Keyed on the declaration alone: two members can render the same TypeScript and
                // only one can be written, so which survives must not depend on the comment.
                Map<String, ApiLevels.Tags> methods = new LinkedHashMap<>();

                JavaClass currClass = javaClasses.get(i);
                currentFileClassname = currClass.getClassName();


                String simpleClassName = getSimpleClassname(currClass);
                if (isObfuscated(simpleClassName)) {
                    continue;
                }

                this.currentClassKotlin = KotlinTypeInfo.of(currClass);
                if (this.exposedApi.rejectsClass(currentFileClassname)) {
                    continue;
                }
                Signature signature = this.getSignature(currClass);
                TypeDefinition typeDefinition = null;
                if (signature != null) {
                    typeDefinition = new TypeDefinition(signature.getSignature(), currentFileClassname);
                }

                if (currentFileClassname.startsWith("java.util.function") ||
                        currentFileClassname.startsWith("android.support.v4.media.routing.MediaRouterJellybeanMr1") ||
                        currentFileClassname.startsWith("android.support.v4.media.routing.MediaRouterJellybeanMr2") ||
                        currentFileClassname.contains(".debugger.") ||
                        currentFileClassname.endsWith("package-info") ||
                        currentFileClassname.endsWith("module-info") ||
                        currentFileClassname.endsWith("Kt") ||
                        hasUnspellableNameSegment(currentFileClassname)) {
                    continue;
                }

                // check if processed class hijacks a namespace
                // TODO: optimize

                this.namespaceParts = currentFileClassname.split("\\.");
                this.shadowedRoots.clear();
                if (isIgnoredNamespace()) {
                    System.out.println(String.format("Found ignored namespace. %s", String.join(".", this.namespaceParts)));
                    continue;
                }

                boolean isInterface = currClass.isInterface();
                boolean isAbstract = currClass.isAbstract();

                if (nsNativeModules) {
                    String classPackage = currClass.getPackageName();
                    if (classPackage.isEmpty()) {
                        System.out.println(String.format("Skipping %s: a class in the default package has no ns:native module", currentFileClassname));
                        continue;
                    }
                    if (!classPackage.equals(currentPackage) || !currentLibrary.equals(currentPackageLibrary)) {
                        if (sbContent != null) {
                            closePackage(null);
                        }
                        currentPackage = classPackage;
                        currentPackageLibrary = currentLibrary;
                        sbContent = packageBodies.computeIfAbsent(currentLibrary, k -> new LinkedHashMap<>())
                                .computeIfAbsent(classPackage, k -> new StringBuilder2());
                    }
                }

                this.indent = closePackage(currClass);
                this.indent = openPackage(currClass);

                String tabs = getTabs(this.indent);

                String extendsLine = getExtendsLine(currClass, typeDefinition);
                if (!isInterface) {
                    String declaredName = simpleClassName.equals("AccessibilityDelegate") ? getFullClassNameConcatenated(currClass) : simpleClassName;
                    extendsLine = withoutShadowedNestedClasses(currClass, typeDefinition, declaredName, extendsLine, tabs);
                }

                // currentFileClassname here, clazz.getClassName() for members: both give the same
                // $-separated internal name the levels are keyed by, and both have to keep doing so.
                if (this.apiLevels != null) {
                    String classComment = apiLevelComment(tabs, this.apiLevels.tagsForClass(currentFileClassname).render());
                    if (!classComment.isEmpty()) {
                        sbContent.appendln(classComment);
                    }
                }

                String typeSuffix = getTypeSuffix(currentFileClassname, typeDefinition, extendsLine);
                if (simpleClassName.equals("AccessibilityDelegate")) {
                    sbContent.appendln(tabs + "export class " + getFullClassNameConcatenated(currClass) + typeSuffix + extendsLine + " {");
                } else {
                    sbContent.appendln(tabs + "export" + (isAbstract && !isInterface ? " abstract " : " ") + "class " + simpleClassName + typeSuffix + extendsLine + " {");
                }
                if (nsNativeModules) {
                    List<NsNativeModules.Declaration> declarations = packageDeclarations.computeIfAbsent(currentPackageLibrary, k -> new LinkedHashMap<>())
                            .computeIfAbsent(currentPackage, k -> new ArrayList<>());
                    List<String> path = new ArrayList<>(openNamespaces);
                    if (simpleClassName.equals("AccessibilityDelegate")) {
                        declarations.add(new NsNativeModules.Declaration(path, getFullClassNameConcatenated(currClass), typeSuffix.trim(), true));
                        declarations.add(new NsNativeModules.Declaration(path, simpleClassName, "", false));
                    } else {
                        declarations.add(new NsNativeModules.Declaration(path, simpleClassName, typeSuffix.trim(), true));
                    }
                }
                // process member scope

                mapNameMethod = new HashMap<>();
                copiedBaseMethods = Collections.newSetFromMap(new IdentityHashMap<>());
                declaredMethodContents = new HashMap<>();
                ownMethodContents = new HashSet<>();
                ownMethods = Collections.newSetFromMap(new IdentityHashMap<>());
                hasOwnNoArgConstructor = false;
                ownMethods.addAll(Arrays.asList(methodsOf(currClass)));
                if (this.mergeClassVersions) {
                    for (JavaClass version : ClassRepo.findAllVersions(currentFileClassname)) {
                        ownMethods.addAll(Arrays.asList(methodsOf(version)));
                    }
                }
                anyProperties = new HashMap<>();
                clashingFieldNames = new HashSet<>();

                loadBaseMethods(currClass); //loaded in "baseMethodNames" and "baseMethods"

                addClassField(currClass);

                // process constructors for interfaces
                if (isInterface) {
                    List<JavaClass> allInterfaces = getAllInterfaces(currClass);

                    List<Method> allInterfacesMethods = getAllInterfacesMethods(allInterfaces);
                    Set<Field> allInterfaceFields = getAllInterfacesFields(allInterfaces);

                    processInterfaceConstructor(currClass, typeDefinition, allInterfaces);

                    for (Method method : allInterfacesMethods) {
                        processMethod(method, currClass, typeDefinition, methods);
                    }

                    for (Field f : allInterfaceFields) {
                        processField(f, currClass, typeDefinition, methods);
                    }
                } else {
                    List<FieldOrMethod> members = getMembers(currClass, getAllInterfaces(currClass));
                    for (FieldOrMethod member : members) {
                        if (member instanceof Field && !member.isStatic() && supertypeMethodNames.contains(member.getName())
                                && isWrittenField((Field) member, currClass)
                                && !this.currentClassKotlin.isInternalField(member.getName(), member.getSignature(), this::kotlinInfoOf)) {
                            clashingFieldNames.add(member.getName());
                        }
                    }
                    for (FieldOrMethod fieldOrMethod : members) {
                        if (fieldOrMethod instanceof Field) {
                            processField((Field) fieldOrMethod, currClass, typeDefinition, methods);
                        } else if (fieldOrMethod instanceof Method) {
                            processMethod((Method) fieldOrMethod, currClass, typeDefinition, methods);
                        } else {
                            throw new IllegalArgumentException("Argument is not method or field");
                        }
                    }
                    // process member scope end
                }

                if (!isInterface) {
                    HashSet<JavaClass> allInterfaces = new HashSet<>(getAllInterfaces(currClass));

                    List<JavaClass> allClasses = getAllSuperClasses(currClass);

                    // Include interfaces of extended classes
                    for (JavaClass jclass : allClasses) {
                        allInterfaces.addAll(getInterfaces(jclass));
                    }

                    List<Method> allInterfacesMethods = getAllInterfacesMethods(allInterfaces);

                    for (Method method : allInterfacesMethods) {
                        processMethod(method, currClass, typeDefinition, methods);
                    }
                }

                // A native subclass's super() receives the options when Java creates the instance.
                // Only a class with a no-argument constructor can also be created from JavaScript
                // with options alone. The options types live in ns:interop, which only typings
                // written as ns:native modules reference.
                String optionsConstructor = null;
                if (nsNativeModules && !isInterface && !currClass.isEnum()) {
                    String options = null;
                    if (!currClass.isFinal()) {
                        options = hasOwnNoArgConstructor ? "ClassOptions" : "NativeOptions";
                    } else if (!methods.containsKey(getTabs(this.indent + 1) + "public constructor();")
                            && extendsNestedClassOfOuterBase(currClass)) {
                        // TypeScript requires the static side to stay assignable to the base
                        // nested class's, options constructor included, unless a no-argument
                        // constructor stands in for it.
                        options = "NativeOptions";
                    }
                    if (options != null) {
                        optionsConstructor = getTabs(this.indent + 1) + "public constructor(options: import(\"ns:interop\")." + options + ");";
                    }
                }

                writeMethods(methods, optionsConstructor);

                sbContent.appendln(tabs + "}");
                if (getSimpleClassname(currClass).equals("AccessibilityDelegate")) {
                    String innerClassAlias = "export type " + getSimpleClassname(currClass) + " = " + getFullClassNameConcatenated(currClass);
                    sbContent.appendln(tabs + innerClassAlias);
                }
            }
            if (sbContent != null) {
                closePackage(null);
            }
            // process class scope end

            String[] refs = references.toArray(new String[references.size()]);
            Arrays.sort(refs);
        }

        return nsNativeModules || sbContent == null ? "" : sbContent.toString();
    }

    /** The library the classes generated next come from, in ns:native module output under --per-library. */
    public void setLibrary(String library) {
        this.currentLibrary = library;
    }

    /** The module body of each package, by library, in ns:native module output. */
    public Map<String, Map<String, StringBuilder2>> getPackageBodies() {
        return packageBodies;
    }

    /** The classes each package declares, by library, in ns:native module output. */
    public Map<String, Map<String, List<NsNativeModules.Declaration>>> getPackageDeclarations() {
        return packageDeclarations;
    }

    public static Map<String, String> getGlobalAliases() {
        return globalAliases;
    }

    public static String serializeGenerics() {
        StringBuilder sb = new StringBuilder();
        sb.append("//Generics information:\n");
        for (Tuple<String, Integer> generic : generics) {
            sb.append(String.format("//%s:%s\n", generic.x, generic.y));
        }
        return sb.toString();
    }

    public static void loadGenericsFromStream(InputStream stream) throws Exception {
        List<String> doc =
                new BufferedReader(new InputStreamReader(stream,
                        StandardCharsets.UTF_8)).lines().collect(Collectors.toList());
        loadGenericsLines(doc);
    }

    public static void loadGenericsLines(List<String> lines) throws Exception {
        for (String line : lines) {
            if (!line.equals("")) {
                while (line.startsWith("/")) {
                    line = line.substring(1, line.length());
                }
                String[] parts = line.split(":");
                if (parts.length != 2) {
                    throw new Exception(String.format("Invalid generic info(%s)", line));
                }
                externalGenerics.add(new Tuple<>(parts[0], Integer.parseInt(parts[1])));
            }
        }
    }

    // A --super class is referenced but never generated, so getTypeSuffix never records its arity.
    public static void loadGenericsFromClasses(Collection<JavaClass> classes) {
        Set<String> known = new HashSet<>();
        for (Tuple<String, Integer> generic : externalGenerics) {
            known.add(generic.x);
        }
        for (JavaClass clazz : classes) {
            for (Attribute attribute : clazz.getAttributes()) {
                if (!(attribute instanceof Signature)) {
                    continue;
                }
                List<TypeDefinition.GenericDefinition> definitions =
                        new TypeDefinition(((Signature) attribute).getSignature(), clazz.getClassName()).getGenericDefinitions();
                String name = clazz.getClassName().replace("$", ".");
                if (definitions != null && !definitions.isEmpty() && known.add(name)) {
                    externalGenerics.add(new Tuple<>(name, definitions.size()));
                }
            }
        }
    }

    public static void loadGenerics(File inputFile) throws Exception {
        System.out.println("loadGenerics from file: " + inputFile.getAbsolutePath());
        try {
            List<String> lines = Files.readAllLines(inputFile.toPath());
            loadGenericsLines(lines);
        } catch (Exception e) {
            throw new Exception(String.format("%s in file %s", e.getMessage(), inputFile));
        }
    }

    // Adds javalangObject types to all generics which are used without types
    public static String replaceGenericsInText(String content) {
        String any = "any";
        String result = content;

        List<Tuple<String, Integer>> allGenerics = Stream.concat(generics.stream(), externalGenerics.stream()).collect(Collectors.toList());

        for (Tuple<String, Integer> generic : allGenerics) {
            result = replaceNonGenericUsage(result, generic.x, generic.y, any);
            String globalAliasedClassName = getGlobalAliasedClassName(generic.x);
            if (!generic.x.equals(globalAliasedClassName)) {
                result = replaceNonGenericUsage(result, globalAliasedClassName, generic.y, any);
            }
        }

        return result;
    }

    private static String replaceNonGenericUsage(String content, String className, Integer occurencies, String javalangObject) {
        String result = content;
        Pattern usedAsNonGenericPattern = Pattern.compile(className.replace(".", "\\.") + "(?<Suffix>[^a-zA-Z\\d^\\.^\\$^\\<])");
        Matcher matcher = usedAsNonGenericPattern.matcher(result);

        if (!matcher.find())
            return content;

        List<String> arguments = new ArrayList<>();
        for (int i = 0; i < occurencies; i++) {
            arguments.add(javalangObject);
        }
        String classSuffix = "<" + String.join(",", arguments) + ">";

        System.out.println(String.format("Appending %s to occurrences of class %s without passed generic types", classSuffix, className));

        String replaceString = String.format("%s%s$1", className, classSuffix);
        result = matcher.replaceAll(replaceString);
        return result;
    }

    private String getExtendsLine(JavaClass currClass, TypeDefinition typeDefinition) {
        String override = this.extendsOverrides.get(currClass.getClassName());
        if (override != null) {
            System.out.println(String.format("Found extends override for class %s - %s", currClass.getClassName(), override));
            return " extends " + unshadowed(override);
        }
        if (typeDefinition != null) {
            StringBuilder result = new StringBuilder();
            ReferenceType parent = typeDefinition.getParent();

            List<ReferenceType> interfaces = typeDefinition.getInterfaces();
            if (parent != null) {
                String parentType = isHiddenSupertype(parent) ? null : getTypeScriptTypeFromJavaType(parent, typeDefinition);
                result.append(" extends ");
                result.append(parentType == null || isAnyType(parentType) ? referenceTo(DtsApi.JavaLangObject) : parentType);
            }
            if (interfaces.size() == 1 || (this.allGenericImplements && interfaces.size() > 0)) {
                List<String> implemented = new ArrayList<>();
                for (ReferenceType referenceType : interfaces) {
                    if (isHiddenSupertype(referenceType)) {
                        continue;
                    }
                    String tsType = getTypeScriptTypeFromJavaType(referenceType, typeDefinition);
                    if (!this.isPrimitiveTSType(tsType) && !isAnyType(tsType)) {
                        implemented.add(tsType);
                    }
                }
                if (!implemented.isEmpty()) {
                    result.append(" implements ").append(String.join(", ", implemented));
                }
            }
            return result.toString();
        } else {
            JavaClass superClass = getSuperClass(currClass);
            List<JavaClass> interfaces = getInterfaces(currClass);
            if (interfaces.size() == 1 && superClass == null && currClass.getSuperclassName().equals(DtsApi.JavaLangObject)) {
                superClass = interfaces.get(0);
                interfaces.clear();
            }
            return getExtendsLine(superClass, interfaces);
        }
    }

    private String getExtendsLine(JavaClass superClass, List<JavaClass> interfaces) {
        StringBuilder implementsSegmentSb = new StringBuilder();
        String implementsSegment = "";
        if (interfaces.size() > 0) {
            implementsSegmentSb.append(" implements ");

            for (JavaClass clazz : interfaces) {
                if (isUnusableSupertype(clazz)) {
                    continue;
                }
                String implementedInterface = referenceTo(clazz.getClassName().replaceAll("\\$", "\\."));

                implementsSegmentSb.append(implementedInterface + ", ");
            }

            int lastComma = implementsSegmentSb.lastIndexOf(",");
            implementsSegment = lastComma < 0 ? "" : implementsSegmentSb.substring(0, lastComma);

        }

        if (superClass != null) {
            String extendedClass = isUnusableSupertype(superClass)
                    ? DtsApi.JavaLangObject
                    : superClass.getClassName().replaceAll("\\$", "\\.");

            if (!extendedClass.equals(DtsApi.JavaLangObject)) {
                // check for type override
                String override = this.typeOverrides.get(extendedClass);
                if (override != null) {
                    System.out.println(String.format("Found type override for class %s - %s", extendedClass, override));
                    extendedClass = override;
                }
            }

            if (isAnyType(extendedClass)) {
                extendedClass = DtsApi.JavaLangObject;
            }
            extendedClass = referenceTo(extendedClass);

            return " extends " + extendedClass + implementsSegment;
        } else {
            return implementsSegment;
        }
    }

    // TypeScript checks a class's static side against its base's, and nested classes are part of
    // the static side, so a nested class shadowing an unrelated one of an ancestor (which Java
    // allows) fails the extends clause with TS2417. Such a class extends a `<Name>$base` constant
    // typed as the base without those nested classes. The `$` keeps it from colliding with a
    // generated name, since nested classes are always written with a dot.
    private String withoutShadowedNestedClasses(JavaClass clazz, TypeDefinition typeDefinition, String declaredName, String extendsLine, String tabs) {
        String extendsKeyword = " extends ";
        if (!extendsLine.startsWith(extendsKeyword)) {
            return extendsLine;
        }

        List<String> shadowed = shadowedNestedClasses(clazz);
        if (shadowed.isEmpty()) {
            return extendsLine;
        }

        int implementsAt = extendsLine.indexOf(" implements ");
        String baseType = extendsLine.substring(extendsKeyword.length(), implementsAt < 0 ? extendsLine.length() : implementsAt);
        // A constant cannot see the class's own type parameters, so a base type that names them is
        // given its own through a generic construct signature, and the class passes its parameters.
        List<String> typeParameters = new ArrayList<>();
        boolean namesTypeParameters = false;
        if (typeDefinition != null && typeDefinition.getGenericDefinitions() != null) {
            for (TypeDefinition.GenericDefinition definition : typeDefinition.getGenericDefinitions()) {
                typeParameters.add(definition.getLabel());
                if (Pattern.compile("\\b" + Pattern.quote(definition.getLabel()) + "\\b").matcher(baseType).find()) {
                    namesTypeParameters = true;
                }
            }
        }
        if (namesTypeParameters && !writeGenerics) {
            return extendsLine;
        }
        String typeParameterList = namesTypeParameters ? "<" + String.join(", ", typeParameters) + ">" : "";

        int typeArgumentsAt = baseType.indexOf('<');
        String baseValue = typeArgumentsAt < 0 ? baseType : baseType.substring(0, typeArgumentsAt);
        String omitted = shadowed.stream().map(name -> "\"" + name + "\"").collect(Collectors.joining(" | "));
        String constant = declaredName + "$base";
        sbContent.appendln(String.format("%sconst %s: Omit<typeof %s, %s> & (abstract new %s(...args: any[]) => %s);",
                tabs, constant, baseValue, omitted, typeParameterList, baseType));
        return extendsKeyword + constant + typeParameterList + (implementsAt < 0 ? "" : extendsLine.substring(implementsAt));
    }

    private List<String> shadowedNestedClasses(JavaClass clazz) {
        Set<String> own = ClassRepo.nestedClassNames(clazz.getClassName());
        if (own.isEmpty()) {
            return Collections.emptyList();
        }

        Set<String> shadowed = new TreeSet<>();
        Set<String> visited = new HashSet<>();
        for (JavaClass ancestor = getSuperClass(clazz); ancestor != null && visited.add(ancestor.getClassName()); ancestor = getSuperClass(ancestor)) {
            for (String name : ClassRepo.nestedClassNames(ancestor.getClassName())) {
                // Written as a concatenated class plus a type alias, so never part of a static side.
                if (name.equals("AccessibilityDelegate")) {
                    continue;
                }
                if (!own.contains(name)) {
                    continue;
                }
                String ownNested = clazz.getClassName() + "$" + name;
                String ancestorNested = ancestor.getClassName() + "$" + name;
                // TypeScript relates generic construct signatures by inferring the subclass's type
                // arguments from its members, which Java overloads routinely defeat, so a generic
                // nested subclass cannot be relied on to keep the static sides compatible.
                if (!isSubclassOf(ownNested, ancestorNested) || (writeGenerics && (isGeneric(ownNested) || isGeneric(ancestorNested)))) {
                    shadowed.add(name);
                }
            }
        }
        return new ArrayList<>(shadowed);
    }

    // Whether the class extends the same-named nested class of a base of its outer class, which
    // makes TypeScript compare their static sides.
    private boolean extendsNestedClassOfOuterBase(JavaClass clazz) {
        String className = clazz.getClassName();
        int separator = className.lastIndexOf('$');
        if (separator < 0) {
            return false;
        }
        String name = className.substring(separator + 1);
        JavaClass outer = ClassRepo.findClass(className.substring(0, separator));
        if (outer == null || name.equals("AccessibilityDelegate")) {
            return false;
        }
        Set<String> visited = new HashSet<>();
        for (JavaClass ancestor = getSuperClass(outer); ancestor != null && visited.add(ancestor.getClassName()); ancestor = getSuperClass(ancestor)) {
            if (ClassRepo.nestedClassNames(ancestor.getClassName()).contains(name)
                    && isSubclassOf(className, ancestor.getClassName() + "$" + name)) {
                return true;
            }
        }
        return false;
    }

    private static boolean isGeneric(String className) {
        JavaClass clazz = ClassRepo.findClass(className);
        if (clazz == null) {
            return false;
        }
        for (Attribute attribute : clazz.getAttributes()) {
            if (attribute instanceof Signature) {
                return ((Signature) attribute).getSignature().startsWith("<");
            }
        }
        return false;
    }

    private boolean isSubclassOf(String className, String ancestorName) {
        Set<String> visited = new HashSet<>();
        for (JavaClass current = ClassRepo.findClass(className); current != null && visited.add(current.getClassName()); current = getSuperClass(current)) {
            if (current.getClassName().equals(ancestorName)) {
                return true;
            }
        }
        return false;
    }

    // java.lang.Object, ignored types, overrides and private Google classes all come out as any,
    // possibly followed by a comment naming the type, and a class can neither extend nor implement any.
    private static boolean isAnyType(String tsType) {
        return tsType.equals("any") || tsType.startsWith("any /*");
    }

    private boolean isUnusableSupertype(JavaClass clazz) {
        return hasUnspellableNameSegment(clazz.getClassName()) || isIgnoredType(clazz.getClassName().replace('$', '.'))
                || this.exposedApi.rejectsClass(clazz.getClassName());
    }

    private String getAliasedClassName(String className) {
        return mangleRootClassname(className);
    }

    // How the current class spells a reference to a dotted class name.
    private String referenceTo(String className) {
        if (!typeBelongsInCurrentTopLevelNamespace(className)) {
            String aliased = getAliasedClassName(className);
            if (!aliased.equals(className)) {
                return aliased;
            }
        }
        return unshadowed(className);
    }

    // TypeScript resolves the first segment of a qualified name in each enclosing namespace before
    // the global scope, so a nested namespace or class named like a root package hides that root
    // from everything written inside the namespace that contains it.
    private String unshadowed(String className) {
        int dot = className.indexOf('.');
        if (dot < 0) {
            return className;
        }
        String root = className.substring(0, dot);
        boolean shadowed = shadowedRoots.computeIfAbsent(root, name -> {
            String[] scopes = currentFileClassname.split("[.$]");
            // A module body is not inside its package's namespaces, only in a scope of its classes.
            int first = nsNativeModules ? currentPackage.split("\\.").length : 1;
            for (int i = first; i < scopes.length; i++) {
                if (ClassRepo.declares(String.join(".", Arrays.copyOfRange(scopes, 0, i)), name, nsNativeModules)) {
                    return true;
                }
            }
            return false;
        });
        return shadowed ? "globalThis." + className : className;
    }

    private boolean typeBelongsInCurrentTopLevelNamespace(String className) {
        return className.startsWith(this.namespaceParts[0] + ".");
    }

    private static String getGlobalAliasedClassName(String className) {
        String[] parts = className.split("\\.");
        String rootNamespace = parts[0];
        if (globalAliases.containsKey(parts[0])) {
            String aliasedNamespace = globalAliases.get(rootNamespace);
            parts = Arrays.copyOfRange(parts, 1, parts.length);
            String result = aliasedNamespace;
            if (parts.length > 0) {
                result += "." + String.join(".", parts);
            }
            return result;
        } else {
            return className;
        }
    }

    private String mangleRootClassname(String className) {
        String[] parts = className.split("\\.");
        String rootNamespace = parts[0];
        if (globalAliases.containsKey(parts[0])) {
            String aliasedNamespace = DtsApi.globalAliases.get(rootNamespace);

            parts = Arrays.copyOfRange(parts, 1, parts.length);
            String result = aliasedNamespace;
            if (parts.length > 0) {
                result += "." + String.join(".", parts);
            }
            return result;
        }
        return className;
    }

    // Any class in a nesting chain can be skipped (internal, obfuscated, synthetic), so the previous
    // class says nothing reliable about which namespaces are open.
    private int closePackage(JavaClass currClass) {
        List<String> wanted = currClass == null ? Collections.emptyList() : enclosingNamespaces(currClass);
        int common = commonPrefixLength(wanted);
        while (openNamespaces.size() > common) {
            openNamespaces.remove(openNamespaces.size() - 1);
            sbContent.appendln(getTabs(openNamespaces.size()) + "}");
        }
        return openNamespaces.size();
    }

    private int openPackage(JavaClass currClass) {
        List<String> wanted = enclosingNamespaces(currClass);
        for (int idx = commonPrefixLength(wanted); idx < wanted.size(); idx++) {
            sbContent.appendln(getTabs(idx) + (idx == 0 && !nsNativeModules ? "declare " : "export ") + "namespace " + wanted.get(idx) + " {");
            openNamespaces.add(wanted.get(idx));
        }
        return openNamespaces.size();
    }

    private List<String> enclosingNamespaces(JavaClass javaClass) {
        String[] parts = javaClass.getClassName().split("[.$]");
        int first = 0;
        if (nsNativeModules && !javaClass.getPackageName().isEmpty()) {
            first = javaClass.getPackageName().split("\\.").length;
        }
        return Arrays.asList(parts).subList(first, parts.length - 1);
    }

    private int commonPrefixLength(List<String> wanted) {
        int common = 0;
        while (common < openNamespaces.size() && common < wanted.size()
                && openNamespaces.get(common).equals(wanted.get(common))) {
            common++;
        }
        return common;
    }

    private void processInterfaceConstructor(JavaClass classInterface, TypeDefinition typeDefinition, List<JavaClass> allInterfaces) {
        String tabs = getTabs(this.indent + 1);

        generateInterfaceConstructorContent(classInterface, typeDefinition, tabs, implementationMethods(allInterfaces));
    }

    private void generateInterfaceConstructorContent(JavaClass classInterface, TypeDefinition typeDefinition, String tabs, List<Tuple<Method, Boolean>> methods) {
        generateInterfaceConstructorCommentBlock(classInterface, tabs);

        sbContent.appendln(tabs + "public constructor(implementation: {");

        for (Tuple<Method, Boolean> method : methods) {
            Method m = method.x;
            sbContent.appendln(getTabs(this.indent + 2) + getMethodName(m) + (method.y ? "?" : "")
                    + getMethodSignature(classInterface, typeDefinition, m) + ";");
        }

        sbContent.appendln(tabs + "});");

        sbContent.appendln(tabs + "public constructor();");
    }

    // Every Java object already implements these, so an interface redeclaring one never requires it.
    private static final Set<String> objectMethods = Set.of("equals(Ljava/lang/Object;)Z", "hashCode()I", "toString()Ljava/lang/String;");

    // The methods an implementation object provides, each paired with whether it is optional: one per
    // JVM method (name and descriptor), in the order of its first declaration. As in the JVM's
    // selection of an interface method, only the maximally specific declarations count, and the
    // method has an implementation when exactly one of them is not abstract.
    private List<Tuple<Method, Boolean>> implementationMethods(List<JavaClass> interfaces) {
        Map<String, JavaClass> unique = new LinkedHashMap<>();
        for (JavaClass intface : interfaces) {
            unique.putIfAbsent(intface.getClassName(), intface);
        }

        Map<String, Set<String>> superInterfaces = new HashMap<>();
        Map<String, List<Tuple<JavaClass, Method>>> declarations = new LinkedHashMap<>();
        for (JavaClass intface : unique.values()) {
            Set<String> supers = new HashSet<>();
            for (JavaClass superInterface : getAllInterfaces(intface)) {
                if (superInterface != intface) {
                    supers.add(superInterface.getClassName());
                }
            }
            superInterfaces.put(intface.getClassName(), supers);

            for (Method m : methodsOf(intface)) {
                // Static methods include <clinit>, and private ones are not inherited.
                if (m.isStatic() || !m.isPublic()) {
                    continue;
                }
                declarations.computeIfAbsent(m.getName() + m.getSignature(), k -> new ArrayList<>()).add(new Tuple<>(intface, m));
            }
        }

        List<Tuple<Method, Boolean>> resolved = new ArrayList<>();
        Set<String> requiredNames = new HashSet<>();
        for (Map.Entry<String, List<Tuple<JavaClass, Method>>> entry : declarations.entrySet()) {
            List<Tuple<JavaClass, Method>> candidates = entry.getValue();
            List<Method> mostSpecific = new ArrayList<>();
            for (Tuple<JavaClass, Method> candidate : candidates) {
                String name = candidate.x.getClassName();
                if (candidates.stream().noneMatch(other -> superInterfaces.get(other.x.getClassName()).contains(name))) {
                    mostSpecific.add(candidate.y);
                }
            }

            // A synthetic bridge counts as the default it is, but is never declared: the declaration
            // shown is the most specific one written in the source.
            Method shown = Stream.concat(mostSpecific.stream(), candidates.stream().map(c -> c.y))
                    .filter(m -> !m.isSynthetic())
                    .findFirst()
                    .orElse(null);
            if (shown == null) {
                continue;
            }

            boolean optional = objectMethods.contains(entry.getKey())
                    || mostSpecific.stream().filter(m -> !m.isAbstract()).count() == 1;
            if (!optional) {
                requiredNames.add(shown.getName());
            }
            resolved.add(new Tuple<>(shown, optional));
        }

        // One JavaScript function serves every overload of a name, and TypeScript rejects overloads
        // that mix optional and required.
        List<Tuple<Method, Boolean>> methods = new ArrayList<>();
        for (Tuple<Method, Boolean> method : resolved) {
            methods.add(new Tuple<>(method.x, method.y && !requiredNames.contains(method.x.getName())));
        }
        return methods;
    }

    private void generateInterfaceConstructorCommentBlock(JavaClass classInterface, String tabs) {
        sbContent.appendln(tabs + "/**");
        sbContent.appendln(tabs + " * Constructs a new instance of the " + classInterface.getClassName() + " interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.");
        // sbContent.appendln(tabs + " * @param implementation - allows implementor to define their own logic for all public methods."); // <- causes too much noise
        sbContent.appendln(tabs + " */");
    }

    private List<JavaClass> getAllInterfaces(JavaClass classInterface) {
        ArrayList<JavaClass> interfaces = new ArrayList<>();
        // A class's Signature can name Iterator, or an interface extending it, in its implements
        // clause, which TypeScript accepts only if the class declares all of Iterator's members.
        // An interface leaves them out, or its implementation object would have to provide
        // Iterator's default methods.
        boolean withIterator = !classInterface.isInterface();

        Queue<JavaClass> classQueue = new LinkedList<>();
        classQueue.add(classInterface);

        while (!classQueue.isEmpty()) {
            JavaClass clazz = classQueue.poll();

            interfaces.add(clazz);

            classQueue.addAll(getInterfaces(clazz, withIterator));
        }

        return interfaces;
    }

    private List<JavaClass> getAllSuperClasses(JavaClass clazz) {
        ArrayList<JavaClass> classes = new ArrayList<>();

        Queue<JavaClass> classQueue = new LinkedList<>();
        classQueue.add(clazz);

        while (!classQueue.isEmpty()) {
            JavaClass currClazz = classQueue.poll();

            if (currClazz.getClassName().equals(DtsApi.JavaLangObject)) {
                break;
            }

            classes.add(currClazz);

            JavaClass sClass = getSuperClass(currClazz);

            if (sClass != null) {
                classQueue.add(getSuperClass(currClazz));
            }
        }

        return classes;
    }

    private List<JavaClass> getInterfaces(JavaClass classInterface) {
        return getInterfaces(classInterface, false);
    }

    private List<JavaClass> getInterfaces(JavaClass classInterface, boolean withIterator) {
        List<JavaClass> interfaces = new ArrayList<>();

        String[] interfaceNames = classInterface.getInterfaceNames();
        for (String intface : interfaceNames) {
            JavaClass clazz1 = ClassRepo.findClass(intface);

            // Added guard to prevent NullPointerExceptions in case libs are not provided - the dev can choose to include it and rerun the generator
            if (clazz1 == null) {
                if (!warnedMissing.contains(intface)) {
                    warnedMissing.add(intface);
                    System.out.println("ignoring definitions in missing dependency: " + intface);
                }
                continue;
            }

            String className = clazz1.getClassName();

            // TODO: Pete: Hardcoded until we figure out how to go around the 'type incompatible with Object' issue
            if ((className.equals("java.util.Iterator") && !withIterator) ||
                    className.equals("android.animation.TypeEvaluator") ||
                    className.equals("java.lang.Comparable") ||
                    className.startsWith("java.util.function")) {
                continue;
            }

            interfaces.add(clazz1);
        }

        return interfaces;
    }

    private List<Method> getAllInterfacesMethods(Collection<JavaClass> interfaces) {
        ArrayList<Method> allInterfacesMethods = new ArrayList<>();

        for (JavaClass clazz : interfaces) {
            Method[] intfaceMethods = methodsOf(clazz);
            allInterfacesMethods.addAll(Arrays.asList(intfaceMethods));
        }

        return allInterfacesMethods;
    }

    private Set<Field> getAllInterfacesFields(List<JavaClass> interfaces) {
        HashSet<Field> allInterfacesFields = new HashSet<>();

        for (JavaClass clazz : interfaces) {
            for (Field f : clazz.getFields()) {
                if (!isExposed(f, clazz)) {
                    continue;
                }
                // A companion object's field. A sub-interface would redeclare it as a static that
                // conflicts with the companion class it inherits from the declaring interface.
                if (f.isStatic() && f.getType() instanceof ObjectType
                        && ((ObjectType) f.getType()).getClassName().equals(clazz.getClassName() + "$" + f.getName())) {
                    continue;
                }
                allInterfacesFields.add(f);
            }
        }

        return allInterfacesFields;
    }

    //method related
    private void processMethod(Method method, JavaClass clazz, TypeDefinition typeDefinition, Map<String, ApiLevels.Tags> methods) {
        String name = method.getName();

        if (shouldIgnoreMember(name)) return;

        if (method.isSynthetic() || (!method.isPublic() && !method.isProtected()) || !isExposed(method)) {
            return;
        }

        if (this.currentClassKotlin.isInternalMember(name, method.getSignature())) {
            return;
        }

        // TODO: Pete: won't generate static initializers as invalid typescript properties
        if (clazz.isInterface() && name.equals("<clinit>")) {
            return;
        }

        String tabs = getTabs(this.indent + 1);

        cacheMethodBySignature(method); //cached in "mapNameMethod"

        // Declaring one overload hides every inherited overload of that name, so a class has to
        // repeat its bases' overloads to stay assignable to them. A base overload with a
        // descriptor already declared here can still differ in nullability; it is added after
        // this one as a sameDescriptorCopy, which writeMethods drops when the types match.
        // Constructors are exempt: TypeScript does not compare them with the base's.
        List<Method> sameDescriptor = new ArrayList<>();
        if (baseMethodNames.contains(name)) {
            for (Method baseMethod : baseMethods) {
                if (baseMethod.getName().equals(name)) {
                    String sig = getMethodFullSignature(baseMethod);
                    if (!mapNameMethod.containsKey(sig)) {
                        mapNameMethod.put(sig, baseMethod);
                        copiedBaseMethods.add(baseMethod);
                        addMethod(methods, clazz, typeDefinition, tabs, baseMethod, false);
                    } else if (!isConstructor(baseMethod) && copiedBaseMethods.add(baseMethod)) {
                        sameDescriptor.add(baseMethod);
                    }
                }
            }
        }

        addMethod(methods, clazz, typeDefinition, tabs, method, false);
        for (Method baseMethod : sameDescriptor) {
            addMethod(methods, clazz, typeDefinition, tabs, baseMethod, true);
        }
    }

    private void addMethod(Map<String, ApiLevels.Tags> methods, JavaClass clazz, TypeDefinition typeDefinition, String tabs, Method method, boolean sameDescriptorCopy) {
        String jvmMethod = method.getName() + method.getSignature();
        boolean own = ownMethods.contains(method);
        if (own && isConstructor(method) && method.getArgumentTypes().length == 0) {
            hasOwnNoArgConstructor = true;
        }
        ApiLevels.Tags tags = memberTags(clazz, jvmMethod, isDeprecated(method));
        String content = generateMethodContent(clazz, typeDefinition, tabs, method, method.isStatic());
        String name = method.getName();
        if (!method.isStatic() && !isConstructor(method) && (supertypeFieldNames.contains(name) || clashingFieldNames.contains(name))) {
            String property = tabs + "public " + getMethodName(method) + ": any;";
            anyProperties.computeIfAbsent(property, k -> new AnyProperty(name)).overloads.add(new Overload(content, sameDescriptorCopy, own));
            putMethod(methods, property, tags, sameDescriptorCopy, jvmMethod, own);
        } else {
            putMethod(methods, content, tags, sameDescriptorCopy, jvmMethod, own);
        }

        // The runtime resolves Outer.Companion to the static field holding the companion instance,
        // not to the nested class, so its methods are also called on the class value itself.
        // TypeScript cannot give one name both a class and a field, so they are declared static too.
        if (this.currentClassKotlin.isCompanionObject() && !method.isStatic() && !isConstructor(method)
                && !functionOwnStatics.contains(method.getName())) {
            putMethod(methods, generateMethodContent(clazz, typeDefinition, tabs, method, true), tags, sameDescriptorCopy, jvmMethod, own);
        }
    }

    private void putMethod(Map<String, ApiLevels.Tags> methods, String content, ApiLevels.Tags tags, boolean sameDescriptorCopy, String jvmMethod, boolean own) {
        if (sameDescriptorCopy) {
            // The copy's tags describe the base's member, not this class's.
            methods.putIfAbsent(content, tags);
            return;
        }
        if (own) {
            ownMethodContents.add(content);
        }
        Set<String> jvmMethods = declaredMethodContents.get(content);
        if (jvmMethods == null) {
            declaredMethodContents.put(content, new HashSet<>(Set.of(jvmMethod)));
            methods.put(content, tags);
        } else {
            jvmMethods.add(jvmMethod);
            methods.merge(content, tags, ApiLevels.Tags::mergedWith);
        }
    }

    private static final Pattern parameterName = Pattern.compile("([(]|, )[A-Za-z_$][\\w$]*: ");

    private static String withoutParameterNames(String methodContent) {
        return parameterName.matcher(methodContent).replaceAll("$1");
    }

    // Declarations without a LocalVariableTable, abstract and interface methods, get paramN names.
    private static final Pattern placeholderParameterName = Pattern.compile("([(]|, )param\\d+: ");

    // Static members by these names clash with the built-in properties of a class's constructor (TS2699).
    private static final Set<String> functionOwnStatics = Set.of("name", "length", "caller", "arguments", "prototype");

    // Kotlin metadata states nullability outright, so it decides wherever it is available. Java
    // bytecode carries it only where someone annotated the declaration: @Nullable and @NonNull are
    // definitive, and the rest is unknown rather than non-null, which -nullable-unknown-types settles.
    private boolean isNullable(Type type, AnnotationEntry[] annotations, Boolean kotlinNullable) {
        if (!Nullability.isReferenceType(type)) {
            return false;
        }

        if (kotlinNullable != null) {
            return kotlinNullable;
        }

        if (Nullability.isNullable(annotations)) {
            return true;
        }

        if (Nullability.isNonNull(annotations)) {
            return false;
        }

        return this.nullableUnknownTypes;
    }

    private String withNull(String tsType, boolean nullable) {
        // `any` already admits null, so a union there would be noise rather than information.
        return nullable && !"any".equals(tsType) ? tsType + " | null" : tsType;
    }

    private String returnTypeOf(Method method, TypeDefinition typeDefinition) {
        String tsType = getTypeScriptTypeFromJavaType(this.getReturnType(method), typeDefinition);
        Boolean kotlinNullable = this.currentClassKotlin.isReturnNullable(method.getName(), method.getSignature());
        return withNull(tsType, isNullable(method.getReturnType(), method.getAnnotationEntries(), kotlinNullable));
    }

    private boolean isDeprecated(FieldOrMethod member) {
        return Arrays.stream(
                        member
                                .getAttributes())
                .anyMatch(x ->
                        x.getClass()
                                .isAssignableFrom(org.apache.bcel.classfile.Deprecated.class));
    }

    private ApiLevels.Tags memberTags(JavaClass clazz, String memberKey, boolean deprecatedInBytecode) {
        if (this.apiLevels == null) {
            return deprecatedInBytecode ? ApiLevels.Tags.DEPRECATED_IN_BYTECODE : ApiLevels.Tags.NONE;
        }

        return this.apiLevels.tagsForMember(clazz.getClassName(), memberKey, deprecatedInBytecode);
    }

    private String apiLevelComment(String tabs, List<String> tags) {
        if (tags.isEmpty()) {
            return "";
        }

        if (tags.size() == 1) {
            return tabs + "/** " + tags.get(0) + " */";
        }

        StringBuilder comment = new StringBuilder(tabs).append("/** ").append(tags.get(0));
        for (int i = 1; i < tags.size(); i++) {
            comment.append("\n").append(tabs).append(" *  ").append(tags.get(i));
        }
        return comment.append(" */").toString();
    }

    private String generateMethodContent(JavaClass clazz, TypeDefinition typeDefinition, String tabs, Method method, boolean asStatic) {
        StringBuilder2 sbTemp = new StringBuilder2();

        sbTemp.append(tabs + "public ");

        if (asStatic) {
            sbTemp.append("static ");
            // A static member cannot reference the class's type parameters (TS2302).
            typeDefinition = null;
        }

        sbTemp.append(getMethodName(method) + getMethodSignature(clazz, typeDefinition, method) + ";");

        return sbTemp.toString();
    }

    private Signature getSignature(FieldOrMethod fieldOrMethod) {
        for (Attribute attribute : fieldOrMethod.getAttributes()) {
            if (attribute instanceof Signature) {
                return (Signature) attribute;
            }
        }
        return null;
    }

    private Signature getSignature(JavaClass clazz) {
        for (Attribute attribute : clazz.getAttributes()) {
            if (attribute instanceof Signature) {
                return (Signature) attribute;
            }
        }
        return null;
    }

    // The method's generic signature, or null when it is to be written from its descriptor: it has
    // none, it cannot be parsed, or it declares type parameters that are not being written.
    // TypeScript has no type parameters on constructors (TS1092).
    private GenericSignatures.MethodSignature getGenericSignature(Method m) {
        Signature signature = this.getSignature(m);
        if (signature == null) {
            return null;
        }
        GenericSignatures.MethodSignature parsed = GenericSignatures.parseMethod(signature.getSignature());
        if (parsed == null || (!parsed.typeParameters.isEmpty() && (!writeGenerics || isConstructor(m)))) {
            return null;
        }
        return parsed;
    }

    private Type[] getArgumentTypes(Method m) {
        GenericSignatures.MethodSignature signature = getGenericSignature(m);
        return signature == null ? m.getArgumentTypes() : signature.parameters.toArray(new Type[0]);
    }

    // gets the full field type including generic types
    private Type getFieldType(Field f) {
        Signature signature = this.getSignature(f);
        if (signature != null) {
            String typeSignature = signature.getSignature();
            if (typeSignature.equals("")) {
                return f.getType();
            }
            try {
                return GenericSignatures.getType(typeSignature);
            } catch (ClassCastException classCast) {
                return f.getType();
            }
        }
        return f.getType();
    }

    // gets the full method return type including generic types
    private Type getReturnType(Method m) {
        GenericSignatures.MethodSignature signature = getGenericSignature(m);
        return signature == null ? m.getReturnType() : signature.returnType;
    }

    // The method's type parameter list, parameter list and, unless it is a constructor, return type.
    private String getMethodSignature(JavaClass clazz, TypeDefinition typeDefinition, Method m) {
        GenericSignatures.MethodSignature signature = getGenericSignature(m);
        List<GenericSignatures.TypeParameter> typeParameters = signature == null
                ? Collections.emptyList()
                : signature.typeParameters;

        this.methodTypeVariables = typeParameters.stream().map(parameter -> parameter.name).collect(Collectors.toSet());
        this.memberSubstitution = inheritedMemberSubstitution(clazz, m);
        try {
            StringBuilder result = new StringBuilder();
            if (!typeParameters.isEmpty()) {
                List<String> declared = new ArrayList<>();
                for (GenericSignatures.TypeParameter parameter : typeParameters) {
                    String bound = typeParameterBound(parameter, typeDefinition);
                    declared.add(bound == null ? parameter.name : parameter.name + " extends " + bound);
                }
                result.append("<").append(String.join(", ", declared)).append(">");
            }
            result.append(getMethodParamSignature(clazz, typeDefinition, m));
            if (!isConstructor(m)) {
                result.append(": ").append(returnTypeOf(m, typeDefinition));
            }
            return result.toString();
        } finally {
            this.methodTypeVariables = Collections.emptySet();
            this.memberSubstitution = null;
        }
    }

    private String typeParameterBound(GenericSignatures.TypeParameter parameter, TypeDefinition typeDefinition) {
        Type bound = parameter.bound;
        if (bound == null || (!(bound instanceof GenericObjectType) && bound.equals(Type.OBJECT))) {
            return null;
        }
        String tsType = getTypeScriptTypeFromJavaType(bound, typeDefinition);
        return isAnyType(tsType) ? null : tsType;
    }

    private Method[] methodsOf(JavaClass clazz) {
        Method[] methods = clazz.getMethods();
        for (Method method : methods) {
            declaringClasses.putIfAbsent(method, clazz);
        }
        return methods;
    }

    // Constructors are resolved by reflection when called, so the metadata lists none of them.
    private boolean isExposed(Method m) {
        JavaClass declaring = declaringClasses.get(m);
        if (declaring == null) {
            return true;
        }
        if (isConstructor(m)) {
            return !this.exposedApi.rejectsMembersOf(declaring.getClassName());
        }
        return !this.exposedApi.rejectsMethod(declaring.getClassName(), m.getName(), m.getSignature());
    }

    // A method's result and a field's value may be of a class the runtime has no name for; JavaScript
    // then sees the instance as the nearest superclass it does name.
    private String nearestExposedClass(String className) {
        Set<String> visited = new HashSet<>();
        while (this.exposedApi.rejectsClass(className) && visited.add(className)) {
            JavaClass clazz = ClassRepo.findClass(className);
            if (clazz == null || clazz.getSuperclassName().isEmpty()) {
                return DtsApi.JavaLangObject;
            }
            className = clazz.getSuperclassName();
        }
        return className;
    }

    private boolean isHiddenSupertype(ReferenceType type) {
        return type instanceof ObjectType && this.exposedApi.rejectsClass(((ObjectType) type).getClassName());
    }

    private boolean isExposed(Field f, JavaClass declaring) {
        return !this.exposedApi.rejectsField(declaring.getClassName(), f.getName(), f.getSignature());
    }

    private Map<String, Type> inheritedMemberSubstitution(JavaClass clazz, Method m) {
        if (!writeGenerics) {
            return null;
        }
        // A method of unknown origin has its class type variables erased rather than read as the
        // written class's own.
        JavaClass declaring = declaringClasses.get(m);
        if (declaring == null) {
            return Collections.emptyMap();
        }
        if (declaring.getClassName().equals(clazz.getClassName())) {
            return null;
        }
        return supertypeArguments(clazz).getOrDefault(declaring.getClassName(), Collections.emptyMap());
    }

    // For every supertype of clazz, its type variables mapped to the type arguments clazz passes
    // for them through the chain of extends and implements clauses, in terms of clazz's own type
    // variables. A supertype reached through a raw reference maps nothing.
    private Map<String, Map<String, Type>> supertypeArguments(JavaClass clazz) {
        return supertypeArgumentsCache.computeIfAbsent(clazz.getClassName(), name -> {
            Map<String, Map<String, Type>> result = new HashMap<>();
            Deque<Tuple<JavaClass, Map<String, Type>>> pending = new ArrayDeque<>();
            Map<String, Type> identity = new HashMap<>();
            GenericSignatures.ClassSignature own = classSignature(clazz);
            for (String variable : own.typeParameters) {
                identity.put(variable, GenericObjectType.typeVariable(variable));
            }
            pending.add(new Tuple<>(clazz, identity));
            while (!pending.isEmpty()) {
                Tuple<JavaClass, Map<String, Type>> current = pending.poll();
                GenericSignatures.ClassSignature signature = classSignature(current.x);
                List<Type> supertypes = new ArrayList<>(signature.interfaces);
                if (signature.superclass != null) {
                    supertypes.add(0, signature.superclass);
                }
                for (Type supertype : supertypes) {
                    String supertypeName = ((ObjectType) supertype).getClassName();
                    JavaClass supertypeClass = ClassRepo.findClass(supertypeName);
                    if (supertypeClass == null || result.containsKey(supertypeName)) {
                        continue;
                    }
                    List<String> variables = classSignature(supertypeClass).typeParameters;
                    Map<String, Type> arguments = new HashMap<>();
                    if (supertype instanceof GenericObjectType && ((GenericObjectType) supertype).getNumParameters() == variables.size()) {
                        List<ReferenceType> passed = ((GenericObjectType) supertype).getParameters();
                        for (int i = 0; i < variables.size(); i++) {
                            arguments.put(variables.get(i), substitute(passed.get(i), current.y));
                        }
                    }
                    result.put(supertypeName, arguments);
                    pending.add(new Tuple<>(supertypeClass, arguments));
                }
            }
            return result;
        });
    }

    private GenericSignatures.ClassSignature classSignature(JavaClass clazz) {
        Signature signature = getSignature(clazz);
        GenericSignatures.ClassSignature parsed = signature == null ? null : GenericSignatures.parseClass(signature.getSignature());
        if (parsed != null) {
            return parsed;
        }
        List<Type> interfaces = new ArrayList<>();
        for (String name : clazz.getInterfaceNames()) {
            interfaces.add(new ObjectType(name));
        }
        Type superclass = clazz.getClassName().equals(DtsApi.JavaLangObject) ? null : new ObjectType(clazz.getSuperclassName());
        return new GenericSignatures.ClassSignature(Collections.emptyList(), superclass, interfaces);
    }

    // A variable missing from the map, as one reached through a raw supertype is, becomes Object.
    private static Type substitute(Type type, Map<String, Type> arguments) {
        if (type instanceof ArrayType) {
            ArrayType array = (ArrayType) type;
            return new ArrayType(substitute(array.getBasicType(), arguments), array.getDimensions());
        }
        if (!(type instanceof GenericObjectType)) {
            return type;
        }
        GenericObjectType generic = (GenericObjectType) type;
        String variable = generic.getVariable();
        if (variable == null) {
            List<ReferenceType> parameters = new ArrayList<>();
            for (ReferenceType parameter : generic.getParameters()) {
                parameters.add((ReferenceType) substitute(parameter, arguments));
            }
            return GenericObjectType.parameterized(generic.getClassName(), parameters);
        }
        if (generic.getExtension() != null) {
            return GenericObjectType.wildcard(variable.charAt(0), (ReferenceType) substitute(generic.getExtension(), arguments));
        }
        if (variable.equals("*")) {
            return generic;
        }
        return arguments.getOrDefault(variable, Type.OBJECT);
    }

    // Writes the class's methods and, after its last constructor, optionsConstructor when it is not
    // null. A class written without constructors inherits its base's, which declaring one would hide.
    private void writeMethods(Map<String, ApiLevels.Tags> methods, String optionsConstructor) {
        String tabs = getTabs(this.indent + 1);
        // Declared overloads that differ only in parameter names are one signature to TypeScript,
        // so each is written once, from the declaration that best names its parameters.
        Map<String, String> keptByTypes = new HashMap<>();
        for (String content : methods.keySet()) {
            if (declaredMethodContents.containsKey(content)) {
                keptByTypes.merge(withoutParameterNames(content), content,
                        (kept, candidate) -> keptRank(candidate) < keptRank(kept) ? candidate : kept);
            }
        }
        Map<String, ApiLevels.Tags> keptTags = new HashMap<>();
        Map<String, Set<String>> keptJvmMethods = new HashMap<>();
        for (String kept : keptByTypes.values()) {
            keptTags.put(kept, methods.get(kept));
            keptJvmMethods.put(kept, new HashSet<>(declaredMethodContents.get(kept)));
        }
        for (Map.Entry<String, ApiLevels.Tags> method : methods.entrySet()) {
            String content = method.getKey();
            Set<String> dropped = declaredMethodContents.get(content);
            String kept = keptByTypes.get(withoutParameterNames(content));
            if (dropped == null || kept.equals(content)) {
                continue;
            }
            // Another declaration of a method the kept line already stands for is an inherited
            // copy, and the line keeps its own tags. A different method that renders the same is
            // as callable through it, so their tags are merged.
            Set<String> jvmMethods = keptJvmMethods.get(kept);
            if (Collections.disjoint(jvmMethods, dropped)) {
                keptTags.merge(kept, method.getValue(), ApiLevels.Tags::mergedWith);
            }
            jvmMethods.addAll(dropped);
        }

        // A same-descriptor copy whose types match a declared overload adds nothing to assignability.
        Set<String> declaredTypes = new HashSet<>(keptByTypes.keySet());
        List<String> written = new ArrayList<>();
        for (Map.Entry<String, ApiLevels.Tags> method : methods.entrySet()) {
            String content = method.getKey();
            ApiLevels.Tags tags = method.getValue();
            if (declaredMethodContents.containsKey(content)) {
                if (!keptTags.containsKey(content)) {
                    continue;
                }
                tags = keptTags.get(content);
            } else if (!declaredTypes.add(withoutParameterNames(content))) {
                continue;
            }
            List<String> commentLines = new ArrayList<>();
            AnyProperty property = anyProperties.get(content);
            if (property != null) {
                commentLines.add(anyPropertyComment(property));
            }
            commentLines.addAll(tags.render());
            String comment = apiLevelComment(tabs, commentLines);
            if (!comment.isEmpty()) {
                written.add(comment);
            }
            written.add(content);
        }

        if (optionsConstructor != null) {
            String constructorPrefix = tabs + "public constructor(";
            int afterLastConstructor = -1;
            for (int i = 0; i < written.size(); i++) {
                if (written.get(i).startsWith(constructorPrefix)) {
                    afterLastConstructor = i + 1;
                }
            }
            if (afterLastConstructor >= 0) {
                written.add(afterLastConstructor, optionsConstructor);
            }
        }
        for (String line : written) {
            sbContent.appendln(line);
        }
    }

    // Lower is kept: the class's own declaration with names, any declaration with names, the
    // class's own, and otherwise the first.
    private int keptRank(String content) {
        return keptRank(content, ownMethodContents.contains(content));
    }

    private static int keptRank(String content, boolean own) {
        boolean named = !placeholderParameterName.matcher(content).find();
        return (named ? 0 : 2) + (own ? 0 : 1);
    }

    private static final class Overload {
        final String content;
        final boolean sameDescriptorCopy;
        final boolean own;

        Overload(String content, boolean sameDescriptorCopy, boolean own) {
            this.content = content;
            this.sameDescriptorCopy = sameDescriptorCopy;
            this.own = own;
        }
    }

    private static final class AnyProperty {
        final String name;
        String fieldType;
        final List<Overload> overloads = new ArrayList<>();

        AnyProperty(String name) {
            this.name = name;
        }
    }

    // The declarations the property stands for, overloads listed the way writeMethods would have
    // written them, and the supertype member they clash with.
    private String anyPropertyComment(AnyProperty property) {
        Set<String> shown = new LinkedHashSet<>();
        if (property.fieldType != null) {
            shown.add(property.name + ": " + property.fieldType);
        }
        Map<String, Overload> byTypes = new LinkedHashMap<>();
        for (Overload overload : property.overloads) {
            if (!overload.sameDescriptorCopy) {
                byTypes.merge(withoutParameterNames(overload.content), overload,
                        (kept, candidate) -> keptRank(candidate.content, candidate.own) < keptRank(kept.content, kept.own) ? candidate : kept);
            }
        }
        for (Overload overload : property.overloads) {
            if (overload.sameDescriptorCopy) {
                byTypes.putIfAbsent(withoutParameterNames(overload.content), overload);
            }
        }
        for (Overload overload : byTypes.values()) {
            String declaration = overload.content.trim().replaceFirst("^public ", "");
            shown.add(declaration.substring(0, declaration.length() - 1));
        }
        boolean againstField = !property.overloads.isEmpty() && supertypeFieldNames.contains(property.name);
        boolean againstMethod = property.fieldType != null && supertypeMethodNames.contains(property.name);
        String reason = againstField && againstMethod
                ? "supertypes declare " + property.name + " as a field and " + property.name + "() as a method"
                : againstField
                ? "a supertype declares " + property.name + " as a field"
                : "a supertype declares " + property.name + "() as a method";
        return commentText(String.join("; ", shown) + " - rendered as any: " + reason + ".");
    }

    private static String commentText(String text) {
        return text.replace("*/", "*\\/");
    }

    private void cacheMethodBySignature(Method m) {
        String methodName = getMethodFullSignature(m);
        if (!mapNameMethod.containsKey(methodName)) {
            mapNameMethod.put(methodName, m);
        }
    }

    private void loadBaseMethods(JavaClass clazz) {
        baseMethodNames = new HashSet<String>();
        baseMethods = new ArrayList<Method>();
        supertypeFieldNames = new HashSet<>();
        supertypeMethodNames = new HashSet<>();
        Set<String> visitedInterfaces = new HashSet<>();
        // A superclass is written with the methods of all its interfaces, but the class itself
        // declares those of its own interfaces and of each superclass's direct ones
        // (generateDtsContent), so only the rest are copied. They go after every superclass's own
        // methods, so that a copy takes its parameter names from a class rather than an interface.
        Set<String> memberInterfaces = new HashSet<>();
        if (!clazz.isInterface()) {
            for (JavaClass intf : getAllInterfaces(clazz)) {
                memberInterfaces.add(intf.getClassName());
            }
            for (JavaClass superClass : getAllSuperClasses(clazz)) {
                for (JavaClass intf : getInterfaces(superClass)) {
                    memberInterfaces.add(intf.getClassName());
                }
            }
        }
        List<Method> interfaceMethods = new ArrayList<>();

        JavaClass currClass = getSuperClass(clazz);

        if (currClass != null) {

            //get all base methods and method names
            while (true && currClass != null) {
                boolean isJavaLangObject = currClass.getClassName().equals(DtsApi.JavaLangObject);

                for (Method m : methodsOf(currClass)) {
                    if (!m.isSynthetic() && (m.isPublic() || m.isProtected()) && isExposed(m)) {
                        // don't write empty constructor typings for java objects
                        if (isJavaLangObject && isConstructor(m)) {
                            continue;
                        }

                        baseMethods.add(m);
                        baseMethodNames.add(m.getName());
                    }
                }

                for (JavaClass intf : getAllInterfaces(currClass)) {
                    if (intf == currClass || !visitedInterfaces.add(intf.getClassName())) {
                        continue;
                    }
                    if (!memberInterfaces.contains(intf.getClassName())) {
                        for (Method m : methodsOf(intf)) {
                            if (!m.isSynthetic() && !m.isStatic() && m.isPublic() && !m.getName().equals("<clinit>") && isExposed(m)) {
                                interfaceMethods.add(m);
                                baseMethodNames.add(m.getName());
                            }
                        }
                    }
                    addSupertypeInstanceMembers(intf);
                }
                addSupertypeInstanceMembers(currClass);

                if (isJavaLangObject) {
                    break;
                }

                String scn = currClass.getSuperclassName();
                JavaClass baseClass = ClassRepo.findClass(scn);
                assert baseClass != null : "baseClass=" + currClass.getClassName() + " scn=" + scn;
                currClass = baseClass;
            }
        }
        baseMethods.addAll(interfaceMethods);
    }

    // Counts only the members the supertype's own declaration is written with.
    private void addSupertypeInstanceMembers(JavaClass supertype) {
        KotlinTypeInfo kotlin = kotlinInfoOf(supertype.getClassName());
        Set<String> methodNames = new HashSet<>();
        for (Method m : methodsOf(supertype)) {
            if (m.isSynthetic() || (!m.isPublic() && !m.isProtected()) || !isExposed(m)) {
                continue;
            }
            methodNames.add(m.getName());
            if (!m.isStatic() && !isConstructor(m) && !shouldIgnoreMember(m.getName())
                    && !kotlin.isInternalMember(m.getName(), m.getSignature())) {
                supertypeMethodNames.add(m.getName());
            }
        }

        List<Field> fields = new ArrayList<>();
        for (Field f : supertype.getFields()) {
            if (!f.isStatic() && !f.isSynthetic() && (f.isPublic() || f.isProtected()) && isWrittenField(f, supertype)
                    && isExposed(f, supertype)
                    && !kotlin.isInternalField(f.getName(), f.getSignature(), this::kotlinInfoOf)) {
                fields.add(f);
            }
        }
        if (fields.isEmpty()) {
            return;
        }
        // getMembers drops a field that shares its name with a method of the class or its interfaces.
        for (Method m : getAllInterfacesMethods(getAllInterfaces(supertype))) {
            if (!m.isSynthetic() && (m.isPublic() || m.isProtected()) && isExposed(m)) {
                methodNames.add(m.getName());
            }
        }
        for (Field f : fields) {
            if (!methodNames.contains(f.getName())) {
                supertypeFieldNames.add(f.getName());
            }
        }
    }

    private KotlinTypeInfo kotlinInfoOf(String className) {
        return kotlinInfoCache.computeIfAbsent(className, name -> {
            JavaClass clazz = ClassRepo.findClass(name);
            return clazz == null ? KotlinTypeInfo.NOT_KOTLIN : KotlinTypeInfo.of(clazz);
        });
    }

    private JavaClass getSuperClass(JavaClass clazz) {
        if (clazz.getClassName().equals(DtsApi.JavaLangObject)) {
            return null;
        }

        String scn = clazz.getSuperclassName();
        String override = this.superOverrides.get(clazz.getClassName());
        if (override != null) {
            scn = override;
        }

        if (scn.equals("") || scn == null) {
            return null;
        }
        JavaClass currClass = ClassRepo.findClass(scn);
        return currClass;
    }

    private String getMethodFullSignature(Method m) {
        String sig = m.getName() + m.getSignature();
        return sig;
    }

    private boolean isConstructor(Method m) {
        return m.getName().equals("<init>");
    }

    private String getMethodName(Method m) {
        String name = m.getName();

        if (isConstructor(m)) {
            name = "constructor";
        }

        if (!jsFieldPattern.matcher(name).matches()) {
            name = "\"" + name + "\"";
        }

        return name;
    }

    private String getMethodParamSignature(JavaClass clazz, TypeDefinition typeDefinition, Method m) {
        Type[] signatureTypes = this.getArgumentTypes(m);
        Type[] descriptorTypes = m.getArgumentTypes();
        // The generic signature leaves out the synthetic leading parameters javac and kotlinc add,
        // the outer instance of an inner class's constructor. The runtime matches a call against
        // the descriptor, so those are declared from it, ahead of the signature's parameters.
        int leading = Math.max(0, descriptorTypes.length - signatureTypes.length);
        Type[] types = new Type[leading + signatureTypes.length];
        System.arraycopy(descriptorTypes, 0, types, 0, leading);
        System.arraycopy(signatureTypes, 0, types, leading, signatureTypes.length);
        String[] names = getParameterNames(m, types.length);

        StringBuilder sb = new StringBuilder();
        sb.append("(");
        int idx = 0;
        for (Type type : types) {
            if (idx > 0) {
                sb.append(", ");
            }

            sb.append(names[idx]);
            int paramIndex = idx;
            idx++;
            sb.append(": ");

            String paramTypeName = getTypeScriptTypeFromJavaType(type, typeDefinition);

            addReference(type);
            Boolean kotlinNullable = this.currentClassKotlin.isParameterNullable(m.getName(), m.getSignature(), paramIndex);
            sb.append(withNull(paramTypeName, isNullable(type, Nullability.parameterAnnotations(m, paramIndex), kotlinNullable)));
        }
        sb.append(")");
        String sig = sb.toString();
        return sig;
    }


    // Parameter names come from the LocalVariableTable entry that occupies the parameter's slot at
    // pc 0. The table's array order is not parameter order: Kotlin inlining puts locals such as
    // $i$a$-apply-... ahead of the parameters.
    private String[] getParameterNames(Method m, int count) {
        LocalVariableTable table = m.getLocalVariableTable();
        Type[] descriptorTypes = m.getArgumentTypes();
        int slot = m.isStatic() ? 0 : 1;

        String[] names = new String[count];
        Set<String> used = new HashSet<>();
        for (int idx = 0; idx < count; idx++) {
            LocalVariable variable = table != null ? table.getLocalVariable(slot, 0) : null;
            String name = parameterName(m, variable != null ? variable.getName() : null, idx);
            String unique = name;
            for (int n = 1; !used.add(unique); n++) {
                unique = name + n;
            }
            names[idx] = unique;

            slot += idx < descriptorTypes.length ? descriptorTypes[idx].getSize() : 1;
        }
        return names;
    }

    private static final Pattern outerInstanceName = Pattern.compile("^this\\$\\d+$");

    private String parameterName(Method m, String name, int idx) {
        if (name == null) {
            // interface declarations will fallback to paramN since they don't have names in the bytecode
            return "param" + idx;
        }
        if (name.equals("<set-?>")) {
            // Kotlin's name for a property setter's value parameter.
            String method = m.getName();
            return method.startsWith("set") && method.length() > 3
                    ? Character.toLowerCase(method.charAt(3)) + method.substring(4)
                    : "value";
        }
        if (name.startsWith("$this$")) {
            // Kotlin's name for an extension function's receiver.
            return "receiver";
        }
        if (outerInstanceName.matcher(name).matches()) {
            // javac and kotlinc's name for the outer instance an inner class's constructor takes.
            return "outer";
        }
        if (!jsFieldPattern.matcher(name).matches()) {
            return "param" + idx;
        }
        if (reservedJsKeywords.contains(name)) {
            return name + "_";
        }
        return name;
    }

    //field related
    private boolean isWrittenField(Field f, JavaClass clazz) {
        return !shouldIgnoreMember(f.getName()) && !this.getFieldType(f).toString().equals(clazz.getClassName() + "$" + f.getName());
    }

    private void processField(Field f, JavaClass clazz, TypeDefinition typeDefinition, Map<String, ApiLevels.Tags> methods) {
        String fieldName = f.getName();

        if (shouldIgnoreMember(fieldName)) return;

        if (this.currentClassKotlin.isInternalField(fieldName, f.getSignature(), this::kotlinInfoOf)) {
            return;
        }

        //
        // handle member names that conflict with an inner class. For example:
        // 
        // class OuterClass {
        //   public static InnerClass: OuterClass.InnerClass;
        // 
        //   class InnerClass {}   
        // }
        //
        // the static field on the OuterClass will have a field type of OuterClass$InnerClass
        // which we can check for and skip writing the static field to the definitions
        // since typescript cannot handle this scenario well.
        //

        // the name of the field eg. InnerClass
        String name = f.getName();

        // the type of the field eg. OuterClass$InnerClass
        String fieldTypeString = this.getFieldType(f).toString();

        // we check if the name matches OuterClass (which we are currently in) + "$" + InnerClass
        if (fieldTypeString.equals(clazz.getClassName() + "$" + name)) {
            return;
        }

        String tabs = getTabs(this.indent + 1);
        Object constant = constantValue(f);
        String literal = constant != null && f.isStatic() && f.isFinal() ? typeScriptLiteral(f.getType(), constant) : null;
        List<String> commentLines = new ArrayList<>();
        if (!f.isStatic() && clashingFieldNames.contains(fieldName)) {
            String property = tabs + "public " + (jsFieldPattern.matcher(name).matches() ? name : "\"" + name + "\"") + ": any;";
            anyProperties.computeIfAbsent(property, k -> new AnyProperty(fieldName)).fieldType = getTypeScriptTypeFromJavaType(this.getFieldType(f), typeDefinition);
            putMethod(methods, property, this.apiLevels != null ? memberTags(clazz, fieldName, isDeprecated(f)) : ApiLevels.Tags.NONE, false, fieldName, true);
            return;
        }
        if (constant != null && literal == null) {
            commentLines.add("Constant value: " + String.valueOf(constant).replace("*/", "*\\/"));
        }
        // Only annotated with a versions file in hand: a field has never carried a bare
        // @deprecated, so deriving one from the bytecode alone would rewrite existing definitions.
        if (this.apiLevels != null) {
            commentLines.addAll(memberTags(clazz, f.getName(), isDeprecated(f)).render());
        }
        String fieldComment = apiLevelComment(tabs, commentLines);
        if (!fieldComment.isEmpty()) {
            sbContent.appendln(fieldComment);
        }
        sbContent.append(tabs + "public ");
        if (f.isStatic()) {
            sbContent.append("static ");
        }

        if (!jsFieldPattern.matcher(name).matches()) {
            name = "\"" + name + "\"";
        }

        // `readonly NAME = 1` rather than `NAME: 1`: the initializer gives a widening literal type,
        // so `let v = View.VISIBLE` is still a number that View.GONE can be assigned to.
        if (literal != null) {
            sbContent.appendln("readonly " + name + " = " + literal + ";");
        } else {
            sbContent.appendln(name + ": " + getTypeScriptTypeFromJavaType(this.getFieldType(f), typeDefinition) + ";");
        }
    }

    private static Object constantValue(Field f) {
        ConstantValue attribute = f.getConstantValue();
        if (attribute == null) {
            return null;
        }
        Constant constant = f.getConstantPool().getConstant(attribute.getConstantValueIndex());
        if (constant instanceof ConstantInteger) {
            return ((ConstantInteger) constant).getBytes();
        } else if (constant instanceof ConstantLong) {
            return ((ConstantLong) constant).getBytes();
        } else if (constant instanceof ConstantFloat) {
            return ((ConstantFloat) constant).getBytes();
        } else if (constant instanceof ConstantDouble) {
            return ((ConstantDouble) constant).getBytes();
        } else if (constant instanceof ConstantString) {
            return ((ConstantString) constant).getBytes(f.getConstantPool());
        }
        return null;
    }

    private static final long MAX_SAFE_INTEGER = (1L << 53) - 1;

    // The literal JavaScript sees when it reads the field, or null when it has none: NaN and the
    // infinities have no literal type, and the runtime does not hand out longs beyond 2^53 as numbers.
    private static String typeScriptLiteral(Type type, Object value) {
        if (type.equals(Type.BOOLEAN)) {
            return ((Integer) value) != 0 ? "true" : "false";
        }
        if (type.equals(Type.CHAR)) {
            return javaScriptString(String.valueOf((char) ((Integer) value).intValue()));
        }
        if (value instanceof String) {
            return javaScriptString((String) value);
        }
        if (value instanceof Long) {
            long l = (Long) value;
            return l >= -MAX_SAFE_INTEGER && l <= MAX_SAFE_INTEGER ? Long.toString(l) : null;
        }
        if (value instanceof Float || value instanceof Double) {
            // A float reaches JavaScript widened to a double, so 0.1f reads as 0.10000000149011612.
            double d = ((Number) value).doubleValue();
            return Double.isFinite(d) ? Double.toString(d) : null;
        }
        return value.toString();
    }

    private static String javaScriptString(String value) {
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20 || c == 0x7f || c == '\u2028' || c == '\u2029' || Character.isSurrogate(c)) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
            }
        }
        return sb.append('"').toString();
    }

    private void addClassField(JavaClass clazz) {
        String tabs = getTabs(this.indent + 1);
        sbContent.append(String.format("%spublic static class: %s<%s>;\n", tabs, referenceTo("java.lang.Class"), referenceTo(clazz.getClassName().replace("$", "."))));
    }

    private boolean isPrimitiveTSType(String tsType) {
        switch (tsType) {
            case "void":
            case "string":
            case "boolean":
            case "number":
                return true;
            default:
                return false;
        }
    }

    private String getTypeScriptTypeFromJavaType(Type type, TypeDefinition typeDefinition) {
        String tsType;
        String typeSig = type.getSignature();

        switch (typeSig) {
            case "V":
                tsType = "void";
                break;
            case "C":
                tsType = "string";
                break;
            case "Z":
                tsType = "boolean";
                break;
            case "B":
            case "S":
            case "I":
            case "J":
            case "F":
            case "D":
                tsType = "number";
                break;
            case "Ljava/lang/CharSequence;":
            case "Ljava/lang/String;":
                tsType = "string";
                break;
            default:
                StringBuilder sb = new StringBuilder();
                convertToTypeScriptType(type, typeDefinition, sb);
                tsType = sb.toString();

                if (isPrivateGoogleApiClass(tsType)) {
                    tsType = "any /* " + tsType + "*/";
                }
        }

        return tsType;
    }

    private void convertToTypeScriptType(Type type, TypeDefinition typeDefinition, StringBuilder tsType) {
        boolean isPrimitive = type instanceof BasicType;
        boolean isArray = type instanceof ArrayType;
        boolean isObjectType = type instanceof ObjectType;
        boolean isGenericObjectType = type instanceof GenericObjectType;

        if (isPrimitive) {
            if (type.equals(Type.BOOLEAN)) {
                tsType.append("boolean");
            } else if (type.equals(Type.BYTE) || type.equals(Type.SHORT)
                    || type.equals(Type.INT) || type.equals(Type.LONG)
                    || type.equals(Type.FLOAT) || type.equals(Type.DOUBLE)) {
                tsType.append("number");
            } else if (type.equals(Type.CHAR)) {
                tsType.append("string");
            } else {
                throw new RuntimeException("Unexpected type=" + type.getSignature());
            }
        } else if (isArray) {
            if (nsNativeModules) {
                tsType.append("import(\"ns:interop/android\").JavaArray<");
            } else {
                tsType.append(referenceTo("androidNative.Array")).append("<");
            }
            Type elementType = ((ArrayType) type).getElementType();
            useAnyInsteadOfJavaLangObject(elementType, typeDefinition, tsType);
            tsType.append(">");
        } else if (type.equals(Type.STRING)) {
            tsType.append("string");
        } else if (isObjectType) {
            if (isGenericObjectType) {
                GenericObjectType genericObjectType = (GenericObjectType) type;
                String genericVariable = genericObjectType.getVariable();
                if (genericVariable != null && methodTypeVariables.contains(genericVariable)) {
                    tsType.append(genericVariable);
                    return;
                }
                // TypeScript has no wildcards: ? extends X and ? super X are both written as X.
                if (writeGenerics && genericObjectType.getExtension() != null) {
                    convertToTypeScriptType(genericObjectType.getExtension(), typeDefinition, tsType);
                    return;
                }
                if (memberSubstitution != null && genericVariable != null && !genericVariable.equals("*")) {
                    Map<String, Type> substitution = memberSubstitution;
                    memberSubstitution = null;
                    try {
                        convertToTypeScriptType(substitution.getOrDefault(genericVariable, Type.OBJECT), typeDefinition, tsType);
                    } finally {
                        memberSubstitution = substitution;
                    }
                    return;
                }
                if (genericVariable != null && isWordPattern.matcher(genericVariable).matches()) {
                    if (typeDefinition != null && typeDefinition.getGenericDefinitions() != null
                            && typeDefinition.getGenericDefinitions().stream()
                            .filter(definition -> definition.getLabel().equals(genericVariable)).count() > 0
                            && (writeGenerics || ((ObjectType) typeDefinition.getParent()).getClassName().equals(DtsApi.JavaLangObject))) {
                        tsType.append(genericObjectType.getVariable());
                        addReference(type);
                        return;
                    }
                }
            }
            ObjectType objType = (ObjectType) type;
            String typeName = objType.getClassName();
            String exposedType = nearestExposedClass(typeName);
            if (!exposedType.equals(typeName)) {
                convertToTypeScriptType(new ObjectType(exposedType), typeDefinition, tsType);
                return;
            }
            if (hasUnspellableNameSegment(typeName)) {
                tsType.append("any");
                return;
            }
            if (typeName.contains("$")) {
                typeName = typeName.replaceAll("\\$", "\\.");
            }

            // Replaced as a whole, generic arguments included.
            if (isIgnoredType(typeName)) {
                tsType.append("any");
                return;
            }

            if (this.typeOverrides.containsKey(typeName)) {
                typeName = this.typeOverrides.get(typeName);
            }

            if (typeName.startsWith("java.util.function.") || isPrivateGoogleApiClass(typeName)) {
                tsType.append(typeName);
            } else {
                tsType.append(referenceTo(typeName));
            }

            if (type instanceof GenericObjectType) {
                GenericObjectType genericType = (GenericObjectType) type;
                if (genericType.getNumParameters() > 0) {
                    tsType.append("<");
                    for (ReferenceType refType : genericType.getParameters()) {
                        useAnyInsteadOfJavaLangObject(refType, typeDefinition, tsType);
                        tsType.append(',');
                    }
                    tsType.deleteCharAt(tsType.lastIndexOf(","));
                    tsType.append(">");
                }
            }

            addReference(type);
        } else {
            throw new RuntimeException("Unhandled type=" + type.getSignature());
        }
    }

    private void useAnyInsteadOfJavaLangObject(Type refType, TypeDefinition typeDefinition, StringBuilder tsType) {
//        if (refType instanceof ObjectType) {
//            ObjectType currentType = (ObjectType)refType;
//            if (currentType.getClassName().equals(DtsApi.JavaLangObject)) {
//                tsType.append("any");
//                return;
//            }
//        }
        this.convertToTypeScriptType(refType, typeDefinition, tsType);
    }

    private void addReference(Type type) {
        boolean isObjectType = type instanceof ObjectType;
        if (isObjectType) {
            ObjectType objType = (ObjectType) type;
            String typeName = objType.getClassName();
            if (!typeName.equals(currentFileClassname)) {
                boolean isNested = typeName.contains("$");
                if (!isNested) {
                    references.add(typeName);
                }
            }
        }
    }

    private List<FieldOrMethod> getMembers(JavaClass javaClass, List<JavaClass> interfaces) {
        Set<String> methodNames = new HashSet<>();
        ArrayList<FieldOrMethod> members = new ArrayList<>();

        List<Method> allInterfacesMethods = getAllInterfacesMethods(interfaces);
        List<Method> methods = new ArrayList<>();
        methods.addAll(Arrays.asList(methodsOf(javaClass)));
        methods.addAll(allInterfacesMethods);

        List<Field> fields = new ArrayList<>(Arrays.asList(javaClass.getFields()));

        if (this.mergeClassVersions) {
            addMembersFromOtherVersions(javaClass, methods, fields);
        }

        for (Method m : methods) {
            if ((m.isPublic() || m.isProtected()) && !m.isSynthetic() && isExposed(m)) {
                members.add(m);
                methodNames.add(m.getName());
            }
        }
        for (Field f : fields) {
            if ((f.isPublic() || f.isProtected()) && !f.isSynthetic() && !methodNames.contains(f.getName()) && isExposed(f, javaClass)) {
                members.add(f);
            }
        }

        return members;
    }

    // A class is generated from whichever input jar defined it first. When those jars are Android
    // platform jars, members the newer platforms dropped exist only in the older ones, and are
    // otherwise absent from the typings even though code guarded on an older SDK still calls them.
    private void addMembersFromOtherVersions(JavaClass javaClass, List<Method> methods, List<Field> fields) {
        List<JavaClass> versions = ClassRepo.findAllVersions(javaClass.getClassName());
        if (versions.size() < 2) {
            return;
        }

        Set<String> seenMethods = new HashSet<>();
        for (Method m : methods) {
            seenMethods.add(m.getName() + m.getSignature());
        }

        Set<String> seenFields = new HashSet<>();
        for (Field f : fields) {
            seenFields.add(f.getName() + f.getSignature());
        }

        // No version is skipped: BCEL compares JavaClass by name, so every version of a class
        // equals every other. The seen sets already drop anything the first definition provided.
        for (JavaClass version : versions) {
            for (Method m : methodsOf(version)) {
                if (seenMethods.add(m.getName() + m.getSignature())) {
                    methods.add(m);
                }
            }

            for (Field f : version.getFields()) {
                if (seenFields.add(f.getName() + f.getSignature())) {
                    fields.add(f);
                }
            }
        }
    }

    // HELPER METHODS
    // Names a namespace path cannot spell: Foo$$serializer (kotlinx.serialization) has an empty
    // segment, and Kotlin names some file facades -Base64 precisely to hide them from Java.
    private static boolean hasUnspellableNameSegment(String binaryName) {
        for (String part : binaryName.split("[.$]", -1)) {
            if (part.isEmpty() || !Character.isJavaIdentifierStart(part.codePointAt(0))
                    || !part.codePoints().allMatch(Character::isJavaIdentifierPart)) {
                return true;
            }
        }
        return false;
    }

    private String getSimpleClassname(JavaClass javaClass) {
        String[] parts = javaClass.getClassName().replace('$', '.')
                .split("\\.");
        return parts[parts.length - 1];
    }

    private String getFullClassNameConcatenated(JavaClass javaClass) {
        String fullName = javaClass.getClassName().replaceAll("[$.]", "");
        return fullName;
    }

    // gets the suffix like <T extends javalangComparable<T>>
    private String getTypeSuffix(String fullClassName, TypeDefinition typeDefinition, String extendsLine) {
        if (typeDefinition == null) {
            return "";
        }
        List<TypeDefinition.GenericDefinition> genericDefinitions = typeDefinition.getGenericDefinitions();
        if (genericDefinitions != null) {
            List<String> parts = new ArrayList<>();
            String genericClassName = fullClassName.replace("$", ".");

            // remove the current class name if it already exists
            generics = generics.stream().filter(generic -> generic.x != genericClassName).collect(Collectors.toList());

            generics.add(new Tuple<>(fullClassName.replace("$", "."), genericDefinitions.size()));
            for (TypeDefinition.GenericDefinition definition : genericDefinitions) {
                parts.add(definition.getLabel());
            }
            return "<" + String.join(", ", parts) + "> ";
        } else {
            return "";
        }
    }

    private String getTabs(int count) {
        String tabs = new String(new char[count]).replace("\0", "\t");
        return tabs;
    }

    private boolean isPrivateGoogleApiMember(String memberName) {
        return memberName.startsWith("zz");
    }

    private boolean isObfuscated(String memberName) {
        if (this.ignoreObfuscatedNameLength > 0) {

            // basic test to remove obfuscated classes
            return memberName.length() <= this.ignoreObfuscatedNameLength && !memberName.equals("R");
        }
        return false;
    }

    private boolean isCompilerGeneratedMember(String memberName) {
        // '$' in a member name marks it as compiler-owned: Kotlin mangles internal members as
        // name$module, and the module segment differs between build variants, so such a name is
        // never a stable call target. Java uses the same convention for access$000, foo$default
        // and $VALUES. Nested class names also contain '$' but are not member names.
        return memberName.indexOf('$') > -1;
    }

    private boolean shouldIgnoreMember(String memberName) {
        return isPrivateGoogleApiMember(memberName) || isObfuscated(memberName) || isCompilerGeneratedMember(memberName);
    }

    private boolean isPrivateGoogleApiClass(String name) {
        String[] classNameParts = name.replace('$', '.').split("\\.");
        return classNameParts.length > 0 && classNameParts[classNameParts.length - 1].startsWith("zz");
    }

    private void overrideFieldComparator() {
        BCELComparator<Field> cmp = Field.getComparator();

        Field.setComparator(new BCELComparator<>() {
            @Override
            public boolean equals(Field o, Field o1) {
                return o.getName().equals(o1.getName());
            }

            @Override
            public int hashCode(Field o) {
                return cmp.hashCode(o);
            }
        });
    }

    private void setOverrides() {
        this.setTypeOverrides();
        this.setExtendsOverrides();
        this.setSuperOverrides();
    }

    private void setExtendsOverrides() {
        // here we put extends overrides to avoid manual work to fix the generated .d.ts file
        this.extendsOverrides.put("android.renderscript.ProgramFragmentFixedFunction$Builder",
                "android.renderscript.Program.BaseProgramBuilder"); // android-17
        this.extendsOverrides.put("android.renderscript.ProgramVertexFixedFunction$Builder",
                "android.renderscript.ProgramVertex.Builder"); // android-17
        this.extendsOverrides.put("android.support.v4.app.JobIntentService$JobServiceEngineImpl",
                "android.support.v4.app.JobIntentService.CompatJobEngine"); // android-support
        this.extendsOverrides.put("com.telerik.widget.autocomplete.RadAutoCompleteTextView$SavedState",
                "com.telerik.widget.primitives.panels.RadScrollView.SavedState"); // nativescript-ui-autocomplete

        this.extendsOverrides.put("androidx.core.app.JobIntentService$JobServiceEngineImpl",
                "androidx.core.app.JobIntentService.CompatJobEngine"); // androidx

        this.extendsOverrides.put("androidx.core.text.PrecomputedTextCompat", "android.text.Spannable"); // androidx
        this.extendsOverrides.put("androidx.collection.ArrayMap", "java.util.Map"); // androidx
    }

    private void setSuperOverrides() {
        // here we put super overrides
        this.superOverrides.put("android.support.v4.view.GestureDetectorCompat", "android.view.GestureDetector"); // android-support
    }

    private void setTypeOverrides() {
        // here we put type overrides if we want to change return types of java.lang.Object for instance to any
        this.typeOverrides.put(DtsApi.JavaLangObject, "any");
        this.typeOverrides.put("java.lang.CharSequence", "string");
        this.typeOverrides.put("android.view.View.AccessibilityDelegate", "any");
        this.typeOverrides.put("android.view.PointerIcon", "any");
        this.typeOverrides.put("android.app.Person", "any");
        this.typeOverrides.put("android.app.RemoteAction", "any");
        this.typeOverrides.put("android.os.PersistableBundle", "any");
        this.typeOverrides.put("android.os.LocaleList", "any");
        this.typeOverrides.put("android.text.TextDirectionHeuristic", "any");
        this.typeOverrides.put("android.util.SizeF", "any");
        this.typeOverrides.put("android.util.Size", "any");
    }

    private void setGlobalAliases() {
        // A nested package named android (com.google.android) shadows the root one, so references
        // to it go through globalThis, which every output can use without declaring an alias.
        globalAliases.put("android", "globalThis.android");
    }

    private List<String> getIgnoredNamespaces() {
        // for some reason these namespaces are references but not existing, so we are replacing all types from these namespaces with "any"
        List<String> result = new ArrayList<>();

        result.add("kotlin");
        result.add("org.jetbrains");
        result.add("org.intellij");

        result.add("android.app.job");
        result.add("android.app.SharedElementCallback");
        result.add("android.arch");
        result.add("android.content.pm.ShortcutInfo");
        result.add("android.graphics.drawable.Icon");
        result.add("android.graphics.Outline");
        result.add("android.view.SearchEvent");
        result.add("android.view.KeyboardShortcutGroup");
        result.add("android.view.ViewStructure");
        result.add("android.view.textclassifier");
        result.add("android.telephony.mbms");
        result.add("android.text.PrecomputedText");
        result.add("android.media.browse");
        result.add("android.media.session");
        result.add("android.media.AudioAttributes");
        result.add("android.media.MediaMetadata");
        result.add("android.media.Rating");
        result.add("android.service.media");
        result.add("android.print");
        result.add("java.util.function");

        result.add("com.tom_roush.pdfbox.pdmodel.common.function"); // com.tom_roush:pdfbox-android:1.8.10.0

        return result;
    }

    private boolean isIgnoredType(String dottedClassName) {
        for (String ignored : getIgnoredNamespaces()) {
            if (dottedClassName.equals(ignored) || dottedClassName.startsWith(ignored + ".")) {
                return true;
            }
        }
        return false;
    }

    private boolean isIgnoredNamespace() {
        String[] namespaceOnlyParts = Arrays.copyOf(namespaceParts, namespaceParts.length - 1);
        String namespace = String.join(".", namespaceOnlyParts);
        for (String ignoredNamespace : getIgnoredNamespaces()) {
            if (ignoredNamespace.equals(namespace) || namespace.startsWith(ignoredNamespace + ".")) {
                return true;
            }
        }
        return false;
    }
}

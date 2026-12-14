package com.telerik.dts;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.BiFunction;

/**
 * Writes the ns:native module form of the definitions: one ambient
 * {@code declare module "ns:native/android/<package>"} per Java package, and global aliases that
 * keep the {@code <package>.<Class>} global spelling compiling against it. Each package gets its
 * own module and alias file, or under --per-library each library does.
 */
public final class NsNativeModules {
    public static final String PREFIX = "ns:native/android/";

    private NsNativeModules() {
    }

    /** A class a package declares, or a type alias next to one, for the global alias file. */
    public static final class Declaration {
        /** The enclosing classes, outermost first; empty for a top-level class. */
        final List<String> path;
        final String name;
        /** The type parameter list as the class declares it, such as "<T extends java.lang.Object>", or "". */
        final String typeParameters;
        final boolean isClass;

        public Declaration(List<String> path, String name, String typeParameters, boolean isClass) {
            this.path = path;
            this.name = name;
            this.typeParameters = typeParameters;
            this.isClass = isClass;
        }
    }

    /** The module file of a package, or under --per-library of a library, named by {@code name}. */
    public static String moduleFileName(String name) {
        return "ns!" + name + ".d.ts";
    }

    public static String globalFileName(String name) {
        return "global!" + name + ".d.ts";
    }

    /**
     * The local name a module binds another package's module to. Distinct packages get distinct
     * names: {@code $} and {@code _} are escaped with {@code $}, so {@code _} alone stands for a dot.
     */
    static String alias(String pkg) {
        return "ns_" + pkg.replace("$", "$$").replace("_", "$_").replace('.', '_');
    }

    /**
     * Rewrites every package-qualified reference in generated declarations through
     * {@code replace(package, rest)}, leaving comments and string literals alone. The generator
     * spells every reference to a class out in full, so a dotted name that starts at a package
     * is always one. A prefix is a package when one of the loaded classes lives in it, and
     * otherwise up to the first segment that starts with a capital, as Java names its packages.
     */
    static String rewrite(String text, Set<String> knownPackages, Map<String, String> rootAliases,
                          BiFunction<String, String, String> replace) {
        StringBuilder out = new StringBuilder(text.length());
        int length = text.length();
        int i = 0;
        while (i < length) {
            char c = text.charAt(i);
            if (c == '/' && i + 1 < length && text.charAt(i + 1) == '*') {
                int end = text.indexOf("*/", i + 2);
                end = end < 0 ? length : end + 2;
                out.append(text, i, end);
                i = end;
            } else if (c == '/' && i + 1 < length && text.charAt(i + 1) == '/') {
                int end = text.indexOf('\n', i);
                end = end < 0 ? length : end;
                out.append(text, i, end);
                i = end;
            } else if (c == '"' || c == '\'') {
                int end = i + 1;
                while (end < length && text.charAt(end) != c) {
                    end += text.charAt(end) == '\\' ? 2 : 1;
                }
                end = Math.min(end + 1, length);
                out.append(text, i, end);
                i = end;
            } else if (Character.isDigit(c)) {
                int end = i;
                while (end < length && (Character.isLetterOrDigit(text.charAt(end)) || text.charAt(end) == '.')) {
                    end++;
                }
                out.append(text, i, end);
                i = end;
            } else if (Character.isJavaIdentifierStart(c)) {
                int end = i;
                List<String> segments = new ArrayList<>();
                while (true) {
                    int start = end;
                    while (end < length && Character.isJavaIdentifierPart(text.charAt(end))) {
                        end++;
                    }
                    segments.add(text.substring(start, end));
                    if (end + 1 < length && text.charAt(end) == '.' && Character.isJavaIdentifierStart(text.charAt(end + 1))) {
                        end++;
                    } else {
                        break;
                    }
                }
                boolean member = i > 0 && text.charAt(i - 1) == '.';
                String replaced = member ? null : qualified(segments, knownPackages, rootAliases, replace);
                out.append(replaced != null ? replaced : text.substring(i, end));
                i = end;
            } else {
                out.append(c);
                i++;
            }
        }
        return out.toString();
    }

    private static String qualified(List<String> segments, Set<String> knownPackages, Map<String, String> rootAliases,
                                    BiFunction<String, String, String> replace) {
        if (segments.size() < 2) {
            return null;
        }
        List<String> parts = new ArrayList<>(segments);
        // A module's import alias cannot be shadowed, so it needs no globalThis.
        if (parts.size() > 2 && parts.get(0).equals("globalThis")) {
            parts.remove(0);
        }
        for (Map.Entry<String, String> alias : rootAliases.entrySet()) {
            List<String> aliased = Arrays.asList(alias.getValue().split("\\."));
            if (parts.size() > aliased.size() && parts.subList(0, aliased.size()).equals(aliased)) {
                parts.subList(0, aliased.size()).clear();
                parts.add(0, alias.getKey());
            }
        }
        if (parts.size() < 2) {
            return null;
        }

        int split = -1;
        for (int i = parts.size() - 1; i >= 1; i--) {
            if (knownPackages.contains(String.join(".", parts.subList(0, i)))) {
                split = i;
                break;
            }
        }
        if (split < 0 && Character.isLowerCase(parts.get(0).charAt(0))) {
            for (int i = 1; i < parts.size(); i++) {
                if (Character.isUpperCase(parts.get(i).charAt(0))) {
                    split = i;
                    break;
                }
            }
        }
        if (split < 0) {
            return null;
        }
        return replace.apply(String.join(".", parts.subList(0, split)), String.join(".", parts.subList(split, parts.size())));
    }

    /** One package's {@code declare module} block, and the packages it imports. */
    static final class Module {
        final String pkg;
        final Set<String> dependencies = new TreeSet<>();
        final String declaration;

        Module(String pkg, String body, Set<String> knownPackages) {
            this.pkg = pkg;
            String rewritten = rewrite(body, knownPackages, DtsApi.getGlobalAliases(), (dependency, rest) -> {
                dependencies.add(dependency);
                return alias(dependency) + "." + rest;
            });

            StringBuilder out = new StringBuilder("declare module \"").append(PREFIX).append(pkg).append("\" {\n");
            for (String dependency : dependencies) {
                out.append("\timport * as ").append(alias(dependency)).append(" from \"").append(PREFIX).append(dependency).append("\";\n");
            }
            for (String line : rewritten.split("\n", -1)) {
                if (!line.isEmpty()) {
                    out.append('\t').append(line);
                }
                out.append('\n');
            }
            while (out.length() > 1 && out.charAt(out.length() - 1) == '\n' && out.charAt(out.length() - 2) == '\n') {
                out.setLength(out.length() - 1);
            }
            out.append("}\n");
            this.declaration = out.toString();
        }
    }

    /**
     * A module file holding {@code modules}. It references {@code referencedFiles}, the module files
     * of the packages it uses that this run also writes; the others (the platform's, from a library
     * run) come from whichever definitions the program includes for them. A package split across
     * several files merges, since each file's block carries its own imports.
     */
    static String moduleFile(String description, List<Module> modules, Set<String> referencedFiles,
                             boolean referenceDeclarations) {
        StringBuilder out = new StringBuilder("/* eslint-disable */\n");
        if (description != null) {
            out.append("// ").append(description).append('\n');
        }
        for (String file : referencedFiles) {
            out.append("/// <reference path=\"./").append(file).append("\" />\n");
        }
        if (referenceDeclarations) {
            out.append("/// <reference path=\"./").append(FileHelper.DEFAULT_DECLARATIONS_FILE_NAME).append("\" />\n");
        }
        out.append('\n');
        for (Module module : modules) {
            out.append(module.declaration).append('\n');
        }
        out.append("declare module \"ns:native\" {\n");
        out.append("\tinterface NativeModules {\n");
        for (Module module : modules) {
            out.append("\t\t\"").append(PREFIX).append(module.pkg).append("\": typeof import(\"").append(PREFIX).append(module.pkg).append("\");\n");
        }
        out.append("\t}\n");
        out.append("}\n");
        return out.toString();
    }

    private static final class AliasNode {
        final List<Declaration> declarations = new ArrayList<>();
        final Map<String, AliasNode> children = new LinkedHashMap<>();
    }

    /**
     * The global alias file for the packages in {@code declarations}, whose modules
     * {@code moduleFileName} declares: a top-level class is aliased as a value and a type, and a
     * nested class as a type only, inside a namespace named after its enclosing class. A namespace
     * that held values could not merge with the enclosing class's value alias; the nested classes
     * are reachable as values through that alias anyway.
     */
    static String globalFile(String moduleFileName, Map<String, List<Declaration>> declarations, Set<String> knownPackages) {
        StringBuilder out = new StringBuilder("/* eslint-disable */\n");
        out.append("/// <reference path=\"./").append(moduleFileName).append("\" />\n");
        for (Map.Entry<String, List<Declaration>> pkg : declarations.entrySet()) {
            AliasNode root = new AliasNode();
            for (Declaration declaration : pkg.getValue()) {
                AliasNode node = root;
                for (String segment : declaration.path) {
                    node = node.children.computeIfAbsent(segment, k -> new AliasNode());
                }
                node.declarations.add(declaration);
            }
            out.append("\ndeclare namespace ").append(pkg.getKey()).append(" {\n");
            writeAliases(out, root, "import(\"" + PREFIX + pkg.getKey() + "\")", "\t", true, knownPackages);
            out.append("}\n");
        }
        return out.toString();
    }

    private static void writeAliases(StringBuilder out, AliasNode node, String source, String indent, boolean values,
                                     Set<String> knownPackages) {
        for (Declaration declaration : node.declarations) {
            if (values && declaration.isClass) {
                out.append(indent).append("const ").append(declaration.name).append(": typeof ")
                        .append(source).append('.').append(declaration.name).append(";\n");
            }
            String[] parameters = typeParameters(declaration.typeParameters);
            StringBuilder declared = new StringBuilder();
            StringBuilder passed = new StringBuilder();
            for (int i = 0; i < parameters.length; i++) {
                String parameter = rewrite(parameters[i], knownPackages, DtsApi.getGlobalAliases(),
                        (dependency, rest) -> "import(\"" + PREFIX + dependency + "\")." + rest);
                declared.append(i == 0 ? "<" : ", ").append(parameter).append(" = any");
                passed.append(i == 0 ? "<" : ", ").append(parameterName(parameter));
            }
            if (parameters.length > 0) {
                declared.append('>');
                passed.append('>');
            }
            out.append(indent).append("type ").append(declaration.name).append(declared).append(" = ")
                    .append(source).append('.').append(declaration.name).append(passed).append(";\n");
        }
        for (Map.Entry<String, AliasNode> child : node.children.entrySet()) {
            out.append(indent).append("namespace ").append(child.getKey()).append(" {\n");
            writeAliases(out, child.getValue(), source + "." + child.getKey(), indent + "\t", false, knownPackages);
            out.append(indent).append("}\n");
        }
    }

    /** Splits "<A, B extends x.Y<A>>" into its parameters, at the commas outside nested brackets. */
    private static String[] typeParameters(String list) {
        String inner = list.trim();
        if (inner.length() < 2 || inner.charAt(0) != '<') {
            return new String[0];
        }
        inner = inner.substring(1, inner.lastIndexOf('>'));
        List<String> parameters = new ArrayList<>();
        int depth = 0;
        int start = 0;
        for (int i = 0; i < inner.length(); i++) {
            char c = inner.charAt(i);
            if (c == '<' || c == '(' || c == '{' || c == '[') {
                depth++;
            } else if (c == '>' || c == ')' || c == '}' || c == ']') {
                depth--;
            } else if (c == ',' && depth == 0) {
                parameters.add(inner.substring(start, i).trim());
                start = i + 1;
            }
        }
        parameters.add(inner.substring(start).trim());
        return parameters.toArray(new String[0]);
    }

    private static String parameterName(String parameter) {
        int end = 0;
        while (end < parameter.length() && Character.isJavaIdentifierPart(parameter.charAt(end))) {
            end++;
        }
        return parameter.substring(0, end);
    }

    static String indexFile(Set<String> moduleFiles, String genericsInformation) {
        StringBuilder out = new StringBuilder();
        for (String file : moduleFiles) {
            out.append("/// <reference path=\"./").append(file).append("\" />\n");
        }
        if (!genericsInformation.isEmpty()) {
            out.append('\n').append(genericsInformation);
        }
        return out.toString();
    }

    static String globalsFile(Set<String> globalFiles) {
        StringBuilder out = new StringBuilder("/// <reference path=\"./index.d.ts\" />\n");
        for (String file : globalFiles) {
            out.append("/// <reference path=\"./").append(file).append("\" />\n");
        }
        return out.toString();
    }
}

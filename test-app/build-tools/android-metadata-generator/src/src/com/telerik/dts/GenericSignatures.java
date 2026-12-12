package com.telerik.dts;

import org.apache.bcel.generic.ArrayType;
import org.apache.bcel.generic.ReferenceType;
import org.apache.bcel.generic.Type;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.signature.SignatureReader;
import org.objectweb.asm.signature.SignatureVisitor;

import java.util.ArrayList;
import java.util.List;

/**
 * Turns the generic signatures javac and kotlinc write into the Signature attribute (JVMS 4.7.9.1)
 * into BCEL types, with GenericObjectType standing for the parts BCEL has no type for.
 */
final class GenericSignatures {

    private GenericSignatures() {
    }

    /**
     * The type one field type signature spells, such as {@code Ljava/util/List<TT;>;}, or null when
     * the signature cannot be parsed.
     */
    static Type getType(String signature) {
        try {
            TypeBuilder builder = new TypeBuilder();
            new SignatureReader(withoutCaptureMarkers(signature)).acceptType(builder);
            return builder.build();
        } catch (RuntimeException malformed) {
            return null;
        }
    }

    /**
     * The types a run of signatures spells back to back, as in a method's parameter list or a
     * class's superclass and interfaces, or null when the run cannot be parsed.
     */
    static List<Type> getTypes(String signatures) {
        List<TypeBuilder> builders = new ArrayList<>();
        try {
            new SignatureReader("(" + withoutCaptureMarkers(signatures) + ")V").accept(new SignatureVisitor(Opcodes.ASM9) {
                @Override
                public SignatureVisitor visitParameterType() {
                    TypeBuilder builder = new TypeBuilder();
                    builders.add(builder);
                    return builder;
                }

                @Override
                public SignatureVisitor visitReturnType() {
                    return new TypeBuilder();
                }
            });
            List<Type> types = new ArrayList<>(builders.size());
            for (TypeBuilder builder : builders) {
                types.add(builder.build());
            }
            return types;
        } catch (RuntimeException malformed) {
            return null;
        }
    }

    /** A class's type parameter names, superclass and interfaces, as its Signature attribute spells them. */
    static final class ClassSignature {
        final List<String> typeParameters;
        final Type superclass;
        final List<Type> interfaces;

        ClassSignature(List<String> typeParameters, Type superclass, List<Type> interfaces) {
            this.typeParameters = typeParameters;
            this.superclass = superclass;
            this.interfaces = interfaces;
        }
    }

    /** The class signature {@code signature} spells, or null when it cannot be parsed. */
    static ClassSignature parseClass(String signature) {
        List<String> typeParameters = new ArrayList<>();
        TypeBuilder[] superclass = new TypeBuilder[1];
        List<TypeBuilder> interfaces = new ArrayList<>();
        try {
            new SignatureReader(withoutCaptureMarkers(signature)).accept(new SignatureVisitor(Opcodes.ASM9) {
                @Override
                public void visitFormalTypeParameter(String name) {
                    typeParameters.add(name);
                }

                @Override
                public SignatureVisitor visitClassBound() {
                    return new TypeBuilder();
                }

                @Override
                public SignatureVisitor visitInterfaceBound() {
                    return new TypeBuilder();
                }

                @Override
                public SignatureVisitor visitSuperclass() {
                    superclass[0] = new TypeBuilder();
                    return superclass[0];
                }

                @Override
                public SignatureVisitor visitInterface() {
                    TypeBuilder builder = new TypeBuilder();
                    interfaces.add(builder);
                    return builder;
                }
            });
            List<Type> interfaceTypes = new ArrayList<>(interfaces.size());
            for (TypeBuilder builder : interfaces) {
                interfaceTypes.add(builder.build());
            }
            return new ClassSignature(typeParameters, superclass[0].build(), interfaceTypes);
        } catch (RuntimeException malformed) {
            return null;
        }
    }

    /** A method's own type parameters, parameters and return type, as its Signature attribute spells them. */
    static final class MethodSignature {
        final List<TypeParameter> typeParameters;
        final List<Type> parameters;
        final Type returnType;

        MethodSignature(List<TypeParameter> typeParameters, List<Type> parameters, Type returnType) {
            this.typeParameters = typeParameters;
            this.parameters = parameters;
            this.returnType = returnType;
        }
    }

    static final class TypeParameter {
        final String name;
        // The class bound when there is one, otherwise the first interface bound; null without either.
        final Type bound;

        TypeParameter(String name, Type bound) {
            this.name = name;
            this.bound = bound;
        }
    }

    /** The method signature {@code signature} spells, or null when it cannot be parsed. */
    static MethodSignature parseMethod(String signature) {
        List<String> names = new ArrayList<>();
        List<TypeBuilder> bounds = new ArrayList<>();
        List<TypeBuilder> parameters = new ArrayList<>();
        TypeBuilder[] returnType = new TypeBuilder[1];
        try {
            new SignatureReader(withoutCaptureMarkers(signature)).accept(new SignatureVisitor(Opcodes.ASM9) {
                @Override
                public void visitFormalTypeParameter(String name) {
                    names.add(name);
                    bounds.add(null);
                }

                @Override
                public SignatureVisitor visitClassBound() {
                    return bound();
                }

                @Override
                public SignatureVisitor visitInterfaceBound() {
                    return bound();
                }

                private SignatureVisitor bound() {
                    TypeBuilder builder = new TypeBuilder();
                    int last = bounds.size() - 1;
                    if (bounds.get(last) == null) {
                        bounds.set(last, builder);
                    }
                    return builder;
                }

                @Override
                public SignatureVisitor visitParameterType() {
                    TypeBuilder builder = new TypeBuilder();
                    parameters.add(builder);
                    return builder;
                }

                @Override
                public SignatureVisitor visitReturnType() {
                    returnType[0] = new TypeBuilder();
                    return returnType[0];
                }

                @Override
                public SignatureVisitor visitExceptionType() {
                    return new TypeBuilder();
                }
            });
            List<TypeParameter> typeParameters = new ArrayList<>(names.size());
            for (int i = 0; i < names.size(); i++) {
                TypeBuilder bound = bounds.get(i);
                typeParameters.add(new TypeParameter(names.get(i), bound == null ? null : bound.build()));
            }
            List<Type> parameterTypes = new ArrayList<>(parameters.size());
            for (TypeBuilder parameter : parameters) {
                parameterTypes.add(parameter.build());
            }
            return new MethodSignature(typeParameters, parameterTypes, returnType[0].build());
        } catch (RuntimeException malformed) {
            return null;
        }
    }

    /** Like getTypes, for runs that can only hold reference types, such as an implements clause. */
    static List<ReferenceType> getReferenceTypes(String signatures) {
        List<Type> types = getTypes(signatures);
        if (types == null) {
            return null;
        }
        List<ReferenceType> references = new ArrayList<>(types.size());
        for (Type type : types) {
            references.add((ReferenceType) type);
        }
        return references;
    }

    // Eclipse's compiler writes capture types into some signatures with a '!' prefix, outside the
    // grammar: https://bugs.eclipse.org/bugs/show_bug.cgi?id=494198
    private static String withoutCaptureMarkers(String signature) {
        return signature.indexOf('!') < 0 ? signature : signature.replace("!", "");
    }

    private static final class TypeBuilder extends SignatureVisitor {
        private Type type;
        private int dimensions;
        private String className;
        // Kept apart from the wildcards because an argument's builder only has its type once the
        // reader is done with it.
        private List<TypeBuilder> arguments;
        private List<Character> wildcards;

        TypeBuilder() {
            super(Opcodes.ASM9);
        }

        @Override
        public void visitBaseType(char descriptor) {
            type = Type.getType(String.valueOf(descriptor));
        }

        @Override
        public void visitTypeVariable(String name) {
            type = GenericObjectType.typeVariable(name);
        }

        @Override
        public SignatureVisitor visitArrayType() {
            dimensions++;
            return this;
        }

        @Override
        public void visitClassType(String name) {
            className = name;
            arguments = new ArrayList<>();
            wildcards = new ArrayList<>();
        }

        // Only the innermost class's type arguments are kept: Outer<T>.Inner<U> reads as Outer$Inner<U>.
        @Override
        public void visitInnerClassType(String name) {
            className = className + "$" + name;
            arguments = new ArrayList<>();
            wildcards = new ArrayList<>();
        }

        @Override
        public void visitTypeArgument() {
            arguments.add(null);
            wildcards.add('*');
        }

        @Override
        public SignatureVisitor visitTypeArgument(char wildcard) {
            TypeBuilder argument = new TypeBuilder();
            arguments.add(argument);
            wildcards.add(wildcard);
            return argument;
        }

        Type build() {
            Type element = type != null ? type : buildClassType();
            return dimensions == 0 ? element : new ArrayType(element, dimensions);
        }

        private Type buildClassType() {
            if (arguments.isEmpty()) {
                return Type.getType("L" + className + ";");
            }
            List<ReferenceType> parameters = new ArrayList<>(arguments.size());
            for (int i = 0; i < arguments.size(); i++) {
                TypeBuilder argument = arguments.get(i);
                char wildcard = wildcards.get(i);
                if (argument == null) {
                    parameters.add(GenericObjectType.wildcard(wildcard, null));
                } else if (wildcard == SignatureVisitor.INSTANCEOF) {
                    parameters.add((ReferenceType) argument.build());
                } else {
                    parameters.add(GenericObjectType.wildcard(wildcard, (ReferenceType) argument.build()));
                }
            }
            return GenericObjectType.parameterized(className, parameters);
        }
    }
}

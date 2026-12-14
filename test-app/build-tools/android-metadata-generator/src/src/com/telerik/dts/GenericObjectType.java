package com.telerik.dts;

import org.apache.bcel.generic.ArrayType;
import org.apache.bcel.generic.ObjectType;
import org.apache.bcel.generic.ReferenceType;
import org.apache.bcel.generic.Type;

import java.util.Collections;
import java.util.List;
import java.util.Objects;

/**
 * A reference type as a generic signature spells it: a parameterized class, a type variable or a
 * wildcard. It extends ObjectType so code that only cares about the erasure can keep treating it as
 * one: getSignature() and getClassName() give the erased class, which is java.lang.Object for type
 * variables and wildcards.
 */
public final class GenericObjectType extends ObjectType {

    private final List<ReferenceType> parameters;
    // The type variable's name, or "*", "+" or "-" for a wildcard; null for a parameterized class.
    private final String variable;
    // The bound of a "+" (extends) or "-" (super) wildcard.
    private final ReferenceType extension;

    static GenericObjectType parameterized(String className, List<ReferenceType> parameters) {
        if (parameters.isEmpty()) {
            throw new IllegalArgumentException("a parameterized type needs at least one type argument: " + className);
        }
        return new GenericObjectType(className, parameters, null, null);
    }

    static GenericObjectType typeVariable(String name) {
        return new GenericObjectType(Type.OBJECT.getClassName(), null, name, null);
    }

    static GenericObjectType wildcard(char kind, ReferenceType bound) {
        return new GenericObjectType(Type.OBJECT.getClassName(), null, String.valueOf(kind), bound);
    }

    private GenericObjectType(String className, List<ReferenceType> parameters, String variable, ReferenceType extension) {
        super(className);
        this.parameters = parameters;
        this.variable = variable;
        this.extension = extension;
    }

    public String getVariable() {
        return variable;
    }

    public ReferenceType getExtension() {
        return extension;
    }

    public int getNumParameters() {
        return parameters != null ? parameters.size() : 0;
    }

    public List<ReferenceType> getParameters() {
        return parameters == null ? null : Collections.unmodifiableList(parameters);
    }

    @Override
    public String toString() {
        if (parameters != null) {
            StringBuilder result = new StringBuilder(super.toString()).append('<');
            for (int i = 0; i < parameters.size(); i++) {
                if (i > 0) {
                    result.append(',');
                }
                result.append(toJavaString(parameters.get(i)));
            }
            return result.append('>').toString();
        }
        switch (variable) {
            case "*":
                return "?";
            case "+":
                return "? extends " + toJavaString(extension);
            case "-":
                return "? super " + toJavaString(extension);
            default:
                return variable;
        }
    }

    // ArrayType.toString() spells only the erasure, so an array of a generic type is rebuilt here.
    private static String toJavaString(Type type) {
        if (type instanceof ArrayType) {
            ArrayType array = (ArrayType) type;
            StringBuilder result = new StringBuilder(toJavaString(array.getBasicType()));
            for (int i = 0; i < array.getDimensions(); i++) {
                result.append("[]");
            }
            return result.toString();
        }
        return type.toString();
    }

    @Override
    public int hashCode() {
        return 13 * super.hashCode() + 9 * Objects.hashCode(parameters) + 7 * Objects.hashCode(variable)
                + Objects.hashCode(extension);
    }

    @Override
    public boolean equals(Object o) {
        if (!(o instanceof GenericObjectType) || !super.equals(o)) {
            return false;
        }
        GenericObjectType that = (GenericObjectType) o;
        return Objects.equals(parameters, that.parameters) && Objects.equals(variable, that.variable)
                && Objects.equals(extension, that.extension);
    }
}

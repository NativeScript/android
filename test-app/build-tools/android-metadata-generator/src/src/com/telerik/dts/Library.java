package com.telerik.dts;

import java.io.File;
import java.util.regex.Pattern;

/** A library the classes come from: under --per-library each one gets its own typings file. */
public final class Library {
    private static final Pattern VERSION_SUFFIX = Pattern.compile("-\\d+(\\.\\d+)*([-.+][\\w.+-]*)?$");
    private static final Pattern UNSAFE_CHARACTERS = Pattern.compile("[^A-Za-z0-9._-]");

    private final String name;
    private final String description;

    /**
     * @param name what the file is named after; kept free of versions, so that a project's references
     *             to the file survive upgrading the library
     * @param description shown at the top of the file, versions included
     */
    public Library(String name, String description) {
        this.name = UNSAFE_CHARACTERS.matcher(name).replaceAll("_");
        this.description = description;
    }

    /** Named after a jar, aar or class directory, without the version and the suffixes Gradle adds. */
    public static Library fromPath(String path) {
        String fileName = new File(path).getName();
        String name = fileName;
        for (String extension : new String[] { ".jar", ".aar" }) {
            if (name.endsWith(extension)) {
                name = name.substring(0, name.length() - extension.length());
            }
        }
        if (name.startsWith("jetified-")) {
            name = name.substring("jetified-".length());
        }
        if (name.endsWith("-api")) {
            name = name.substring(0, name.length() - "-api".length());
        }
        name = VERSION_SUFFIX.matcher(name).replaceFirst("");
        return new Library(name.isEmpty() ? fileName : name, fileName);
    }

    public String getName() {
        return name;
    }

    public String getDescription() {
        return description;
    }

    public String getFileName() {
        return "android!" + name + ".d.ts";
    }
}

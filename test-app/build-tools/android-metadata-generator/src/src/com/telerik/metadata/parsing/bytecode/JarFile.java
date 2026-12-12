package com.telerik.metadata.parsing.bytecode;

import com.telerik.metadata.ClassDescriptors;
import com.telerik.metadata.ClassMapProvider;
import com.telerik.metadata.parsing.NativeClassDescriptor;

import org.apache.bcel.classfile.ClassFormatException;
import org.apache.bcel.classfile.ClassParser;

import java.io.FileInputStream;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.jar.JarInputStream;
import java.util.zip.ZipEntry;

public class JarFile implements ClassMapProvider {
    private final String path;
    private final Map<String, NativeClassDescriptor> classMap;
    private static final String CLASS_EXT = ".class";

    private JarFile(String path) {
        this.path = path;
        this.classMap = new HashMap<>();
    }

    public String getPath() {
        return path;
    }

    public Map<String, NativeClassDescriptor> getClassMap() {
        return classMap;
    }

    public static JarFile readJar(String path) throws ClassFormatException,
            IOException {
        JarFile jar;
        JarInputStream jis = null;
        try {
            jis = new JarInputStream(new FileInputStream(path));

            jar = new JarFile(path);

            for (ZipEntry ze = jis.getNextEntry(); ze != null; ze = jis
                    .getNextEntry()) {
                String name = ze.getName();
                if (name.endsWith(CLASS_EXT)) {
                    name = name
                            .substring(0, name.length() - CLASS_EXT.length())
                            .replace('/', '.');

                    jar.classMap.put(name, ClassDescriptors.describe(new ClassParser(jis, name).parse()));
                }
            }
        } finally {
            if (jis != null) {
                jis.close();
            }
        }
        return jar;
    }
}

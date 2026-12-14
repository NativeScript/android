package com.telerik.dts;

import org.apache.bcel.classfile.JavaClass;

import java.util.Map;

/** Classes another reader has already parsed. */
public class ClassMap implements ClassMapProvider {
	private final String path;
	private final Map<String, JavaClass> classMap;
	private final Library library;

	public ClassMap(String path, Map<String, JavaClass> classMap) {
		this(path, classMap, Library.fromPath(path));
	}

	public ClassMap(String path, Map<String, JavaClass> classMap, Library library) {
		this.path = path;
		this.classMap = classMap;
		this.library = library;
	}

	@Override
	public Map<String, JavaClass> getClassMap() {
		return classMap;
	}

	@Override
	public String getPath() {
		return path;
	}

	@Override
	public Library getLibrary() {
		return library;
	}
}

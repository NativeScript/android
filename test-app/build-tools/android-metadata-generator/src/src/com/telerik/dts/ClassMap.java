package com.telerik.dts;

import org.apache.bcel.classfile.JavaClass;

import java.util.Map;

/** Classes another reader has already parsed. */
public class ClassMap implements ClassMapProvider {
	private final String path;
	private final Map<String, JavaClass> classMap;

	public ClassMap(String path, Map<String, JavaClass> classMap) {
		this.path = path;
		this.classMap = classMap;
	}

	@Override
	public Map<String, JavaClass> getClassMap() {
		return classMap;
	}

	@Override
	public String getPath() {
		return path;
	}
}

package com.telerik.dts;

import org.apache.bcel.classfile.JavaClass;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

public class ClassRepo {
	private ClassRepo() {
	}

	private static ArrayList<ClassMapProvider> cachedProviders = new ArrayList<>();
	private static ArrayList<ClassMapProvider> cachedSuperProviders = new ArrayList<>();
	private static HashSet<String> classesSet = new HashSet<>();
	private static List<String> sortedClasses;
	private static int traversedFilesIdx = 0;

	public static void cacheJarFile(ClassMapProvider classMapProvider) {
		cachedProviders.add(classMapProvider);
	}

	public static void cacheSuperJarFile(ClassMapProvider classMapProvider) {
		cachedSuperProviders.add(classMapProvider);
	}

	/** The input jars' classes, then the --super jars'. */
	public static List<ClassMapProvider> providers() {
		List<ClassMapProvider> providers = new ArrayList<>(cachedProviders);
		providers.addAll(cachedSuperProviders);
		return providers;
	}

	private static Map<String, Set<String>> nestedClassNames;

	/** Simple names of the named classes nested directly in className, from the input and --super jars. */
	public static Set<String> nestedClassNames(String className) {
		if (nestedClassNames == null) {
			nestedClassNames = new HashMap<>();
			List<ClassMapProvider> providers = new ArrayList<>(cachedProviders);
			providers.addAll(cachedSuperProviders);
			for (ClassMapProvider classMapProvider : providers) {
				for (String name : classMapProvider.getClassMap().keySet()) {
					int separator = name.lastIndexOf('$');
					if (separator <= 0 || separator == name.length() - 1 || Character.isDigit(name.charAt(separator + 1))) {
						continue;
					}
					nestedClassNames.computeIfAbsent(name.substring(0, separator), outer -> new HashSet<>())
							.add(name.substring(separator + 1));
				}
			}
		}
		return nestedClassNames.getOrDefault(className, Collections.emptySet());
	}

	private static Map<String, Set<String>> packageMembers;
	private static Map<String, Set<String>> classMembers;

	/**
	 * Whether a dotted package or class name directly contains member, as one of its classes or,
	 * unless classesOnly, one of its subpackages. Covers the input and --super jars.
	 */
	public static boolean declares(String dottedName, String member, boolean classesOnly) {
		if (classMembers == null) {
			packageMembers = new HashMap<>();
			classMembers = new HashMap<>();
			List<ClassMapProvider> providers = new ArrayList<>(cachedProviders);
			providers.addAll(cachedSuperProviders);
			for (ClassMapProvider classMapProvider : providers) {
				for (String name : classMapProvider.getClassMap().keySet()) {
					int classStart = name.lastIndexOf('.', name.contains("$") ? name.indexOf('$') : name.length()) + 1;
					String[] packageParts = classStart == 0 ? new String[0] : name.substring(0, classStart - 1).split("\\.");
					for (int i = 1; i < packageParts.length; i++) {
						packageMembers.computeIfAbsent(String.join(".", Arrays.copyOfRange(packageParts, 0, i)), k -> new HashSet<>())
								.add(packageParts[i]);
					}
					String outer = classStart == 0 ? "" : name.substring(0, classStart - 1);
					for (String part : name.substring(classStart).split("\\$")) {
						if (!outer.isEmpty()) {
							classMembers.computeIfAbsent(outer, k -> new HashSet<>()).add(part);
						}
						outer = outer.isEmpty() ? part : outer + "." + part;
					}
				}
			}
		}
		return classMembers.getOrDefault(dottedName, Collections.emptySet()).contains(member)
				|| (!classesOnly && packageMembers.getOrDefault(dottedName, Collections.emptySet()).contains(member));
	}

	public static List<JavaClass> superClasses() {
		List<JavaClass> classes = new ArrayList<>();
		for (ClassMapProvider classMapProvider : cachedSuperProviders) {
			classes.addAll(classMapProvider.getClassMap().values());
		}
		return classes;
	}

	public static void sortCachedProviders() {
		for(ClassMapProvider cmp : cachedProviders) {
			classesSet.addAll(cmp.getClassMap().keySet());
		}

		sortedClasses = new ArrayList<>(classesSet);

		Collections.sort(sortedClasses, (className1, className2) -> {
				if(className1.startsWith(className2)) {
					return 1;
				}
				if(className2.startsWith(className1)) {
					return  -1;
				}
				return className1.compareTo(className2);
			});
	}

	/** The package of every class in the input and super jars. */
	public static Set<String> knownPackages() {
		Set<String> packages = new HashSet<>();
		for (List<ClassMapProvider> providers : Arrays.asList(cachedProviders, cachedSuperProviders)) {
			for (ClassMapProvider provider : providers) {
				for (String className : provider.getClassMap().keySet()) {
					String outer = className.contains("$") ? className.substring(0, className.indexOf('$')) : className;
					int lastDot = outer.lastIndexOf('.');
					if (lastDot > 0) {
						packages.add(outer.substring(0, lastDot));
					}
				}
			}
		}
		return packages;
	}

	public static JavaClass findClass(String className) {
		JavaClass clazz = null;
		for (ClassMapProvider classMapProvider : cachedProviders) {
			clazz = classMapProvider.getClassMap().get(className);
			if (clazz != null) {
				break;
			}
		}
		if(clazz == null) {
			return findSuperClass(className);
		}
		return clazz;
	}

	/**
	 * Every cached definition of a class, in the order the input jars were given. findClass keeps
	 * only the first, which is all a set of unrelated jars needs; a set of Android platform jars
	 * also has to describe members that a later platform dropped, and those survive only here.
	 */
	public static List<JavaClass> findAllVersions(String className) {
		List<JavaClass> versions = new ArrayList<>();
		for (ClassMapProvider classMapProvider : cachedProviders) {
			JavaClass clazz = classMapProvider.getClassMap().get(className);
			if (clazz != null) {
				versions.add(clazz);
			}
		}
		return versions;
	}

	/** The library of the first input that has the class. */
	public static Library libraryOf(String className) {
		for (ClassMapProvider classMapProvider : cachedProviders) {
			if (classMapProvider.getClassMap().containsKey(className)) {
				return classMapProvider.getLibrary();
			}
		}
		return null;
	}

	public static JavaClass findSuperClass(String className) {
		JavaClass clazz = null;
		for (ClassMapProvider classMapProvider : cachedSuperProviders) {
			clazz = classMapProvider.getClassMap().get(className);
			if (clazz != null) {
				break;
			}
		}
		return clazz;
	}

	public static List<JavaClass> getNextClassGroup() {
		ArrayList<JavaClass> lst = new ArrayList<JavaClass>();
		boolean first = true;

		while ((traversedFilesIdx < sortedClasses.size()) && keepGoing(first)) {
			JavaClass f = getCurrentJavaClass();
			String name = f.getClassName();
			if (!name.contains("$0") && !name.contains("$1")
					&& !name.contains("$2") && !name.contains("$3")
					&& !name.contains("$4") && !name.contains("$5")
					&& !name.contains("$6") && !name.contains("$7")
					&& !name.contains("$8") && !name.contains("$9")
					&& !name.contains("$string")) {
				lst.add(f);
			}
			first = false;
			++traversedFilesIdx;
		}

		return lst;
	}

	public static boolean hasNext() {
		return traversedFilesIdx < sortedClasses.size();
	}

	private static JavaClass getCurrentJavaClass() {
		String currentClassName = sortedClasses.get(traversedFilesIdx);
		return ClassRepo.findClass(currentClassName);
	}

	private static boolean keepGoing(boolean first) {
		JavaClass file = getCurrentJavaClass();
		boolean isNestedClass = file.getClassName().contains("$");
		boolean res = first ? !isNestedClass : isNestedClass;
		return res;
	}
}

package com.telerik;

import com.telerik.dts.Generator;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

public class Main {

	private static final String OUT_DIR = "--output";
	private static final String INPUT_JARS = "--input";
	private static final String SUPER_JARS = "--super";
	private static final String CLASS_MODE = "--class-mode";

	// provide a file with rows in the following format - com.telerik.android.data.SelectionService:1
	// to know how many generic types uses a given generic
	private static final String INPUT_GENERICS = "--input-generics";

	// whether to generate implements for all interfaces implemented by the generic types
	private static final String ALL_GENERIC_IMPLEMENTS = "--all-generic-implements";

	// whether to skip the declarations file generation
	private static final String SKIP_DECLARATIONS = "--skip-declarations";

	// whether to ignore obfuscated classes/namespaces/methods
	// the parameter defines the length of obfuscated names to detect
	private static final String IGNORE_OBFUSCATED = "--ignore-obfuscated";

	// whether a class found in several input jars should be generated from all of them at once
	// rather than from the first one only
	private static final String MERGE_CLASS_VERSIONS = "--merge-class-versions";

	// whether a reference type carrying neither @Nullable nor @NonNull should be treated as nullable
	private static final String NULLABLE_UNKNOWN_TYPES = "--nullable-unknown-types";

	// the api-versions.xml an Android platform ships, which says what level each class and member
	// appeared, was deprecated, and was removed in
	private static final String API_VERSIONS = "--api-versions";

	// the level below which an @since says nothing the reader did not already assume
	private static final String MIN_SDK = "--min-sdk";

	// whether to write one ns:native/android/<package> module per Java package instead of the
	// global namespace declarations
	private static final String NS_NATIVE_MODULES = "--ns-native-modules";

	// whether the ns:native modules also get global!<unit>.d.ts aliases and globals.d.ts
	private static final String GLOBAL_ALIASES = "--global-aliases";

	// whether generic methods declare their type parameters, wildcards are written as their bounds and
	// class type parameters are kept in every class, instead of all three being erased
	private static final String GENERICS = "--generics";

	private static final String PER_LIBRARY = "--per-library";
	private static final String HELP = "--help";

	private static final Set<String> KNOWN_FLAGS = new LinkedHashSet<>(Arrays.asList(
			OUT_DIR, INPUT_JARS, SUPER_JARS, CLASS_MODE, INPUT_GENERICS,
			ALL_GENERIC_IMPLEMENTS, SKIP_DECLARATIONS, IGNORE_OBFUSCATED, MERGE_CLASS_VERSIONS,
			NULLABLE_UNKNOWN_TYPES, API_VERSIONS, MIN_SDK, NS_NATIVE_MODULES, GLOBAL_ALIASES, GENERICS, PER_LIBRARY, HELP));

	// Options that existed before the move to double dash, and so are still answered to with one.
	// Anything added since is double dash only, which is where the rest of these are headed too.
	private static final Set<String> ACCEPTS_SINGLE_DASH = new LinkedHashSet<>(Arrays.asList(
			OUT_DIR, INPUT_JARS, SUPER_JARS, CLASS_MODE, INPUT_GENERICS,
			ALL_GENERIC_IMPLEMENTS, SKIP_DECLARATIONS, IGNORE_OBFUSCATED, HELP));

	public static void main(String[] args) {
		if (args == null || args.length == 0 || isHelpRequested(args)) {
			printUsage(System.out);
			return;
		}

		try {
			InputParameters inputParameters;
			try {
				inputParameters = parseCommand(args);
			} catch (IllegalArgumentException ex) {
				// A malformed command line is the user's mistake, not a crash: say what is wrong and
				// how to look up the right spelling, without burying it under a stack trace.
				System.err.println("dts-generator: " + ex.getMessage());
				System.err.println("Run with " + HELP + " to see the available options.");
				System.exit(2);
				return;
			}

			long startTime = System.currentTimeMillis();

			Package p = Main.class.getPackage();
			System.out.println("Android d.ts Generator Version : " + p.getSpecificationVersion());

			new Generator().start(inputParameters);

			long elapsedTime = System.currentTimeMillis() - startTime;
			System.out.println("Generation of definitions took " + elapsedTime + "ms.");
		} catch (Throwable ex) {
			System.err.println(String.format("Error executing Typescript Definitions Generator: %s", ex.getMessage()));
			ex.printStackTrace(System.out);
			System.exit(1);
		}
	}

	public static InputParameters parseCommand(String[] args) throws Exception {
		InputParameters inputParameters = new InputParameters();

		if (args == null) {
			return inputParameters;
		}

		for (int i = 0; i < args.length; i++) {
			String token = args[i];
			int separator = token.indexOf('=');
			String flag = canonical(separator > 0 ? token.substring(0, separator) : token);
			String inlineValue = separator > 0 ? token.substring(separator + 1) : null;

			if (!KNOWN_FLAGS.contains(flag)) {
				throw new IllegalArgumentException(unknownOption(separator > 0 ? token.substring(0, separator) : token));
			}

			switch (flag) {
				case HELP:
					break;
				case ALL_GENERIC_IMPLEMENTS:
					inputParameters.setAllGenericImplements(booleanValue(flag, inlineValue));
					break;
				case SKIP_DECLARATIONS:
					inputParameters.setSkipDeclarations(booleanValue(flag, inlineValue));
					break;
				case CLASS_MODE:
					inputParameters.setClassMode(booleanValue(flag, inlineValue));
					break;
				case MERGE_CLASS_VERSIONS:
					inputParameters.setMergeClassVersions(booleanValue(flag, inlineValue));
					break;
				case NULLABLE_UNKNOWN_TYPES:
					inputParameters.setNullableUnknownTypes(booleanValue(flag, inlineValue));
					break;
				case NS_NATIVE_MODULES:
					inputParameters.setNsNativeModules(booleanValue(flag, inlineValue));
					break;
				case GLOBAL_ALIASES:
					inputParameters.setGlobalAliases(booleanValue(flag, inlineValue));
					break;
				case GENERICS:
					inputParameters.setGenerics(booleanValue(flag, inlineValue));
					break;
				case PER_LIBRARY:
					inputParameters.setPerLibrary(booleanValue(flag, inlineValue));
					break;
				case IGNORE_OBFUSCATED:
					inputParameters.setIgnoreObfuscatedNameLength(parseNumber(flag, valueOf(flag, inlineValue, args, i)));
					if (inlineValue == null) i++;
					break;
				case API_VERSIONS:
					inputParameters.setApiVersions(existingFile(flag, valueOf(flag, inlineValue, args, i)));
					if (inlineValue == null) i++;
					break;
				case MIN_SDK:
					inputParameters.setMinSdk(parseLevel(flag, valueOf(flag, inlineValue, args, i)));
					if (inlineValue == null) i++;
					break;
				case OUT_DIR:
					inputParameters.setOutputDir(new File(valueOf(flag, inlineValue, args, i)));
					if (inlineValue == null) i++;
					break;
				case INPUT_GENERICS:
					inputParameters.setInputGenerics(existingFile(flag, valueOf(flag, inlineValue, args, i)));
					if (inlineValue == null) i++;
					break;
				case INPUT_JARS:
					i = collectPaths(flag, inlineValue, args, i, inputParameters.getInputJars());
					break;
				case SUPER_JARS:
					i = collectPaths(flag, inlineValue, args, i, inputParameters.getSuperJars());
					break;
				default:
					throw new IllegalArgumentException("unhandled option '" + flag + "'");
			}
		}

		if (inputParameters.getApiVersions() == null) {
			if (inputParameters.getMinSdk() != InputParameters.DEFAULT_MIN_SDK) {
				System.err.println("dts-generator: " + MIN_SDK + " has no effect without " + API_VERSIONS);
			}

			if (inputParameters.getMergeClassVersions()) {
				System.err.println("dts-generator: merging without " + API_VERSIONS + " leaves the members that only"
						+ " older platforms have indistinguishable from current ones");
			}
		}

		if (inputParameters.getInputJars().isEmpty()) {
			throw new IllegalArgumentException("no inputs given; pass at least one jar or class directory to " + INPUT_JARS);
		}

		List<String> missing = new ArrayList<>();
		for (File input : inputParameters.getInputJars()) {
			if (!input.exists()) {
				missing.add(input.getPath());
			}
		}
		if (!missing.isEmpty()) {
			throw new IllegalArgumentException("input not found: " + String.join(", ", missing));
		}

		inputParameters.getOutputDir().mkdirs();

		return inputParameters;
	}

	/** Resolves a written option to its canonical double dash spelling, or returns it unchanged. */
	private static String canonical(String flag) {
		if (KNOWN_FLAGS.contains(flag)) {
			return flag;
		}

		String promoted = "-" + flag;
		if (flag.startsWith("-") && !flag.startsWith("--") && ACCEPTS_SINGLE_DASH.contains(promoted)) {
			return promoted;
		}

		return flag;
	}

	private static String unknownOption(String written) {
		// A single dash on an option that only answers to two is the likely mistake here, so point
		// at the spelling that works rather than leaving the reader to find it in the usage.
		if (KNOWN_FLAGS.contains("-" + written)) {
			return "unknown option '" + written + "'; did you mean '-" + written + "'?";
		}
		return "unknown option '" + written + "'";
	}

	private static boolean isHelpRequested(String[] args) {
		for (String arg : args) {
			int separator = arg.indexOf('=');
			if (HELP.equals(canonical(separator > 0 ? arg.substring(0, separator) : arg))) {
				return true;
			}
		}
		return false;
	}

	/** The value of a flag, given either as -flag=value or as the token following it. */
	private static String valueOf(String flag, String inlineValue, String[] args, int index) {
		if (inlineValue != null) {
			if (inlineValue.isEmpty()) {
				throw new IllegalArgumentException(flag + " requires a value");
			}
			return inlineValue;
		}

		if (index + 1 >= args.length) {
			throw new IllegalArgumentException(flag + " requires a value");
		}

		String value = args[index + 1];
		if (KNOWN_FLAGS.contains(canonical(value))) {
			throw new IllegalArgumentException(flag + " requires a value, but was followed by '" + value + "'");
		}

		return value;
	}

	private static boolean booleanValue(String flag, String inlineValue) {
		if (inlineValue == null || inlineValue.equalsIgnoreCase("true")) {
			return true;
		}
		if (inlineValue.equalsIgnoreCase("false")) {
			return false;
		}
		throw new IllegalArgumentException(flag + " takes no value, or true/false, but got '" + inlineValue + "'");
	}

	/**
	 * Reads every path belonging to the flag at {@code index}, returning the index of the last token
	 * consumed. An inline -flag=path counts as the first path, and any further bare tokens follow it.
	 */
	private static int collectPaths(String flag, String inlineValue, String[] args, int index, List<File> destination) {
		int found = 0;
		if (inlineValue != null && !inlineValue.isEmpty()) {
			destination.add(new File(inlineValue));
			found++;
		}

		int last = index;
		for (int i = index + 1; i < args.length; i++) {
			if (args[i].startsWith("-")) {
				break;
			}
			destination.add(new File(args[i]));
			found++;
			last = i;
		}

		if (found == 0) {
			throw new IllegalArgumentException(flag + " requires at least one path");
		}

		return last;
	}

	private static int parseNumber(String flag, String value) {
		try {
			return Integer.parseInt(value);
		} catch (NumberFormatException e) {
			throw new IllegalArgumentException(flag + " expects a number, got '" + value + "'");
		}
	}

	private static int parseLevel(String flag, String value) {
		int level = parseNumber(flag, value);
		if (level < 1) {
			throw new IllegalArgumentException(flag + " expects an API level of 1 or more, got '" + value + "'");
		}
		return level;
	}

	private static File existingFile(String flag, String value) {
		File file = new File(value);
		if (!file.exists()) {
			throw new IllegalArgumentException(flag + " file not found: " + file.getAbsolutePath());
		}
		return file;
	}

	private static void printUsage(java.io.PrintStream out) {
		out.println("Android d.ts Generator");
		out.println();
		out.println("Generates TypeScript definitions from Java jars or class directories.");
		out.println();
		out.println("Usage:");
		out.println("  java -jar dts-generator.jar " + INPUT_JARS + " <path>... [options]");
		out.println();
		out.println("Options take their value either as a separate argument or after an '=', so");
		out.println("--output out and --output=out are equivalent. The options that predate the move to");
		out.println("double dash still answer to a single one; newer options do not.");
		out.println();
		out.println("Required:");
		option(out, INPUT_JARS + " <path>...", "Jars or class directories to generate definitions from.");
		out.println();
		out.println("Options:");
		option(out, OUT_DIR + " <dir>", "Directory the d.ts files are written to. Defaults to ./out.");
		option(out, SUPER_JARS + " <path>...", "Extra jars used only to resolve super classes; no definitions are generated for them.");
		option(out, INPUT_GENERICS + " <file>", "File listing how many type parameters a generic class takes, one 'com.example.Foo:1' per line.");
		option(out, ALL_GENERIC_IMPLEMENTS, "Emit implements clauses for every interface a generic type implements. Off by default, because with more than one implementation one of them usually has to become an extends, which has to be decided by hand.");
		option(out, SKIP_DECLARATIONS, "Do not generate android-declarations.d.ts, and do not reference it.");
		option(out, CLASS_MODE, "Treat input directories as class folders.");
		option(out, MERGE_CLASS_VERSIONS, "Generate a class that appears in several input jars from all of them combined rather than from the first one alone. Intended for definitions spanning multiple Android platform jars, where a member a newer platform dropped still has to be described.");
		option(out, NULLABLE_UNKNOWN_TYPES, "Treat a reference type that carries neither @Nullable nor @NonNull as nullable. By default only types known to be nullable get a null union, which leaves the rest as they are described today; this widens that to everything not marked @NonNull. Kotlin declarations are unaffected either way, as their metadata always states nullability exactly.");
		option(out, IGNORE_OBFUSCATED + " <n>", "Skip classes and members whose name is n characters or shorter, treating them as obfuscated.");
		option(out, API_VERSIONS + " <file>", "An Android platform's data/api-versions.xml, from which classes and members are annotated with the API level they appeared in and, where they did not survive, the level that deprecated or removed them. Worth passing whenever definitions are merged from several platforms, since a member no current platform has otherwise reads as though it were still there. An SDK stripped to android.jar alone does not carry this file.");
		option(out, MIN_SDK + " <n>", "The lowest API level the definitions are meant for, below which an @since is left off as saying nothing. Defaults to " + InputParameters.DEFAULT_MIN_SDK + ". Only read alongside " + API_VERSIONS + ".");
		option(out, NS_NATIVE_MODULES, "Write the definitions as ns:native modules, one 'ns:native/android/<package>' per Java package, instead of android.d.ts. Each package gets ns!<package>.d.ts, which declares the module, and global!<package>.d.ts, which aliases it under its global namespace; index.d.ts references every module file and globals.d.ts every alias file. Every file references the files it depends on, so a program can include just the packages it uses.");
		option(out, GLOBAL_ALIASES, "With " + NS_NATIVE_MODULES + ", whether to also write the global!<package>.d.ts aliases and globals.d.ts. On unless given as " + GLOBAL_ALIASES + "=false, which writes the modules and index.d.ts only.");
		option(out, PER_LIBRARY, "Write a file per input jar, aar or class directory instead of android.d.ts, named android!<library>.d.ts after its file without the version, so that a program can include just the libraries it uses and keep including them across upgrades. The files refer to each other's classes, so a class whose library is left out is unknown to the rest. With " + NS_NATIVE_MODULES + ", writes ns!<library>.d.ts and global!<library>.d.ts the same way, each declaring the parts of its packages that library has.");
		option(out, GENERICS, "Write more of what generic signatures say. Generic methods declare their type parameters, so that <T extends View> T findViewById(int) is written as findViewById<T extends android.view.View>(id: number): T rather than returning android.view.View, a wildcard is written as its bound, so that Collection<? extends E> is Collection<E> rather than Collection<any>, and a class's type parameters are kept even when it extends a class other than java.lang.Object, with inherited members written in terms of the type arguments the class passes to its supertypes. Off by default for now; it is meant to become the default. Constructors are always written erased, since TypeScript constructors take no type parameters, and an unbounded wildcard stays any.");
		option(out, HELP, "Print this message.");
	}

	private static final int DESCRIPTION_COLUMN = 26;
	private static final int LINE_WIDTH = 96;

	private static void option(java.io.PrintStream out, String flag, String description) {
		StringBuilder line = new StringBuilder("  ").append(flag);
		if (line.length() >= DESCRIPTION_COLUMN) {
			out.println(line);
			line = new StringBuilder();
		}

		String indent = new String(new char[DESCRIPTION_COLUMN]).replace('\0', ' ');
		while (line.length() < DESCRIPTION_COLUMN) {
			line.append(' ');
		}

		int available = LINE_WIDTH - DESCRIPTION_COLUMN;
		for (String word : description.split(" ")) {
			if (line.length() - (line.length() > DESCRIPTION_COLUMN ? DESCRIPTION_COLUMN : 0) > 0
					&& line.length() + word.length() + 1 > DESCRIPTION_COLUMN + available) {
				out.println(line);
				line = new StringBuilder(indent);
			}
			if (line.length() > DESCRIPTION_COLUMN) {
				line.append(' ');
			}
			line.append(word);
		}

		out.println(line);
	}
}

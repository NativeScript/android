JAR := ../build/libs/dts-generator.jar
GRADLEW := ../../../gradlew
FIXTURE_JAR := test/kotlin-fixture/build/libs/kotlin-fixture.jar

jar:
	$(GRADLEW) -q -p .. dtsJar

fixture:
	$(GRADLEW) -q -p test/kotlin-fixture jar

test-compare-output:
	rm -f out/android.d.ts out/android-declarations.d.ts
	java -jar $(JAR) --input libs
	cmp out/android.d.ts test/expected-output/android.d.ts
	cmp out/android-declarations.d.ts test/expected-output/android-declarations.d.ts

test-kotlin-fixture: fixture
	rm -rf out/kotlin-fixture
	java -jar $(JAR) --input $(FIXTURE_JAR) --output out/kotlin-fixture
	cmp out/kotlin-fixture/android.d.ts test/expected-output/kotlin-fixture/android.d.ts
	cmp out/kotlin-fixture/android-declarations.d.ts test/expected-output/kotlin-fixture/android-declarations.d.ts

test-kotlin-fixture-modules: fixture
	rm -rf out/kotlin-fixture-modules
	java -jar $(JAR) --input $(FIXTURE_JAR) --output out/kotlin-fixture-modules --ns-native-modules
	diff -r out/kotlin-fixture-modules test/expected-output/kotlin-fixture-modules

test-kotlin-fixture-generics: fixture
	rm -rf out/kotlin-fixture-generics
	java -jar $(JAR) --input $(FIXTURE_JAR) --output out/kotlin-fixture-generics --generics
	diff -r out/kotlin-fixture-generics test/expected-output/kotlin-fixture-generics

test-kotlin-fixture-modules-generics: fixture
	rm -rf out/kotlin-fixture-modules-generics
	java -jar $(JAR) --input $(FIXTURE_JAR) --output out/kotlin-fixture-modules-generics --ns-native-modules --generics
	diff -r out/kotlin-fixture-modules-generics test/expected-output/kotlin-fixture-modules-generics

test-per-library: fixture
	rm -rf out/per-library
	java -jar $(JAR) --input $(FIXTURE_JAR) libs/androidx/1.0.0/collection-1.1.0-alpha01.jar --output out/per-library --per-library
	diff -r out/per-library test/expected-output/per-library

test-per-library-modules: fixture
	rm -rf out/per-library-modules
	java -jar $(JAR) --input $(FIXTURE_JAR) libs/androidx/1.0.0/collection-1.1.0-alpha01.jar --output out/per-library-modules --per-library --ns-native-modules
	diff -r out/per-library-modules test/expected-output/per-library-modules

# One package split across two libraries: the fixture's classes up to K in one jar, the rest in another.
SPLIT_JARS := out/split-package-jars
test-split-package: fixture
	rm -rf out/split-package $(SPLIT_JARS)
	mkdir -p $(SPLIT_JARS)/classes
	cd $(SPLIT_JARS)/classes && jar xf ../../../$(FIXTURE_JAR) && rm -f META-INF/MANIFEST.MF \
		&& jar cfM ../fixture-a.jar META-INF fixture/[A-K]*.class && rm fixture/[A-K]*.class && jar cfM ../fixture-b.jar .
	java -jar $(JAR) --input $(SPLIT_JARS)/fixture-a.jar $(SPLIT_JARS)/fixture-b.jar --output out/split-package --per-library --ns-native-modules
	diff -r out/split-package test/expected-output/split-package

test: test-compare-output test-kotlin-fixture test-kotlin-fixture-modules test-kotlin-fixture-generics test-kotlin-fixture-modules-generics test-per-library test-per-library-modules test-split-package

test-typecheck:
	cd test/typecheck && npm ci --no-audit --no-fund && node check.mjs

.PHONY: jar fixture test test-typecheck test-compare-output test-kotlin-fixture test-kotlin-fixture-modules test-kotlin-fixture-generics test-kotlin-fixture-modules-generics test-per-library test-per-library-modules test-split-package

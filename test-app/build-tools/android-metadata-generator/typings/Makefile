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

test: test-compare-output test-kotlin-fixture test-kotlin-fixture-modules test-kotlin-fixture-generics test-kotlin-fixture-modules-generics test-per-library

test-typecheck:
	cd test/typecheck && npm ci --no-audit --no-fund && node check.mjs

.PHONY: jar fixture test test-typecheck test-compare-output test-kotlin-fixture test-kotlin-fixture-modules test-kotlin-fixture-generics test-kotlin-fixture-modules-generics test-per-library

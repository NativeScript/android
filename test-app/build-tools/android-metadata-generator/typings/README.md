# Android d.ts Generator
A tool that generates TypeScript declaration files (.d.ts) from Jars/Aars

It is part of the NativeScript Android runtime's metadata generator: the typings are written from the same reading of the classes as the metadata the runtime exposes them with, so they declare only what JavaScript can reach. It ships in `@nativescript/android` as `framework/build-tools/dts-generator.jar`. `make jar` builds it on its own from this directory, with the library versions in the runtime's `test-app/gradle.properties`.

> Because there are certain incompatibilities between Java and TypeScript, definitions MAY NOT always be completely accurate. They will however compile and provide auto complete feature inside a modern text editor supporting typings.

## Quirks
 - Interfaces are represented by classes, this will allow you to extend them by using the `new` syntax, as well as show you all its members that need to be implemented
 - Classes from the package `java.util.function` don't have their typings generated, as `function` is a reserved keyword in TypeScript and JavaScript
 - Classes returning values of Type in the package `java.util.function` will return `any` instead
 - Classes using methods with parameters of Type in the package `java.util.function` will take `any` instead
 - Classes implementing `java.util.Iterator`, `android.animation.TypeEvaluator`, `java.lang.Comparable` do not implement those interfaces in the generated definitions for compatibility-related issues


Generate definitions following any of the approaches described below, after `make jar`. Once you have run any of the commands, you can find the generated typings in the `out` directory.
## Generate definitions for Android SDK
```shell
java -jar ../build/libs/dts-generator.jar --input %ANDROID_HOME%/platforms/android-<Platform Level (21/22/23/24)>/android.jar
```

## Typings for @nativescript/types-android
`platform-typings.sh` writes what `@nativescript/types-android` ships, in two variants laid out like its `src/lib` directory: `modules` (`ns:native` modules with global aliases, so `android.widget.Button` keeps compiling) and `global` (global namespaces only). Each has every given platform merged into `android-<min>-<max>-merged`, which `android.d.ts` points at, and the newest platform alone in `android-<max>`. The entry files reference `android/<androidx>.d.ts` and `android/common.d.ts`, which the package keeps by hand.

```shell
./platform-typings.sh --jar ../build/libs/dts-generator.jar --sdk-root $ANDROID_HOME --out out/types-android android-21 android-22 ... android-37.1
(cd test/typecheck && node check-platform.mjs ../../out/types-android)
```

The `Android platform typings` workflow does the same with a fresh SDK holding exactly the platforms it is given, and uploads the variants as the `types-android-modules` and `types-android-global` artifacts. Run it from the Actions tab.

## Generate definitions for any Jar/Aar
```shell
java -jar ../build/libs/dts-generator.jar --input <Path to your Jar/Aar>
```

## Pass multiple jars/aars to generator
```shell
java -jar ../build/libs/dts-generator.jar --input <jar1> <jar2> <jar3>
```
Another option is to pass the folder containing the jars you want to pass
```shell
java -jar ../build/libs/dts-generator.jar --input <jarFolder>
```

> Note: Check the [Makefile](Makefile) for sample usage

## Generate ns:native modules

`--ns-native-modules` writes the definitions as [`ns:native`](https://github.com/NativeScript/rfcs/discussions/58) modules instead of `android.d.ts`: one `ns:native/android/<package>` module per Java package.

```shell
java -jar ../build/libs/dts-generator.jar --input <jars> --ns-native-modules
```

The output directory then holds:

- `ns!<package>.d.ts`, which declares the package's module, and references the module files of the other packages it uses that the same run writes. Packages from elsewhere, such as the platform's when generating a library with `--super`, come from whichever definitions the program includes for them.
- `global!<package>.d.ts`, which aliases the package's classes under their global names, so code that still writes `android.view.View` compiles against the module declarations.
- `index.d.ts`, which references every module file and carries the generics information that `android.d.ts` ends with; `globals.d.ts`, which references `index.d.ts` and every alias file.

The modules type Java arrays as `JavaArray<T>` from `ns:interop/android`, and give each class a native subclass can extend an options constructor (`import("ns:interop").ClassOptions`, or `NativeOptions` when the class has no constructor without arguments) for its `super()`. `android-declarations.d.ts` declares minimal versions of these types, which merge with the runtime's full `ns:interop` typings, and keeps `androidNative.Array` as a deprecated alias of `JavaArray`. `android.d.ts` types arrays as `androidNative.Array<T>` and has no options constructors.

```ts
import { View } from "ns:native/android/android.view";
class MyView extends View {}

// with globals.d.ts, or global!android.view.d.ts alone
const other: android.view.View = new MyView(context);
```

Including a single `ns!` or `global!` file brings in only the packages it depends on. A nested class is a member of its outer class, not of the package: `import { View } from "ns:native/android/android.view"` and then `View.OnClickListener`.

## Generics

By default a generic method is written with the erasure of its signature, a wildcard type argument as `any`, and a class's own type parameters as `any` unless the class extends `java.lang.Object` directly. `--generics` declares a method's type parameters, bounds included, writes `? extends X` and `? super X` as `X`, since TypeScript has no wildcards, and keeps a class's type parameters whatever it extends. A member a class inherits from a generic supertype is written with the type arguments the class passes to that supertype:

```ts
// default
public findViewById(id: number): android.view.View;
public annotationType(): java.lang.Class<any>;
export class ArrayList<E> extends java.util.AbstractList<any> {
    public add(e: any): boolean;
// --generics
public findViewById<T extends android.view.View>(id: number): T;
public annotationType(): java.lang.Class<java.lang.annotation.Annotation>;
export class ArrayList<E> extends java.util.AbstractList<E> {
    public add(e: E): boolean;
```

It is opt-in for now and meant to become the default. Constructors are always written erased, since TypeScript constructors cannot declare type parameters, and an unbounded wildcard (`?`) stays `any`.

## Test

The tests run the tool and compare its output with the expected output committed in the repo. There are two inputs: the predefined AndroidX packages in `libs`, and a small Kotlin and Java library in `test/kotlin-fixture`, built from source, where each declaration exercises one case the generator has to handle.
To run the tests:

```shell
make test
```

Then check whether the make command returns an error when comparing the files. `make test-compare-output`, `make test-kotlin-fixture`, `make test-kotlin-fixture-modules` (the fixture with `--ns-native-modules`), `make test-kotlin-fixture-generics` (the fixture with `--generics`) and `make test-kotlin-fixture-modules-generics` (the fixture with both), `make test-per-library`, `make test-per-library-modules` (the same with `--ns-native-modules`) and `make test-split-package` (the fixture split into two jars that share its package) run them one at a time.

`make test-typecheck` (Node.js required) type-checks the expected output against the published `@nativescript/types-android` platform typings: the Kotlin fixture must have no errors, in any of its forms, and the AndroidX output no syntax errors. The module form is checked through `test/typecheck/ns-native-usage.ts`, which uses the module imports and the global aliases side by side.

> Note: If the contents of the libs folder or the fixture sources are changed, the expected output should also be changed

## Generate definitions for .aar
Pass the aar as input as you would normally do

## Complex typings generation
Generating the typings corresponding to the android and android-support jar files is a bit tricky operation, so here's a detailed explanation how to do it.
There are different android support versions and they depend on main android classes it is a little bit complicated to generate those typings. One option is to generate a big **d.ts** file with all the libraries inside. The downside of this approach is that you have to generate a big file for every API level and if the android support version is changed all those **d.ts** files need to be regenerated.
To avoid this there is some functionality in the tool for passing dependencies when generating typings.
There are two type of dependencies that can be passed:

1. Super class jars - this is needed when the current jar has classes which are extending classes from another jar file, but we don't want to have all that jar files' typings in a single output file. To achieve this we can provide the super class jar with the **super** argument(which works the same way as **input** for multiple files).
  For instance if we want to generate typings for **android.support.v4.view.ViewPager** and we don't pass the super classes jar the generated typings won't extend any class as there's no information in the jar that contains the ViewPager. However this class extends **android.view.ViewGroup** class which is a part of the android jar file(any of the API levels). So if we pass one of the android.jar files as a super class jar file the generated typing will contain `extends android.view.ViewGroup`.
2. Input generics - When trying to get the type of a parameter which is a generic class we cannot really get the generic types of that class, so we cannot generate working typings. To fix this we are adding information about the generics of each package at the end of the file with comments starting with `//Generics information:`.
  So to fix this we need to provide a file with all the generic information for the packages the current jar relies on. You need to create a file and copy all the generic information of the related packages and provide it in the **input-generics** argument. This will make all the generic classes referenced without passing types to pass **any** so that the output will be valid.

## Adding all implements for generic types
There is an option **all-generic-implements** which is disabled by default which controls whether to add implements for all interfaces (if they are more than one) to generic type declarations. The problem is that in most of the cases one of those interfaces is actually an extend, so it should be manually reviewed and fixed after generation.

## Finding package dependencies
`ns typings android` in a NativeScript app picks a library's jars and aars from the Gradle cache and runs this tool on them.

Building the app with `TNS_TYPESCRIPT_DECLARATIONS_PATH` set (or with `-PgenerateTypings=true`, which writes to `platforms/android/build-tools/typings`) makes the metadata step write typings for everything the app can reach, from the metadata it just built, so the `.mdg` filters apply to the typings too. They are `ns:native` modules a file per library, as with `--per-library --ns-native-modules`: `ns!platform.d.ts` for the compile SDK's platform, `ns!<group>.<artifact>.d.ts` for each dependency, with its version in the file's header, and `ns!<project>.d.ts` for the app's own classes. `index.d.ts` references every module file. The platform's files repeat what `@nativescript/types-android` declares, so include one or the other. The runtime's own classes are referred to but not declared.

`NS_TYPESCRIPT_DECLARATIONS_FORMAT` (or `-PtypingsFormat=`) picks the form:

| Value | Writes |
| --- | --- |
| `modules` (default) | The modules above only. A project references `index.d.ts`, or just the `ns!<library>.d.ts` files of the libraries it uses. |
| `global` | The global form only, as with `--per-library` alone: `android!<library>.d.ts` per library, and `android.d.ts` referencing them all. |
| `moduleGlobalCompat` | The modules, plus the global aliases over them, the compatibility layer, as with `--ns-native-modules` alone: `global!<library>.d.ts` (which references its `ns!` file) per library and `globals.d.ts` referencing them all. The global form's file names reference those aliases: `android!<library>.d.ts` references `global!<library>.d.ts`, and `android.d.ts` references `globals.d.ts`. A project that references the global form's files then gets the modules as well, so it can move to them one file at a time. |

Each build first removes the typings an earlier build wrote, in any form.

## One file per library
`--per-library` writes `android!<library>.d.ts` for each input instead of `android.d.ts`, named after the jar or aar without its version, so that a project's references keep working across upgrades.

With `--ns-native-modules` it writes `ns!<library>.d.ts` and `global!<library>.d.ts` instead of a pair per package. Each holds a `declare module "ns:native/android/<package>"` block for every package the library has classes in. A package split across libraries, as AndroidX often does, gets a block in each of their files, and TypeScript merges them into one module.

## AndroidX specifics

You can find the **jar** files for AndroidX 1.0.0 in [the current repository](libs/androidx/1.0.0)
As androidx needs the base android jar file to create its typings you need to pass the android.jar file as a **super** parameter to the generator. To avoid having typings for every different API level you can reuse typings built with API level 17 for all API levels until 23. It's quite easy to test this:

1. Run the typings generator for androidx passing **android-17/android.jar** as a super jar
2. Add `/// <reference path="android-17.d.ts"/>` at the top of the generated typings file where android-17.d.ts is the typings file of the android API level 17
3. Run `tsc` passing the generated typings file and there shouldn't be errors
4. Now start replacing the reference file with the files from other API level while the `tsc` execution completes with no error
5. If there's an error this means that you need to generate the android support typings with the same android API level super jar

By repeating the steps above we've found that:

- AndroidX 17 typings(built with super jar from android API 17) can be reused until android API 22
- AndroidX 23 typings(built with super jar from android API 23) can be reused until android API 25
- AndroidX 26 typings(built with super jar from android API 26) can be reused for API 26 and 27

The corresponding typings files can be found in the [tns-platform-declarations](https://github.com/NativeScript/NativeScript/tree/master/tns-platform-declarations) package. The repo's [Makefile](Makefile) can be used as a reference for creating these typings files

// The published platform typings are global namespaces; these expose the packages the Kotlin
// fixture's ns:native module imports as modules of the same names.
declare module "ns:native/android/java.lang" {
    export = java.lang;
}
declare module "ns:native/android/java.util" {
    export = java.util;
}

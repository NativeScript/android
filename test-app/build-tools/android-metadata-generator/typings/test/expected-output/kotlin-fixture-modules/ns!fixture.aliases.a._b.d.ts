/* eslint-disable */
/// <reference path="./android-declarations.d.ts" />

declare module "ns:native/android/fixture.aliases.a._b" {
	import * as ns_fixture_aliases_a_$_b from "ns:native/android/fixture.aliases.a._b";
	import * as ns_java_lang from "ns:native/android/java.lang";
	export class Right {
		public static class: ns_java_lang.Class<ns_fixture_aliases_a_$_b.Right>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
	}
}

declare module "ns:native" {
	interface NativeModules {
		"ns:native/android/fixture.aliases.a._b": typeof import("ns:native/android/fixture.aliases.a._b");
	}
}


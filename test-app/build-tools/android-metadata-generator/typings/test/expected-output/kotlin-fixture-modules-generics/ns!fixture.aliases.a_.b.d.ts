/* eslint-disable */
/// <reference path="./android-declarations.d.ts" />

declare module "ns:native/android/fixture.aliases.a_.b" {
	import * as ns_fixture_aliases_a$__b from "ns:native/android/fixture.aliases.a_.b";
	import * as ns_java_lang from "ns:native/android/java.lang";
	export class Left {
		public static class: ns_java_lang.Class<ns_fixture_aliases_a$__b.Left>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
	}
}

declare module "ns:native" {
	interface NativeModules {
		"ns:native/android/fixture.aliases.a_.b": typeof import("ns:native/android/fixture.aliases.a_.b");
	}
}


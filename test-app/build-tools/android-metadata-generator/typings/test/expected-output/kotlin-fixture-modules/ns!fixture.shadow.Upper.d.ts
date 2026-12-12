/* eslint-disable */
/// <reference path="./ns!Upper.pkg.d.ts" />
/// <reference path="./android-declarations.d.ts" />

declare module "ns:native/android/fixture.shadow.Upper" {
	import * as ns_Upper_pkg from "ns:native/android/Upper.pkg";
	import * as ns_fixture_shadow_Upper from "ns:native/android/fixture.shadow.Upper";
	import * as ns_java_lang from "ns:native/android/java.lang";
	export class Badge {
		public static class: ns_java_lang.Class<ns_fixture_shadow_Upper.Badge>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
		public widget(): ns_Upper_pkg.Widget;
	}
}

declare module "ns:native" {
	interface NativeModules {
		"ns:native/android/fixture.shadow.Upper": typeof import("ns:native/android/fixture.shadow.Upper");
	}
}


/* eslint-disable */
/// <reference path="./android-declarations.d.ts" />

declare module "ns:native/android/Upper.pkg" {
	import * as ns_Upper_pkg from "ns:native/android/Upper.pkg";
	import * as ns_java_lang from "ns:native/android/java.lang";
	export class Widget {
		public static class: ns_java_lang.Class<ns_Upper_pkg.Widget>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
	}
}

declare module "ns:native" {
	interface NativeModules {
		"ns:native/android/Upper.pkg": typeof import("ns:native/android/Upper.pkg");
	}
}


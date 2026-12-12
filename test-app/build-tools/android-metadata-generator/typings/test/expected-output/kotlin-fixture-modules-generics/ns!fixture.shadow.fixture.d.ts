/* eslint-disable */
/// <reference path="./ns!Upper.pkg.d.ts" />
/// <reference path="./ns!fixture.d.ts" />
/// <reference path="./android-declarations.d.ts" />

declare module "ns:native/android/fixture.shadow.fixture" {
	import * as ns_Upper_pkg from "ns:native/android/Upper.pkg";
	import * as ns_fixture from "ns:native/android/fixture";
	import * as ns_fixture_shadow_fixture from "ns:native/android/fixture.shadow.fixture";
	import * as ns_java_lang from "ns:native/android/java.lang";
	export class Echo extends ns_fixture.Copyable<ns_fixture_shadow_fixture.Echo> {
		public static class: ns_java_lang.Class<ns_fixture_shadow_fixture.Echo>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
		public copyOf(): ns_fixture_shadow_fixture.Echo;
		public widget(): ns_Upper_pkg.Widget;
		public copyOf(): ns_fixture_shadow_fixture.Echo | null;
	}
	const Ellipse$base: Omit<typeof ns_fixture.Shape, "Builder"> & (abstract new (...args: any[]) => ns_fixture.Shape);
	export class Ellipse extends Ellipse$base {
		public static class: ns_java_lang.Class<ns_fixture_shadow_fixture.Ellipse>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
	}
	export namespace Ellipse {
		export class Builder {
			public static class: ns_java_lang.Class<ns_fixture_shadow_fixture.Ellipse.Builder>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
		}
	}
}

declare module "ns:native" {
	interface NativeModules {
		"ns:native/android/fixture.shadow.fixture": typeof import("ns:native/android/fixture.shadow.fixture");
	}
}


/* eslint-disable */
// fixture-b.jar
/// <reference path="./ns!fixture-a.d.ts" />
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

declare module "ns:native/android/fixture" {
	import * as ns_Upper_pkg from "ns:native/android/Upper.pkg";
	import * as ns_fixture from "ns:native/android/fixture";
	import * as ns_fixture_aliases_a_$_b from "ns:native/android/fixture.aliases.a._b";
	import * as ns_fixture_aliases_a$__b from "ns:native/android/fixture.aliases.a_.b";
	import * as ns_java_lang from "ns:native/android/java.lang";
	export class Limits {
		public static class: ns_java_lang.Class<ns_fixture.Limits>;
		public static INSTANCE: ns_fixture.Limits;
		public static readonly MAX_COUNT = 42;
		public static readonly NEGATIVE = -7;
		public static readonly SAFE_LONG = 9007199254740991;
		/** Constant value: 9223372036854775807 */
		public static BIG_LONG: number;
		public static readonly RATIO = 0.10000000149011612;
		/** Constant value: NaN */
		public static NOT_A_NUMBER: number;
		public static readonly INITIAL = "x";
		public static readonly QUOTE = "\"";
		public static readonly ENABLED = true;
		public static readonly GREETING = "say \"hi\"\n\\ */ done";
	}
	export class MediaKind {
		public static class: ns_java_lang.Class<ns_fixture.MediaKind>;
		public getValue(): string;
	}
	export namespace MediaKind {
		export class Companion {
			public static class: ns_java_lang.Class<ns_fixture.MediaKind.Companion>;
			public parse(value: string): ns_fixture.MediaKind | null;
			public static parse(value: string): ns_fixture.MediaKind | null;
			/** @deprecated */
			public "-deprecated_parse"(value: string): ns_fixture.MediaKind | null;
			/** @deprecated */
			public static "-deprecated_parse"(value: string): ns_fixture.MediaKind | null;
		}
	}
	export class Notice extends ns_fixture.Shape {
		public static class: ns_java_lang.Class<ns_fixture.Notice>;
		public constructor();
		public constructor(text: string);
		public constructor(options: import("ns:interop").NativeOptions);
	}
	export class Outcome<T>  extends ns_java_lang.Object {
		public static class: ns_java_lang.Class<ns_fixture.Outcome<any>>;
		public static "valueOrNull-impl"(param0: any): any;
		public static "toString-impl"(param0: any): string;
		public toString(): string;
		public static "hashCode-impl"(param0: any): number;
		public hashCode(): number;
		public static "equals-impl"(param0: any, other: any): boolean;
		public equals(other: any): boolean;
		public static "constructor-impl"(holder: any): any;
		public static "equals-impl0"(p1: any, p2: any): boolean;
	}
	export class Outer {
		public static class: ns_java_lang.Class<ns_fixture.Outer>;
		public constructor();
	}
	export namespace Outer {
		export class After {
			public static class: ns_java_lang.Class<ns_fixture.Outer.After>;
			public constructor();
		}
	}
	export class Overloads {
		public static class: ns_java_lang.Class<ns_fixture.Overloads>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
	}
	export namespace Overloads {
		export class Handler extends ns_fixture.Overloads.Listener {
			public static class: ns_java_lang.Class<ns_fixture.Overloads.Handler>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public onEvent(tag: string, id: number): void;
			public onLegacy(tag: string): void;
			/** @deprecated */
			public onCurrent(tag: string): void;
		}
		export abstract class Labeler extends ns_fixture.Overloads.Named {
			public static class: ns_java_lang.Class<ns_fixture.Overloads.Labeler>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public label(text: string, index: number): void;
		}
		export class Listener {
			public static class: ns_java_lang.Class<ns_fixture.Overloads.Listener>;
			/**
			 * Constructs a new instance of the fixture.Overloads$Listener interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
			 */
			public constructor(implementation: {
				onEvent(param0: string, param1: number): void;
				onLegacy(param0: string): void;
				onCurrent(param0: string): void;
			});
			public constructor();
			public onEvent(param0: string, param1: number): void;
			/** @deprecated */
			public onLegacy(param0: string): void;
			public onCurrent(param0: string): void;
		}
		export class Named {
			public static class: ns_java_lang.Class<ns_fixture.Overloads.Named>;
			/**
			 * Constructs a new instance of the fixture.Overloads$Named interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
			 */
			public constructor(implementation: {
				label?(text: string, index: number): void;
			});
			public constructor();
			public label(text: string, index: number): void;
		}
		export class Sizes {
			public static class: ns_java_lang.Class<ns_fixture.Overloads.Sizes>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public resize(width: number): void;
		}
	}
	export class PackageAliases {
		public static class: ns_java_lang.Class<ns_fixture.PackageAliases>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
		public static take(left: ns_fixture_aliases_a$__b.Left, right: ns_fixture_aliases_a_$_b.Right): void;
		public static widget(): ns_Upper_pkg.Widget;
	}
	export class Panel extends ns_fixture.PanelCallback {
		public static class: ns_java_lang.Class<ns_fixture.Panel>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
		public createPanel(featureId: number): string;
	}
	export class PanelCallback {
		public static class: ns_java_lang.Class<ns_fixture.PanelCallback>;
		/**
		 * Constructs a new instance of the fixture.PanelCallback interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			createPanel(param0: number): string | null;
		});
		public constructor();
		public createPanel(param0: number): string | null;
	}
	export class Ranker<T>  extends ns_java_lang.Object {
		public static class: ns_java_lang.Class<ns_fixture.Ranker<any>>;
		/**
		 * Constructs a new instance of the fixture.Ranker<any> interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			rank(param0: T): number;
			rank(value: T, weight: number): number;
			reversed?(): ns_fixture.Ranker<T>;
			equals?(param0: any): boolean;
			hashCode?(): number;
			toString?(): string;
		});
		public constructor();
		public rank(param0: T): number;
		public rank(value: T, weight: number): number;
		public reversed(): ns_fixture.Ranker<T>;
		public static constant(rank: number): ns_fixture.Ranker<any>;
		public equals(param0: any): boolean;
		public hashCode(): number;
		public toString(): string;
	}
	export class ScoredRanker<T>  extends ns_fixture.Ranker<any> {
		public static class: ns_java_lang.Class<ns_fixture.ScoredRanker<any>>;
		/**
		 * Constructs a new instance of the fixture.ScoredRanker<any> interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			score(param0: any): number;
			rank(param0: any): number;
			rank(value: any, weight: number): number;
			reversed?(): ns_fixture.Ranker<any>;
			equals?(param0: any): boolean;
			hashCode?(): number;
			toString?(): string;
		});
		public constructor();
		public score(param0: any): number;
		public rank(param0: any): number;
		public rank(value: any, weight: number): number;
		public reversed(): ns_fixture.Ranker<any>;
		public static constant(rank: number): ns_fixture.Ranker<any>;
		public equals(param0: any): boolean;
		public hashCode(): number;
		public toString(): string;
	}
	export class Session {
		public static class: ns_java_lang.Class<ns_fixture.Session>;
		/**
		 * Constructs a new instance of the fixture.Session interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			close(): void;
		});
		public constructor();
		public close(): void;
	}
	export namespace Session {
		export class Key {
			public static class: ns_java_lang.Class<ns_fixture.Session.Key>;
		}
	}
	export class Settings {
		public static class: ns_java_lang.Class<ns_fixture.Settings>;
		public label: string;
		public constructor();
		public getIdleCallback(): ns_java_lang.Runnable | null;
		public setIdleCallback(idleCallback: ns_java_lang.Runnable | null): void;
		public getLabel(): string;
		public setLabel(label: string): void;
	}
	export class Shape {
		public static class: ns_java_lang.Class<ns_fixture.Shape>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
	}
	export namespace Shape {
		export class Builder {
			public static class: ns_java_lang.Class<ns_fixture.Shape.Builder>;
			public constructor();
			public corners(count: number): ns_fixture.Shape.Builder;
		}
	}
	export class Shelf {
		public static class: ns_java_lang.Class<ns_fixture.Shelf>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
		public badges(counts: import("ns:interop/android").JavaArray<number>): import("ns:interop/android").JavaArray<ns_fixture.Badge>;
	}
	export class Source {
		public static class: ns_java_lang.Class<ns_fixture.Source>;
		/**
		 * Constructs a new instance of the fixture.Source interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			get(): any;
			name(): string;
		});
		public constructor();
		public get(): any;
		public name(): string;
	}
	export class StrictRanker<T>  extends ns_fixture.Ranker<any> {
		public static class: ns_java_lang.Class<ns_fixture.StrictRanker<any>>;
		/**
		 * Constructs a new instance of the fixture.StrictRanker<any> interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			reversed(): ns_fixture.Ranker<any>;
			rank(param0: any): number;
			rank(value: any, weight: number): number;
			equals?(param0: any): boolean;
			hashCode?(): number;
			toString?(): string;
		});
		public constructor();
		public reversed(): ns_fixture.Ranker<any>;
		public rank(param0: any): number;
		public rank(value: any, weight: number): number;
		public static constant(rank: number): ns_fixture.Ranker<any>;
		public equals(param0: any): boolean;
		public hashCode(): number;
		public toString(): string;
	}
	export class Text {
		public static class: ns_java_lang.Class<ns_fixture.Text>;
		public static INSTANCE: ns_fixture.Text;
		public shout(receiver: string, times: number): string;
		public tagged(receiver: string, label: string | null): string;
	}
	export class TimedSession extends ns_fixture.Session {
		public static class: ns_java_lang.Class<ns_fixture.TimedSession>;
		/**
		 * Constructs a new instance of the fixture.TimedSession interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			timeout(): number;
			close(): void;
		});
		public constructor();
		public timeout(): number;
		public close(): void;
	}
	export class Window {
		public static class: ns_java_lang.Class<ns_fixture.Window>;
		public constructor();
		public enable(scrim: number, label: string): string;
	}
}

declare module "ns:native/android/fixture.aliases.a._b" {
	import * as ns_fixture_aliases_a_$_b from "ns:native/android/fixture.aliases.a._b";
	import * as ns_java_lang from "ns:native/android/java.lang";
	export class Right {
		public static class: ns_java_lang.Class<ns_fixture_aliases_a_$_b.Right>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
	}
}

declare module "ns:native/android/fixture.aliases.a_.b" {
	import * as ns_fixture_aliases_a$__b from "ns:native/android/fixture.aliases.a_.b";
	import * as ns_java_lang from "ns:native/android/java.lang";
	export class Left {
		public static class: ns_java_lang.Class<ns_fixture_aliases_a$__b.Left>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
	}
}

declare module "ns:native/android/fixture.shadow" {
	import * as ns_Upper_pkg from "ns:native/android/Upper.pkg";
	import * as ns_fixture from "ns:native/android/fixture";
	import * as ns_fixture_shadow from "ns:native/android/fixture.shadow";
	import * as ns_java_lang from "ns:native/android/java.lang";
	export class Holder {
		public static class: ns_java_lang.Class<ns_fixture_shadow.Holder>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
	}
	export namespace Holder {
		export class Upper {
			public static class: ns_java_lang.Class<ns_fixture_shadow.Holder.Upper>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public widget(): ns_Upper_pkg.Widget;
		}
	}
	export class Sibling {
		public static class: ns_java_lang.Class<ns_fixture_shadow.Sibling>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
		public widget(): ns_Upper_pkg.Widget;
		public outer(): ns_fixture.JavaOuter;
	}
}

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
		public copyOf(): any;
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
		"ns:native/android/Upper.pkg": typeof import("ns:native/android/Upper.pkg");
		"ns:native/android/fixture": typeof import("ns:native/android/fixture");
		"ns:native/android/fixture.aliases.a._b": typeof import("ns:native/android/fixture.aliases.a._b");
		"ns:native/android/fixture.aliases.a_.b": typeof import("ns:native/android/fixture.aliases.a_.b");
		"ns:native/android/fixture.shadow": typeof import("ns:native/android/fixture.shadow");
		"ns:native/android/fixture.shadow.Upper": typeof import("ns:native/android/fixture.shadow.Upper");
		"ns:native/android/fixture.shadow.fixture": typeof import("ns:native/android/fixture.shadow.fixture");
	}
}


/* eslint-disable */
// fixture-a.jar
/// <reference path="./ns!fixture-b.d.ts" />
/// <reference path="./android-declarations.d.ts" />

declare module "ns:native/android/fixture" {
	import * as ns_fixture from "ns:native/android/fixture";
	import * as ns_java_lang from "ns:native/android/java.lang";
	import * as ns_java_util from "ns:native/android/java.util";
	export class Account extends ns_fixture.Document {
		public static class: ns_java_lang.Class<ns_fixture.Account>;
		public constructor(id: string);
	}
	export namespace Account {
		export class Builder extends ns_fixture.Document.Builder {
			public static class: ns_java_lang.Class<ns_fixture.Account.Builder>;
			public constructor(id: string);
			public constructor(options: import("ns:interop").NativeOptions);
		}
	}
	export class AlertPanel extends ns_fixture.Panel {
		public static class: ns_java_lang.Class<ns_fixture.AlertPanel>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
		public createPanel(param0: number): string | null;
		public createPanel(featureId: number): string;
	}
	export class Badge {
		public static class: ns_java_lang.Class<ns_fixture.Badge>;
		public constructor(label: string);
		public constructor(label: string, count: number);
		public constructor(options: import("ns:interop").NativeOptions);
	}
	export class Bounded<E>  extends ns_java_lang.Object {
		public static class: ns_java_lang.Class<ns_fixture.Bounded<any>>;
		public constructor(error: E);
		public getError(): E;
	}
	export class Box<T>  extends ns_java_lang.Object {
		public static class: ns_java_lang.Class<ns_fixture.Box<any>>;
		public constructor(value: T);
		public getValue(): T;
		public narrow(value: any): any;
		public other(value: any): any;
	}
	export class Cache {
		public static class: ns_java_lang.Class<ns_fixture.Cache>;
		public constructor();
	}
	export namespace Cache {
		export class Editor {
			public static class: ns_java_lang.Class<ns_fixture.Cache.Editor>;
			public constructor(outer: ns_fixture.Cache, key: string, note: string | null);
			public getKey(): string;
			public getNote(): string | null;
			public commit(): boolean;
		}
	}
	export class Callbacks {
		public static class: ns_java_lang.Class<ns_fixture.Callbacks>;
		public constructor();
		public register(callback: any): void;
		public handlers(): ns_java_util.Map<string,any>;
	}
	const Circle$base: Omit<typeof ns_fixture.Shape, "Builder"> & (abstract new (...args: any[]) => ns_fixture.Shape);
	export class Circle extends Circle$base {
		public static class: ns_java_lang.Class<ns_fixture.Circle>;
		public constructor();
	}
	export namespace Circle {
		export class Builder {
			public static class: ns_java_lang.Class<ns_fixture.Circle.Builder>;
			public constructor();
			public radius(value: number): ns_fixture.Circle.Builder;
		}
	}
	export class Converter {
		public static class: ns_java_lang.Class<ns_fixture.Converter>;
		/**
		 * Constructs a new instance of the fixture.Converter interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			convert(param0: any, param1: ns_java_lang.Class<any>): any;
		});
		public constructor();
		public convert(param0: any, param1: ns_java_lang.Class<any>): any;
	}
	export class Copyable<T>  extends ns_java_lang.Object {
		public static class: ns_java_lang.Class<ns_fixture.Copyable<any>>;
		/**
		 * Constructs a new instance of the fixture.Copyable<any> interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			copyOf(): T | null;
		});
		public constructor();
		public copyOf(): T | null;
	}
	export class Describers {
		public static class: ns_java_lang.Class<ns_fixture.Describers>;
		public constructor();
	}
	export namespace Describers {
		export abstract class BaseDescriber extends ns_fixture.Describers.ListDescriber {
			public static class: ns_java_lang.Class<ns_fixture.Describers.BaseDescriber>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public describe(param0: number): string;
		}
		export class DayDescriber extends ns_fixture.Describers.BaseDescriber {
			public static class: ns_java_lang.Class<ns_fixture.Describers.DayDescriber>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public describe(position: number): string | null;
			public describe(param0: number): string;
		}
		export class Describer {
			public static class: ns_java_lang.Class<ns_fixture.Describers.Describer>;
			/**
			 * Constructs a new instance of the fixture.Describers$Describer interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
			 */
			public constructor(implementation: {
				describe(param0: number): string;
			});
			public constructor();
			public describe(param0: number): string;
		}
		export class ListDescriber extends ns_fixture.Describers.Describer {
			public static class: ns_java_lang.Class<ns_fixture.Describers.ListDescriber>;
			/**
			 * Constructs a new instance of the fixture.Describers$ListDescriber interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
			 */
			public constructor(implementation: {
				describe(param0: number): string;
			});
			public constructor();
			public describe(param0: number): string;
		}
	}
	export class Document {
		public static class: ns_java_lang.Class<ns_fixture.Document>;
		public constructor(id: string);
		public constructor(options: import("ns:interop").NativeOptions);
	}
	export namespace Document {
		export class Builder {
			public static class: ns_java_lang.Class<ns_fixture.Document.Builder>;
			public constructor(id: string);
			public constructor(options: import("ns:interop").NativeOptions);
		}
	}
	export class ErasedOverride extends ns_fixture.GenericJava {
		public static class: ns_java_lang.Class<ns_fixture.ErasedOverride>;
		public constructor(value: ns_java_lang.Number);
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
		public pick(value: ns_java_lang.Number): ns_java_lang.Number;
	}
	export class Factory {
		public static class: ns_java_lang.Class<ns_fixture.Factory>;
		public constructor();
	}
	export namespace Factory {
		export class Builder {
			public static class: ns_java_lang.Class<ns_fixture.Factory.Builder>;
			public create(): ns_fixture.Factory;
			public static create(): ns_fixture.Factory;
		}
	}
	export class Formatter {
		public static class: ns_java_lang.Class<ns_fixture.Formatter>;
		/**
		 * Constructs a new instance of the fixture.Formatter interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			format(param0: string): string;
			prefix?(): string;
		});
		public constructor();
		public format(param0: string): string;
		public prefix(): string;
	}
	export namespace Formatter {
		export class DefaultImpls {
			public static class: ns_java_lang.Class<ns_fixture.Formatter.DefaultImpls>;
			/** @deprecated */
			public static prefix($this: ns_fixture.Formatter): string;
		}
	}
	export class GenericHierarchy<T>  extends ns_java_lang.Object {
		public static class: ns_java_lang.Class<ns_fixture.GenericHierarchy<any>>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
		public put(value: T): void;
		public put(value: T, count: number): void;
	}
	export namespace GenericHierarchy {
		export class Builder<T>  extends ns_java_lang.Object {
			public static class: ns_java_lang.Class<ns_fixture.GenericHierarchy.Builder<any>>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public add(value: T): ns_fixture.GenericHierarchy.Builder<T>;
			public add(values: import("ns:interop/android").JavaArray<T>): ns_fixture.GenericHierarchy.Builder<T>;
			public build(): ns_fixture.GenericHierarchy<T>;
		}
		export class Lists<E>  extends ns_fixture.GenericHierarchy<ns_java_util.List<any>> {
			public static class: ns_java_lang.Class<ns_fixture.GenericHierarchy.Lists<any>>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public put(value: any): void;
			public put(value: any, count: number): void;
			public put(value: ns_java_util.List<any>, tag: string): void;
		}
		export namespace Lists {
			export class Builder<E>  extends ns_fixture.GenericHierarchy.Builder<any> {
				public static class: ns_java_lang.Class<ns_fixture.GenericHierarchy.Lists.Builder<any>>;
				public constructor();
				public constructor(options: import("ns:interop").ClassOptions);
				public addAll(values: ns_java_lang.Iterable<any>): ns_fixture.GenericHierarchy.Lists.Builder<any>;
			}
		}
	}
	export class GenericJava {
		public static class: ns_java_lang.Class<ns_fixture.GenericJava>;
		public constructor(value: ns_java_lang.Number);
		public constructor(options: import("ns:interop").NativeOptions);
		public pick(value: ns_java_lang.Number): ns_java_lang.Number;
		public static copy(destination: ns_java_util.List<any>, source: ns_java_util.List<any>, skipped: ns_java_util.List<any>): number;
	}
	export class GenericStatics {
		public static class: ns_java_lang.Class<ns_fixture.GenericStatics>;
		public static INSTANCE: ns_fixture.GenericStatics;
		public static pair(first: any, second: any): ns_java_util.List<any>;
	}
	export class Generics {
		public static class: ns_java_lang.Class<ns_fixture.Generics>;
		public constructor();
		public identity(value: any): any;
		public widest(values: ns_java_util.List<any>): ns_java_lang.Number;
		public larger(a: ns_java_lang.Comparable<any>, b: ns_java_lang.Comparable<any>): ns_java_lang.Comparable<any>;
		public widen(value: any): any;
		public firstOrNull(values: ns_java_util.List<any>): any;
	}
	export class Greeting extends ns_fixture.Source {
		public static class: ns_java_lang.Class<ns_fixture.Greeting>;
		/**
		 * Constructs a new instance of the fixture.Greeting interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			get?(): string;
			get?(): any;
			name(): string;
		});
		public constructor();
		public get(): string;
		public get(): any;
		public name(): string;
	}
	export class Interceptor {
		public static class: ns_java_lang.Class<ns_fixture.Interceptor>;
		/**
		 * Constructs a new instance of the fixture.Interceptor interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			intercept(param0: string): string;
		});
		public constructor();
		public intercept(param0: string): string;
	}
	export namespace Interceptor {
		export class Companion {
			public static class: ns_java_lang.Class<ns_fixture.Interceptor.Companion>;
			public getNONE(): ns_fixture.Interceptor;
			public static getNONE(): ns_fixture.Interceptor;
		}
	}
	export class InternalCompanion {
		public static class: ns_java_lang.Class<ns_fixture.InternalCompanion>;
		public static readonly CONST = 3;
		public static shared: string;
		public constructor();
	}
	export class InternalObject {
		public static class: ns_java_lang.Class<ns_fixture.InternalObject>;
		public static INSTANCE: ns_fixture.InternalObject;
		public static readonly OPEN = 4;
	}
	export class Internals {
		public static class: ns_java_lang.Class<ns_fixture.Internals>;
		public openField: number;
		public openLate: string;
		public static readonly OPEN_CONST = 1;
		public static openShared: string;
		public getId(): number;
		public constructor();
		public visible(): number;
		public getCounter(): number;
		public getOpenLate(): string;
		public setOpenLate(openLate: string): void;
		public getNarrowedLate(): string;
	}
	export namespace Internals {
		export class Companion {
			public static class: ns_java_lang.Class<ns_fixture.Internals.Companion>;
		}
	}
	export class JavaOuter {
		public static class: ns_java_lang.Class<ns_fixture.JavaOuter>;
		public constructor();
		public constructor(options: import("ns:interop").ClassOptions);
		public static describe(size: number, count: number, ratio: number, label: string): string;
		public format(size: number, count: number, ratio: number, label: string): string;
	}
	export namespace JavaOuter {
		export class Inner {
			public static class: ns_java_lang.Class<ns_fixture.JavaOuter.Inner>;
			public constructor(outer: ns_fixture.JavaOuter, items: ns_java_util.List<string>, size: number);
			public constructor(outer: ns_fixture.JavaOuter, count: number);
			public constructor(options: import("ns:interop").NativeOptions);
		}
	}
	export class KindClash {
		public static class: ns_java_lang.Class<ns_fixture.KindClash>;
		public constructor();
	}
	export namespace KindClash {
		export class CountBase {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.CountBase>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public count(): number;
		}
		export class CountField extends ns_fixture.KindClash.CountBase {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.CountField>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			/** count: string - rendered as any: a supertype declares count() as a method. */
			public count: any;
		}
		export class LabelBase {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.LabelBase>;
			public label: string;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
		}
		export class LabelMethods extends ns_fixture.KindClash.LabelBase {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.LabelMethods>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			/** label(): string; label(index: number): string - rendered as any: a supertype declares label as a field. */
			public label: any;
		}
		export class Level1 {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.Level1>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public code(): string;
		}
		export class Level2 extends ns_fixture.KindClash.Level1 {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.Level2>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			/** code: string - rendered as any: a supertype declares code() as a method. */
			public code: any;
		}
		export class Level3 extends ns_fixture.KindClash.Level2 {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.Level3>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			/** code(): string; code(radix: number): string - rendered as any: a supertype declares code as a field. */
			public code: any;
		}
		export class SizeBase {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.SizeBase>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public size(): number;
		}
		export class SizeLeaf extends ns_fixture.KindClash.SizeBase {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.SizeLeaf>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public size(): number;
		}
		export class TitleHolder {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.TitleHolder>;
			public title: string;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
		}
		export class Titled {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.Titled>;
			/**
			 * Constructs a new instance of the fixture.KindClash$Titled interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
			 */
			public constructor(implementation: {
				title(): string;
			});
			public constructor();
			public title(): string;
		}
		export abstract class TitledBase extends ns_fixture.KindClash.Titled {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.TitledBase>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			public title(): string;
		}
		export abstract class TitledField extends ns_fixture.KindClash.TitledBase {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.TitledField>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			/** title: string; title(): string - rendered as any: a supertype declares title() as a method. */
			public title: any;
		}
		export abstract class TitledHolder extends ns_fixture.KindClash.TitleHolder implements ns_fixture.KindClash.Titled {
			public static class: ns_java_lang.Class<ns_fixture.KindClash.TitledHolder>;
			public constructor();
			public constructor(options: import("ns:interop").ClassOptions);
			/** title(): string - rendered as any: a supertype declares title as a field. */
			public title: any;
		}
	}
}

declare module "ns:native" {
	interface NativeModules {
		"ns:native/android/fixture": typeof import("ns:native/android/fixture");
	}
}


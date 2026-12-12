/* eslint-disable */

/// <reference path="android-declarations.d.ts"/>

declare namespace Upper {
	export namespace pkg {
		export class Widget {
			public static class: java.lang.Class<Upper.pkg.Widget>;
			public constructor();
		}
	}
}

declare namespace fixture {
	export class Account extends fixture.Document {
		public static class: java.lang.Class<fixture.Account>;
		public constructor(id: string);
	}
	export namespace Account {
		export class Builder extends fixture.Document.Builder {
			public static class: java.lang.Class<fixture.Account.Builder>;
			public constructor(id: string);
		}
	}
}

declare namespace fixture {
	export class AlertPanel extends fixture.Panel {
		public static class: java.lang.Class<fixture.AlertPanel>;
		public constructor();
		public createPanel(param0: number): string | null;
		public createPanel(featureId: number): string;
	}
}

declare namespace fixture {
	export class Badge {
		public static class: java.lang.Class<fixture.Badge>;
		public constructor(label: string);
		public constructor(label: string, count: number);
	}
}

declare namespace fixture {
	export class Bounded<E>  extends java.lang.Object {
		public static class: java.lang.Class<fixture.Bounded<any>>;
		public constructor(error: E);
		public getError(): E;
	}
}

declare namespace fixture {
	export class Box<T>  extends java.lang.Object {
		public static class: java.lang.Class<fixture.Box<any>>;
		public constructor(value: T);
		public getValue(): T;
		public narrow<R extends T>(value: R): R;
		public other<T>(value: T): T;
	}
}

declare namespace fixture {
	export class Cache {
		public static class: java.lang.Class<fixture.Cache>;
		public constructor();
	}
	export namespace Cache {
		export class Editor {
			public static class: java.lang.Class<fixture.Cache.Editor>;
			public constructor(outer: fixture.Cache, key: string, note: string | null);
			public getKey(): string;
			public getNote(): string | null;
			public commit(): boolean;
		}
	}
}

declare namespace fixture {
	export class Callbacks {
		public static class: java.lang.Class<fixture.Callbacks>;
		public constructor();
		public register(callback: any): void;
		public handlers(): java.util.Map<string,any>;
	}
}

declare namespace fixture {
	const Circle$base: Omit<typeof fixture.Shape, "Builder"> & (abstract new (...args: any[]) => fixture.Shape);
	export class Circle extends Circle$base {
		public static class: java.lang.Class<fixture.Circle>;
		public constructor();
	}
	export namespace Circle {
		export class Builder {
			public static class: java.lang.Class<fixture.Circle.Builder>;
			public constructor();
			public radius(value: number): fixture.Circle.Builder;
		}
	}
}

declare namespace fixture {
	export class Converter {
		public static class: java.lang.Class<fixture.Converter>;
		/**
		 * Constructs a new instance of the fixture.Converter interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			convert<T>(param0: any, param1: java.lang.Class<T>): T;
		});
		public constructor();
		public convert<T>(param0: any, param1: java.lang.Class<T>): T;
	}
}

declare namespace fixture {
	export class Copyable<T>  extends java.lang.Object {
		public static class: java.lang.Class<fixture.Copyable<any>>;
		/**
		 * Constructs a new instance of the fixture.Copyable<any> interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			copyOf(): T | null;
		});
		public constructor();
		public copyOf(): T | null;
	}
}

declare namespace fixture {
	export class Describers {
		public static class: java.lang.Class<fixture.Describers>;
		public constructor();
	}
	export namespace Describers {
		export abstract class BaseDescriber extends fixture.Describers.ListDescriber {
			public static class: java.lang.Class<fixture.Describers.BaseDescriber>;
			public constructor();
			public describe(param0: number): string;
		}
		export class DayDescriber extends fixture.Describers.BaseDescriber {
			public static class: java.lang.Class<fixture.Describers.DayDescriber>;
			public constructor();
			public describe(position: number): string | null;
			public describe(param0: number): string;
		}
		export class Describer {
			public static class: java.lang.Class<fixture.Describers.Describer>;
			/**
			 * Constructs a new instance of the fixture.Describers$Describer interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
			 */
			public constructor(implementation: {
				describe(param0: number): string;
			});
			public constructor();
			public describe(param0: number): string;
		}
		export class ListDescriber extends fixture.Describers.Describer {
			public static class: java.lang.Class<fixture.Describers.ListDescriber>;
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
}

declare namespace fixture {
	export class Document {
		public static class: java.lang.Class<fixture.Document>;
		public constructor(id: string);
	}
	export namespace Document {
		export class Builder {
			public static class: java.lang.Class<fixture.Document.Builder>;
			public constructor(id: string);
		}
	}
}

declare namespace fixture {
	export class ErasedOverride extends fixture.GenericJava {
		public static class: java.lang.Class<fixture.ErasedOverride>;
		public constructor(value: java.lang.Number);
		public constructor();
		public pick(value: java.lang.Number): java.lang.Number;
		public pick<T extends java.lang.Number>(value: T): T;
	}
}

declare namespace fixture {
	export class Factory {
		public static class: java.lang.Class<fixture.Factory>;
		public constructor();
	}
	export namespace Factory {
		export class Builder {
			public static class: java.lang.Class<fixture.Factory.Builder>;
			public create(): fixture.Factory;
			public static create(): fixture.Factory;
		}
	}
}

declare namespace fixture {
	export class Formatter {
		public static class: java.lang.Class<fixture.Formatter>;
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
			public static class: java.lang.Class<fixture.Formatter.DefaultImpls>;
			/** @deprecated */
			public static prefix($this: fixture.Formatter): string;
		}
	}
}

declare namespace fixture {
	export class GenericHierarchy<T>  extends java.lang.Object {
		public static class: java.lang.Class<fixture.GenericHierarchy<any>>;
		public constructor();
		public put(value: T): void;
		public put(value: T, count: number): void;
	}
	export namespace GenericHierarchy {
		export class Builder<T>  extends java.lang.Object {
			public static class: java.lang.Class<fixture.GenericHierarchy.Builder<any>>;
			public constructor();
			public add(value: T): fixture.GenericHierarchy.Builder<T>;
			public add(values: androidNative.Array<T>): fixture.GenericHierarchy.Builder<T>;
			public build(): fixture.GenericHierarchy<T>;
		}
		const Lists$base: Omit<typeof fixture.GenericHierarchy<any>, "Builder"> & (abstract new <E>(...args: any[]) => fixture.GenericHierarchy<java.util.List<E>>);
		export class Lists<E>  extends Lists$base<E> {
			public static class: java.lang.Class<fixture.GenericHierarchy.Lists<any>>;
			public constructor();
			public put(value: java.util.List<E>): void;
			public put(value: java.util.List<E>, count: number): void;
			public put(value: java.util.List<E>, tag: string): void;
		}
		export namespace Lists {
			export class Builder<E>  extends fixture.GenericHierarchy.Builder<E> {
				public static class: java.lang.Class<fixture.GenericHierarchy.Lists.Builder<any>>;
				public constructor();
				public addAll(values: java.lang.Iterable<E>): fixture.GenericHierarchy.Lists.Builder<E>;
			}
		}
	}
}

declare namespace fixture {
	export class GenericJava {
		public static class: java.lang.Class<fixture.GenericJava>;
		public constructor(value: java.lang.Number);
		public pick<T extends java.lang.Number>(value: T): T;
		public static copy<T>(destination: java.util.List<T>, source: java.util.List<T>, skipped: java.util.List<any>): number;
	}
}

declare namespace fixture {
	export class GenericStatics {
		public static class: java.lang.Class<fixture.GenericStatics>;
		public static INSTANCE: fixture.GenericStatics;
		public static pair<T>(first: T, second: T): java.util.List<T>;
	}
}

declare namespace fixture {
	export class Generics {
		public static class: java.lang.Class<fixture.Generics>;
		public constructor();
		public identity<T>(value: T): T;
		public widest<T extends java.lang.Number>(values: java.util.List<T>): T;
		public larger<T extends java.lang.Comparable<T>>(a: T, b: T): T;
		public widen<K, V extends K>(value: V): K;
		public firstOrNull<T>(values: java.util.List<T>): T | null;
	}
}

declare namespace fixture {
	export class Greeting extends fixture.Source {
		public static class: java.lang.Class<fixture.Greeting>;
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
}

declare namespace fixture {
	export class Interceptor {
		public static class: java.lang.Class<fixture.Interceptor>;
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
			public static class: java.lang.Class<fixture.Interceptor.Companion>;
			public getNONE(): fixture.Interceptor;
			public static getNONE(): fixture.Interceptor;
		}
	}
}

declare namespace fixture {
	export class InternalCompanion {
		public static class: java.lang.Class<fixture.InternalCompanion>;
		public static readonly CONST = 3;
		public static shared: string;
		public constructor();
	}
}

declare namespace fixture {
	export class InternalObject {
		public static class: java.lang.Class<fixture.InternalObject>;
		public static INSTANCE: fixture.InternalObject;
		public static readonly OPEN = 4;
	}
}

declare namespace fixture {
	export class Internals {
		public static class: java.lang.Class<fixture.Internals>;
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
			public static class: java.lang.Class<fixture.Internals.Companion>;
		}
	}
}

declare namespace fixture {
	export class JavaOuter {
		public static class: java.lang.Class<fixture.JavaOuter>;
		public constructor();
		public static describe(size: number, count: number, ratio: number, label: string): string;
		public format(size: number, count: number, ratio: number, label: string): string;
	}
	export namespace JavaOuter {
		export class Inner {
			public static class: java.lang.Class<fixture.JavaOuter.Inner>;
			public constructor(outer: fixture.JavaOuter, items: java.util.List<string>, size: number);
			public constructor(outer: fixture.JavaOuter, count: number);
		}
	}
}

declare namespace fixture {
	export class KindClash {
		public static class: java.lang.Class<fixture.KindClash>;
		public constructor();
	}
	export namespace KindClash {
		export class CountBase {
			public static class: java.lang.Class<fixture.KindClash.CountBase>;
			public constructor();
			public count(): number;
		}
		export class CountField extends fixture.KindClash.CountBase {
			public static class: java.lang.Class<fixture.KindClash.CountField>;
			public constructor();
			/** count: string - rendered as any: a supertype declares count() as a method. */
			public count: any;
		}
		export class LabelBase {
			public static class: java.lang.Class<fixture.KindClash.LabelBase>;
			public label: string;
			public constructor();
		}
		export class LabelMethods extends fixture.KindClash.LabelBase {
			public static class: java.lang.Class<fixture.KindClash.LabelMethods>;
			public constructor();
			/** label(): string; label(index: number): string - rendered as any: a supertype declares label as a field. */
			public label: any;
		}
		export class Level1 {
			public static class: java.lang.Class<fixture.KindClash.Level1>;
			public constructor();
			public code(): string;
		}
		export class Level2 extends fixture.KindClash.Level1 {
			public static class: java.lang.Class<fixture.KindClash.Level2>;
			public constructor();
			/** code: string - rendered as any: a supertype declares code() as a method. */
			public code: any;
		}
		export class Level3 extends fixture.KindClash.Level2 {
			public static class: java.lang.Class<fixture.KindClash.Level3>;
			public constructor();
			/** code(): string; code(radix: number): string - rendered as any: a supertype declares code as a field. */
			public code: any;
		}
		export class SizeBase {
			public static class: java.lang.Class<fixture.KindClash.SizeBase>;
			public constructor();
			public size(): number;
		}
		export class SizeLeaf extends fixture.KindClash.SizeBase {
			public static class: java.lang.Class<fixture.KindClash.SizeLeaf>;
			public constructor();
			public size(): number;
		}
		export class TitleHolder {
			public static class: java.lang.Class<fixture.KindClash.TitleHolder>;
			public title: string;
			public constructor();
		}
		export class Titled {
			public static class: java.lang.Class<fixture.KindClash.Titled>;
			/**
			 * Constructs a new instance of the fixture.KindClash$Titled interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
			 */
			public constructor(implementation: {
				title(): string;
			});
			public constructor();
			public title(): string;
		}
		export abstract class TitledBase extends fixture.KindClash.Titled {
			public static class: java.lang.Class<fixture.KindClash.TitledBase>;
			public constructor();
			public title(): string;
		}
		export abstract class TitledField extends fixture.KindClash.TitledBase {
			public static class: java.lang.Class<fixture.KindClash.TitledField>;
			public constructor();
			/** title: string; title(): string - rendered as any: a supertype declares title() as a method. */
			public title: any;
		}
		export abstract class TitledHolder extends fixture.KindClash.TitleHolder implements fixture.KindClash.Titled {
			public static class: java.lang.Class<fixture.KindClash.TitledHolder>;
			public constructor();
			/** title(): string - rendered as any: a supertype declares title as a field. */
			public title: any;
		}
	}
}

declare namespace fixture {
	export class Limits {
		public static class: java.lang.Class<fixture.Limits>;
		public static INSTANCE: fixture.Limits;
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
}

declare namespace fixture {
	export class MediaKind {
		public static class: java.lang.Class<fixture.MediaKind>;
		public getValue(): string;
	}
	export namespace MediaKind {
		export class Companion {
			public static class: java.lang.Class<fixture.MediaKind.Companion>;
			public parse(value: string): fixture.MediaKind | null;
			public static parse(value: string): fixture.MediaKind | null;
			/** @deprecated */
			public "-deprecated_parse"(value: string): fixture.MediaKind | null;
			/** @deprecated */
			public static "-deprecated_parse"(value: string): fixture.MediaKind | null;
		}
	}
}

declare namespace fixture {
	export class Notice extends fixture.Shape {
		public static class: java.lang.Class<fixture.Notice>;
		public constructor();
		public constructor(text: string);
	}
}

declare namespace fixture {
	export class Outcome<T>  extends java.lang.Object {
		public static class: java.lang.Class<fixture.Outcome<any>>;
		public static "valueOrNull-impl"(param0: any): any;
		public static "toString-impl"(param0: any): string;
		public toString(): string;
		public static "hashCode-impl"(param0: any): number;
		public hashCode(): number;
		public static "equals-impl"(param0: any, other: any): boolean;
		public equals(other: any): boolean;
		public static "constructor-impl"<T>(holder: any): any;
		public static "equals-impl0"(p1: any, p2: any): boolean;
	}
}

declare namespace fixture {
	export class Outer {
		public static class: java.lang.Class<fixture.Outer>;
		public constructor();
	}
	export namespace Outer {
		export class After {
			public static class: java.lang.Class<fixture.Outer.After>;
			public constructor();
		}
		export namespace Hidden {
			export class Visible {
				public static class: java.lang.Class<fixture.Outer.Hidden.Visible>;
				public constructor();
				public ping(): number;
			}
		}
	}
}

declare namespace fixture {
	export class Overloads {
		public static class: java.lang.Class<fixture.Overloads>;
		public constructor();
	}
	export namespace Overloads {
		export class Handler extends fixture.Overloads.Listener {
			public static class: java.lang.Class<fixture.Overloads.Handler>;
			public constructor();
			public onEvent(tag: string, id: number): void;
			public onLegacy(tag: string): void;
			/** @deprecated */
			public onCurrent(tag: string): void;
		}
		export abstract class Labeler extends fixture.Overloads.Named {
			public static class: java.lang.Class<fixture.Overloads.Labeler>;
			public constructor();
			public label(text: string, index: number): void;
		}
		export class Listener {
			public static class: java.lang.Class<fixture.Overloads.Listener>;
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
			public static class: java.lang.Class<fixture.Overloads.Named>;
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
			public static class: java.lang.Class<fixture.Overloads.Sizes>;
			public constructor();
			public resize(width: number): void;
		}
	}
}

declare namespace fixture {
	export class PackageAliases {
		public static class: java.lang.Class<fixture.PackageAliases>;
		public constructor();
		public static take(left: fixture.aliases.a_.b.Left, right: fixture.aliases.a._b.Right): void;
		public static widget(): Upper.pkg.Widget;
	}
}

declare namespace fixture {
	export class Panel extends fixture.PanelCallback {
		public static class: java.lang.Class<fixture.Panel>;
		public constructor();
		public createPanel(featureId: number): string;
	}
}

declare namespace fixture {
	export class PanelCallback {
		public static class: java.lang.Class<fixture.PanelCallback>;
		/**
		 * Constructs a new instance of the fixture.PanelCallback interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			createPanel(param0: number): string | null;
		});
		public constructor();
		public createPanel(param0: number): string | null;
	}
}

declare namespace fixture {
	export class Ranker<T>  extends java.lang.Object {
		public static class: java.lang.Class<fixture.Ranker<any>>;
		/**
		 * Constructs a new instance of the fixture.Ranker<any> interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			rank(param0: T): number;
			rank(value: T, weight: number): number;
			reversed?(): fixture.Ranker<T>;
			equals?(param0: any): boolean;
			hashCode?(): number;
			toString?(): string;
		});
		public constructor();
		public rank(param0: T): number;
		public rank(value: T, weight: number): number;
		public reversed(): fixture.Ranker<T>;
		public static constant<T>(rank: number): fixture.Ranker<T>;
		public equals(param0: any): boolean;
		public hashCode(): number;
		public toString(): string;
	}
}

declare namespace fixture {
	export class ScoredRanker<T>  extends fixture.Ranker<T> {
		public static class: java.lang.Class<fixture.ScoredRanker<any>>;
		/**
		 * Constructs a new instance of the fixture.ScoredRanker<any> interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			score(param0: T): number;
			rank(param0: T): number;
			rank(value: T, weight: number): number;
			reversed?(): fixture.Ranker<T>;
			equals?(param0: any): boolean;
			hashCode?(): number;
			toString?(): string;
		});
		public constructor();
		public score(param0: T): number;
		public rank(param0: T): number;
		public rank(value: T, weight: number): number;
		public reversed(): fixture.Ranker<T>;
		public static constant<T>(rank: number): fixture.Ranker<T>;
		public equals(param0: any): boolean;
		public hashCode(): number;
		public toString(): string;
	}
}

declare namespace fixture {
	export class Session {
		public static class: java.lang.Class<fixture.Session>;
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
			public static class: java.lang.Class<fixture.Session.Key>;
		}
	}
}

declare namespace fixture {
	export class Settings {
		public static class: java.lang.Class<fixture.Settings>;
		public label: string;
		public constructor();
		public getIdleCallback(): java.lang.Runnable | null;
		public setIdleCallback(idleCallback: java.lang.Runnable | null): void;
		public getLabel(): string;
		public setLabel(label: string): void;
	}
}

declare namespace fixture {
	export class Shape {
		public static class: java.lang.Class<fixture.Shape>;
		public constructor();
	}
	export namespace Shape {
		export class Builder {
			public static class: java.lang.Class<fixture.Shape.Builder>;
			public constructor();
			public corners(count: number): fixture.Shape.Builder;
		}
	}
}

declare namespace fixture {
	export class Shelf {
		public static class: java.lang.Class<fixture.Shelf>;
		public constructor();
		public badges(counts: androidNative.Array<number>): androidNative.Array<fixture.Badge>;
	}
}

declare namespace fixture {
	export class Source {
		public static class: java.lang.Class<fixture.Source>;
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
}

declare namespace fixture {
	export class StrictRanker<T>  extends fixture.Ranker<T> {
		public static class: java.lang.Class<fixture.StrictRanker<any>>;
		/**
		 * Constructs a new instance of the fixture.StrictRanker<any> interface with the provided implementation. An empty constructor exists calling super() when extending the interface class.
		 */
		public constructor(implementation: {
			reversed(): fixture.Ranker<T>;
			rank(param0: T): number;
			rank(value: T, weight: number): number;
			equals?(param0: any): boolean;
			hashCode?(): number;
			toString?(): string;
		});
		public constructor();
		public reversed(): fixture.Ranker<T>;
		public rank(param0: T): number;
		public rank(value: T, weight: number): number;
		public static constant<T>(rank: number): fixture.Ranker<T>;
		public equals(param0: any): boolean;
		public hashCode(): number;
		public toString(): string;
	}
}

declare namespace fixture {
	export class Text {
		public static class: java.lang.Class<fixture.Text>;
		public static INSTANCE: fixture.Text;
		public shout(receiver: string, times: number): string;
		public tagged(receiver: string, label: string | null): string;
	}
}

declare namespace fixture {
	export class TimedSession extends fixture.Session {
		public static class: java.lang.Class<fixture.TimedSession>;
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
}

declare namespace fixture {
	export class Window {
		public static class: java.lang.Class<fixture.Window>;
		public constructor();
		public enable(scrim: number, label: string): string;
	}
}

declare namespace fixture {
	export namespace aliases {
		export namespace a {
			export namespace _b {
				export class Right {
					public static class: java.lang.Class<fixture.aliases.a._b.Right>;
					public constructor();
				}
			}
		}
	}
}

declare namespace fixture {
	export namespace aliases {
		export namespace a_ {
			export namespace b {
				export class Left {
					public static class: java.lang.Class<fixture.aliases.a_.b.Left>;
					public constructor();
				}
			}
		}
	}
}

declare namespace fixture {
	export namespace shadow {
		export class Holder {
			public static class: java.lang.Class<globalThis.fixture.shadow.Holder>;
			public constructor();
		}
		export namespace Holder {
			export class Upper {
				public static class: java.lang.Class<globalThis.fixture.shadow.Holder.Upper>;
				public constructor();
				public widget(): globalThis.Upper.pkg.Widget;
			}
		}
	}
}

declare namespace fixture {
	export namespace shadow {
		export class Sibling {
			public static class: java.lang.Class<globalThis.fixture.shadow.Sibling>;
			public constructor();
			public widget(): globalThis.Upper.pkg.Widget;
			public outer(): globalThis.fixture.JavaOuter;
		}
	}
}

declare namespace fixture {
	export namespace shadow {
		export namespace Upper {
			export class Badge {
				public static class: java.lang.Class<globalThis.fixture.shadow.Upper.Badge>;
				public constructor();
				public widget(): globalThis.Upper.pkg.Widget;
			}
		}
	}
}

declare namespace fixture {
	export namespace shadow {
		export namespace fixture {
			export class Echo extends globalThis.fixture.Copyable<globalThis.fixture.shadow.fixture.Echo> {
				public static class: java.lang.Class<globalThis.fixture.shadow.fixture.Echo>;
				public constructor();
				public copyOf(): globalThis.fixture.shadow.fixture.Echo;
				public widget(): globalThis.Upper.pkg.Widget;
				public copyOf(): globalThis.fixture.shadow.fixture.Echo | null;
			}
		}
	}
}

declare namespace fixture {
	export namespace shadow {
		export namespace fixture {
			const Ellipse$base: Omit<typeof globalThis.fixture.Shape, "Builder"> & (abstract new (...args: any[]) => globalThis.fixture.Shape);
			export class Ellipse extends Ellipse$base {
				public static class: java.lang.Class<globalThis.fixture.shadow.fixture.Ellipse>;
				public constructor();
			}
			export namespace Ellipse {
				export class Builder {
					public static class: java.lang.Class<globalThis.fixture.shadow.fixture.Ellipse.Builder>;
					public constructor();
				}
			}
		}
	}
}

//Generics information:
//fixture.Bounded:1
//fixture.Box:1
//fixture.Copyable:1
//fixture.GenericHierarchy:1
//fixture.GenericHierarchy.Builder:1
//fixture.GenericHierarchy.Lists:1
//fixture.GenericHierarchy.Lists.Builder:1
//fixture.Outcome:1
//fixture.Ranker:1
//fixture.ScoredRanker:1
//fixture.StrictRanker:1


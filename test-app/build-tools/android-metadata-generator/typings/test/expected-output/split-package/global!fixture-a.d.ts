/* eslint-disable */
/// <reference path="./ns!fixture-a.d.ts" />

declare namespace fixture {
	const Account: typeof import("ns:native/android/fixture").Account;
	type Account = import("ns:native/android/fixture").Account;
	const AlertPanel: typeof import("ns:native/android/fixture").AlertPanel;
	type AlertPanel = import("ns:native/android/fixture").AlertPanel;
	const Badge: typeof import("ns:native/android/fixture").Badge;
	type Badge = import("ns:native/android/fixture").Badge;
	const Bounded: typeof import("ns:native/android/fixture").Bounded;
	type Bounded<E = any> = import("ns:native/android/fixture").Bounded<E>;
	const Box: typeof import("ns:native/android/fixture").Box;
	type Box<T = any> = import("ns:native/android/fixture").Box<T>;
	const Cache: typeof import("ns:native/android/fixture").Cache;
	type Cache = import("ns:native/android/fixture").Cache;
	const Callbacks: typeof import("ns:native/android/fixture").Callbacks;
	type Callbacks = import("ns:native/android/fixture").Callbacks;
	const Circle: typeof import("ns:native/android/fixture").Circle;
	type Circle = import("ns:native/android/fixture").Circle;
	const Converter: typeof import("ns:native/android/fixture").Converter;
	type Converter = import("ns:native/android/fixture").Converter;
	const Copyable: typeof import("ns:native/android/fixture").Copyable;
	type Copyable<T = any> = import("ns:native/android/fixture").Copyable<T>;
	const Describers: typeof import("ns:native/android/fixture").Describers;
	type Describers = import("ns:native/android/fixture").Describers;
	const Document: typeof import("ns:native/android/fixture").Document;
	type Document = import("ns:native/android/fixture").Document;
	const ErasedOverride: typeof import("ns:native/android/fixture").ErasedOverride;
	type ErasedOverride = import("ns:native/android/fixture").ErasedOverride;
	const Factory: typeof import("ns:native/android/fixture").Factory;
	type Factory = import("ns:native/android/fixture").Factory;
	const Formatter: typeof import("ns:native/android/fixture").Formatter;
	type Formatter = import("ns:native/android/fixture").Formatter;
	const GenericHierarchy: typeof import("ns:native/android/fixture").GenericHierarchy;
	type GenericHierarchy<T = any> = import("ns:native/android/fixture").GenericHierarchy<T>;
	const GenericJava: typeof import("ns:native/android/fixture").GenericJava;
	type GenericJava = import("ns:native/android/fixture").GenericJava;
	const GenericStatics: typeof import("ns:native/android/fixture").GenericStatics;
	type GenericStatics = import("ns:native/android/fixture").GenericStatics;
	const Generics: typeof import("ns:native/android/fixture").Generics;
	type Generics = import("ns:native/android/fixture").Generics;
	const Greeting: typeof import("ns:native/android/fixture").Greeting;
	type Greeting = import("ns:native/android/fixture").Greeting;
	const Interceptor: typeof import("ns:native/android/fixture").Interceptor;
	type Interceptor = import("ns:native/android/fixture").Interceptor;
	const InternalCompanion: typeof import("ns:native/android/fixture").InternalCompanion;
	type InternalCompanion = import("ns:native/android/fixture").InternalCompanion;
	const InternalObject: typeof import("ns:native/android/fixture").InternalObject;
	type InternalObject = import("ns:native/android/fixture").InternalObject;
	const Internals: typeof import("ns:native/android/fixture").Internals;
	type Internals = import("ns:native/android/fixture").Internals;
	const JavaOuter: typeof import("ns:native/android/fixture").JavaOuter;
	type JavaOuter = import("ns:native/android/fixture").JavaOuter;
	const KindClash: typeof import("ns:native/android/fixture").KindClash;
	type KindClash = import("ns:native/android/fixture").KindClash;
	namespace Account {
		type Builder = import("ns:native/android/fixture").Account.Builder;
	}
	namespace Cache {
		type Editor = import("ns:native/android/fixture").Cache.Editor;
	}
	namespace Circle {
		type Builder = import("ns:native/android/fixture").Circle.Builder;
	}
	namespace Describers {
		type BaseDescriber = import("ns:native/android/fixture").Describers.BaseDescriber;
		type DayDescriber = import("ns:native/android/fixture").Describers.DayDescriber;
		type Describer = import("ns:native/android/fixture").Describers.Describer;
		type ListDescriber = import("ns:native/android/fixture").Describers.ListDescriber;
	}
	namespace Document {
		type Builder = import("ns:native/android/fixture").Document.Builder;
	}
	namespace Factory {
		type Builder = import("ns:native/android/fixture").Factory.Builder;
	}
	namespace Formatter {
		type DefaultImpls = import("ns:native/android/fixture").Formatter.DefaultImpls;
	}
	namespace GenericHierarchy {
		type Builder<T = any> = import("ns:native/android/fixture").GenericHierarchy.Builder<T>;
		type Lists<E = any> = import("ns:native/android/fixture").GenericHierarchy.Lists<E>;
		namespace Lists {
			type Builder<E = any> = import("ns:native/android/fixture").GenericHierarchy.Lists.Builder<E>;
		}
	}
	namespace Interceptor {
		type Companion = import("ns:native/android/fixture").Interceptor.Companion;
	}
	namespace Internals {
		type Companion = import("ns:native/android/fixture").Internals.Companion;
	}
	namespace JavaOuter {
		type Inner = import("ns:native/android/fixture").JavaOuter.Inner;
	}
	namespace KindClash {
		type CountBase = import("ns:native/android/fixture").KindClash.CountBase;
		type CountField = import("ns:native/android/fixture").KindClash.CountField;
		type LabelBase = import("ns:native/android/fixture").KindClash.LabelBase;
		type LabelMethods = import("ns:native/android/fixture").KindClash.LabelMethods;
		type Level1 = import("ns:native/android/fixture").KindClash.Level1;
		type Level2 = import("ns:native/android/fixture").KindClash.Level2;
		type Level3 = import("ns:native/android/fixture").KindClash.Level3;
		type SizeBase = import("ns:native/android/fixture").KindClash.SizeBase;
		type SizeLeaf = import("ns:native/android/fixture").KindClash.SizeLeaf;
		type TitleHolder = import("ns:native/android/fixture").KindClash.TitleHolder;
		type Titled = import("ns:native/android/fixture").KindClash.Titled;
		type TitledBase = import("ns:native/android/fixture").KindClash.TitledBase;
		type TitledField = import("ns:native/android/fixture").KindClash.TitledField;
		type TitledHolder = import("ns:native/android/fixture").KindClash.TitledHolder;
	}
}


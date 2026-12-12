/* eslint-disable */
/// <reference path="./ns!kotlin-fixture.d.ts" />

declare namespace Upper.pkg {
	const Widget: typeof import("ns:native/android/Upper.pkg").Widget;
	type Widget = import("ns:native/android/Upper.pkg").Widget;
}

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
	const Limits: typeof import("ns:native/android/fixture").Limits;
	type Limits = import("ns:native/android/fixture").Limits;
	const MediaKind: typeof import("ns:native/android/fixture").MediaKind;
	type MediaKind = import("ns:native/android/fixture").MediaKind;
	const Notice: typeof import("ns:native/android/fixture").Notice;
	type Notice = import("ns:native/android/fixture").Notice;
	const Outcome: typeof import("ns:native/android/fixture").Outcome;
	type Outcome<T = any> = import("ns:native/android/fixture").Outcome<T>;
	const Outer: typeof import("ns:native/android/fixture").Outer;
	type Outer = import("ns:native/android/fixture").Outer;
	const Overloads: typeof import("ns:native/android/fixture").Overloads;
	type Overloads = import("ns:native/android/fixture").Overloads;
	const PackageAliases: typeof import("ns:native/android/fixture").PackageAliases;
	type PackageAliases = import("ns:native/android/fixture").PackageAliases;
	const Panel: typeof import("ns:native/android/fixture").Panel;
	type Panel = import("ns:native/android/fixture").Panel;
	const PanelCallback: typeof import("ns:native/android/fixture").PanelCallback;
	type PanelCallback = import("ns:native/android/fixture").PanelCallback;
	const Ranker: typeof import("ns:native/android/fixture").Ranker;
	type Ranker<T = any> = import("ns:native/android/fixture").Ranker<T>;
	const ScoredRanker: typeof import("ns:native/android/fixture").ScoredRanker;
	type ScoredRanker<T = any> = import("ns:native/android/fixture").ScoredRanker<T>;
	const Session: typeof import("ns:native/android/fixture").Session;
	type Session = import("ns:native/android/fixture").Session;
	const Settings: typeof import("ns:native/android/fixture").Settings;
	type Settings = import("ns:native/android/fixture").Settings;
	const Shape: typeof import("ns:native/android/fixture").Shape;
	type Shape = import("ns:native/android/fixture").Shape;
	const Shelf: typeof import("ns:native/android/fixture").Shelf;
	type Shelf = import("ns:native/android/fixture").Shelf;
	const Source: typeof import("ns:native/android/fixture").Source;
	type Source = import("ns:native/android/fixture").Source;
	const StrictRanker: typeof import("ns:native/android/fixture").StrictRanker;
	type StrictRanker<T = any> = import("ns:native/android/fixture").StrictRanker<T>;
	const Text: typeof import("ns:native/android/fixture").Text;
	type Text = import("ns:native/android/fixture").Text;
	const TimedSession: typeof import("ns:native/android/fixture").TimedSession;
	type TimedSession = import("ns:native/android/fixture").TimedSession;
	const Window: typeof import("ns:native/android/fixture").Window;
	type Window = import("ns:native/android/fixture").Window;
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
	namespace MediaKind {
		type Companion = import("ns:native/android/fixture").MediaKind.Companion;
	}
	namespace Outer {
		type After = import("ns:native/android/fixture").Outer.After;
	}
	namespace Overloads {
		type Handler = import("ns:native/android/fixture").Overloads.Handler;
		type Labeler = import("ns:native/android/fixture").Overloads.Labeler;
		type Listener = import("ns:native/android/fixture").Overloads.Listener;
		type Named = import("ns:native/android/fixture").Overloads.Named;
		type Sizes = import("ns:native/android/fixture").Overloads.Sizes;
	}
	namespace Session {
		type Key = import("ns:native/android/fixture").Session.Key;
	}
	namespace Shape {
		type Builder = import("ns:native/android/fixture").Shape.Builder;
	}
}

declare namespace fixture.aliases.a._b {
	const Right: typeof import("ns:native/android/fixture.aliases.a._b").Right;
	type Right = import("ns:native/android/fixture.aliases.a._b").Right;
}

declare namespace fixture.aliases.a_.b {
	const Left: typeof import("ns:native/android/fixture.aliases.a_.b").Left;
	type Left = import("ns:native/android/fixture.aliases.a_.b").Left;
}

declare namespace fixture.shadow {
	const Holder: typeof import("ns:native/android/fixture.shadow").Holder;
	type Holder = import("ns:native/android/fixture.shadow").Holder;
	const Sibling: typeof import("ns:native/android/fixture.shadow").Sibling;
	type Sibling = import("ns:native/android/fixture.shadow").Sibling;
	namespace Holder {
		type Upper = import("ns:native/android/fixture.shadow").Holder.Upper;
	}
}

declare namespace fixture.shadow.Upper {
	const Badge: typeof import("ns:native/android/fixture.shadow.Upper").Badge;
	type Badge = import("ns:native/android/fixture.shadow.Upper").Badge;
}

declare namespace fixture.shadow.fixture {
	const Echo: typeof import("ns:native/android/fixture.shadow.fixture").Echo;
	type Echo = import("ns:native/android/fixture.shadow.fixture").Echo;
	const Ellipse: typeof import("ns:native/android/fixture.shadow.fixture").Ellipse;
	type Ellipse = import("ns:native/android/fixture.shadow.fixture").Ellipse;
	namespace Ellipse {
		type Builder = import("ns:native/android/fixture.shadow.fixture").Ellipse.Builder;
	}
}


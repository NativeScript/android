/* eslint-disable */
/// <reference path="./ns!fixture-b.d.ts" />

declare namespace Upper.pkg {
	const Widget: typeof import("ns:native/android/Upper.pkg").Widget;
	type Widget = import("ns:native/android/Upper.pkg").Widget;
}

declare namespace fixture {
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


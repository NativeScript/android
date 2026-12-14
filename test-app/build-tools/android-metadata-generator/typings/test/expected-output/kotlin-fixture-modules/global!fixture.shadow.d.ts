/* eslint-disable */
/// <reference path="./ns!fixture.shadow.d.ts" />

declare namespace fixture.shadow {
	const Holder: typeof import("ns:native/android/fixture.shadow").Holder;
	type Holder = import("ns:native/android/fixture.shadow").Holder;
	const Sibling: typeof import("ns:native/android/fixture.shadow").Sibling;
	type Sibling = import("ns:native/android/fixture.shadow").Sibling;
	namespace Holder {
		type Upper = import("ns:native/android/fixture.shadow").Holder.Upper;
	}
}


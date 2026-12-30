# `ns:` builtin modules

Cross-runtime contract for exposing runtime-provided modules to application
code. This document is the specification both the iOS and Android runtimes
implement; a capability must behave identically on both platforms before it
ships in a stable release.

Everything under [The scheme](#the-scheme), [Module reference](#module-reference),
[Loading ES modules](#loading-es-modules), [The internal require](#the-internal-require)
and [Adding a builtin module](#adding-a-builtin-module) is normative. Platform
specifics that a portable app must not depend on are called out as platform
notes, and the closing section collects the Android ones.

## The scheme

Builtin modules live under the URL-style `ns:` scheme, mirroring Node's
`node:` prefix:

```js
// CommonJS
const util = require("ns:util");
```

```js
// ES modules — the exports object is also the default export.
import util, { inspect } from "ns:util";

const same = await import("ns:util");
console.log(same.default === util, same.inspect === inspect); // true true
```

Rules:

- `ns:` and `node:` specifiers are resolved by the runtime **before any
  filesystem or npm resolution**. They can never be shadowed by a file, a path
  mapping, or a package — and conversely, a file named `ns:util` is not
  reachable.
- Resolution of an unregistered builtin fails with an `Error` whose message is
  exactly `No such built-in module: <specifier>` (matching Node's wording for
  familiarity) — e.g. `No such built-in module: node:fs`. The failure is
  identical through `require()`, a static `import`, and a dynamic `import()`;
  the first two throw, the third rejects.
- A builtin module is a **singleton per JS realm** (main context and each
  worker get their own instance). `require("ns:util")` twice returns the same
  object; the CJS exports object and the ESM namespace expose the same
  underlying values (ESM additionally provides the exports object as
  `default`).
- There is no bare-specifier fallback: `require("util")` is **not** an alias
  for `require("ns:util")`. The unprefixed name continues to resolve to npm
  packages as it always has.
- Builtin exports are frozen. Apps patch behavior by wrapping, not by
  mutating the runtime's module.

## Module reference

### `ns:util`

| export | description |
|---|---|
| `inspect(value[, options])` | Formats any value for human consumption: depth-limited, output-capped, cycle-safe, never invokes getters (except a guarded `error.stack` read and custom `toString` overrides, which are honored). `options.depth` (number) overrides the default depth of 2. Other option keys are reserved. |
| `format(fmt, ...args)` | Node-style printf formatting: `%s`, `%d`, `%i`, `%f`, `%j`, `%o`, `%O`, `%%`. Extra arguments are appended space-separated, objects rendered via `inspect`. When `fmt` is not a string or contains no substitutions, all arguments are formatted and joined with spaces. `console.*` routes its arguments through this, so `console.log("%d apples", 3)` works. |
| `TextEncoder` / `TextDecoder` | The WHATWG encoding interfaces, **the very same class objects the globals of those names hold** (`require("ns:util").TextDecoder === globalThis.TextDecoder`). Reading either member is what materializes them, so requiring the module costs nothing extra. |

```js
const { inspect, format } = require("ns:util");

// Depth-limited by default; pass `depth` to see further down.
const tree = { a: { b: { c: { d: 1 } } } };
inspect(tree); // "{ a: { b: { c: [Object] } } }"
inspect(tree, { depth: 4 }); // "{ a: { b: { c: { d: 1 } } } }"

// Cycles are rendered, not thrown on.
const cyclic = { name: "root" };
cyclic.self = cyclic;
inspect(cyclic); // '{ name: "root", self: [Circular] }'

format("%s took %dms", "boot", 12.5); // "boot took 12.5ms"
format("%j", { ok: true }); // '{"ok":true}'
format("100% sure", "extra"); // "100% sure extra"  (no placeholder consumed)
```

```js
const { TextEncoder, TextDecoder } = require("ns:util");

TextDecoder === globalThis.TextDecoder; // true
new TextDecoder().decode(new TextEncoder().encode("héllo")); // "héllo"
```

**Stability caveat (verbatim from Node's contract):** the output of `inspect`
(and therefore `format`'s object rendering) may change between runtime
versions for readability; it is intended for humans and must not be parsed
programmatically. String quoting is one such detail: Android renders strings
through `JSON.stringify`, so they come back double-quoted where iOS uses
Node's single-quoted style.

### `ns:runtime`

Runtime-level configuration and runtime plumbing. Keys, value domains, and
scope are defined and validated natively; the module surface is a thin frozen
wrapper.

| export | description |
|---|---|
| `setConfig(key, value)` | Sets a runtime config key. Throws `TypeError` on an unknown key, an invalid value, or (for process-wide keys) when called from a worker isolate. |
| `getConfig(key)` | Returns the current value of a config key. Throws `TypeError` on an unknown key. Readable from any isolate. |
| `getWrapperLifetimeStats()` | Wrapper lifetime counters for the calling isolate (see [Wrapper lifetime](#wrapper-lifetime)). A fresh object on every call. |
| `getWrapperClassCounts()` | Per Java class name (`<unknown>` for a link whose class was never recorded), the calling isolate's live `wrappers`, the `canaries` among them and the canary `states` (see [Wrapper lifetime](#wrapper-lifetime)). |
| `findLeakCycles()` | Experimental and slow, debug builds only (release builds throw): joins a V8 heap snapshot and a Java heap dump to find the JS ↔ Java cycles canary mode keeps alive (see [Wrapper lifetime](#wrapper-lifetime)). |
| `prepareHeapSnapshot(options?)` | Experimental and slow, debug builds only (release builds throw): dumps the Java heap now so that the next heap snapshot of the calling isolate also shows the Java objects its wrappers reach; returns `{ armed: true, ... }`. `options.timeoutMs` (default 30000) disarms it unused; `options.strict` is accepted and ignored (see [Wrapper lifetime](#wrapper-lifetime)). |
| `escapeException(x)` | Returns an `Error` branded so that, when it is thrown back across a native callback boundary, the native caller receives the original native exception `x` carries rather than the runtime's wrapper exception. Idempotent: a branded error is returned unchanged. Throws `TypeError` when called with no argument. The global `interop.escapeException` is this same function (see [Legacy globals](#legacy-globals)). |

*Platform note (Android):* the original exception is the Java throwable `x`
wraps, or its `nativeException`; a Java `catch` of the concrete type then
matches instead of receiving a `com.tns.NativeScriptException`. A branded error
with no underlying throwable escapes as a `com.tns.NativeScriptException`
carrying the JS message and stack, as an unbranded one does, but bypasses
`discardUncaughtJsExceptions`.

Config keys:

| key | values | scope | default |
|---|---|---|---|
| `debug` | comma-separated category list, e.g. `"esm,fetch"` | process-wide (main-isolate writes only; read live by every isolate) | the `NS_DEBUG` environment variable, or `""` |
| `wrapperLifetimeMode` | `"resurrecting"` \| `"canary"` | process-wide, read-only | the app config `"wrapperLifetime": { "mode": … }`, or `"resurrecting"` |
| `wrapperLifetimeScope` | `"extended"` \| `"all"` | process-wide, read-only | the app config `"wrapperLifetime": { "scope": … }`, or `"extended"` |

iOS additionally registers `releasedObjectPolicy`, which governs access to a
wrapper whose native counterpart has already been released. Android does not
register it: it has no released-native-counterpart machinery for that key to
govern, so the key is unknown here and both functions reject it like any other
unknown key.

```js
const { setConfig, getConfig } = require("ns:runtime");

// Turn on module-resolution and transport tracing for a diagnostic run.
setConfig("debug", "esm,fetch");
getConfig("debug"); // "esm,fetch"

// The list replaces the whole set, so turning tracing off needs no knowledge
// of what was already on.
setConfig("debug", "");
```

The `TypeError` messages are part of the contract:

| condition | message |
|---|---|
| unknown key (either function) | `Unknown runtime config key: '<key>'` |
| bad `setConfig` arity or non-string key | `setConfig expects (key: string, value)` |
| bad `getConfig` arity or non-string key | `getConfig expects (key: string)` |
| process-wide key written from a worker | `'<key>' is process-wide and can only be set from the main isolate` |
| non-string `debug` value | `'debug' must be a comma-separated category string (<categories>), or '' to disable tracing` |
| `setConfig` of `wrapperLifetimeMode` or `wrapperLifetimeScope` | `'<key>' is read-only; set "wrapperLifetime" in the app config` |

`<categories>` is the runtime's own list of valid category names, which on
Android expands to `esm,fetch,registry`.

#### Wrapper lifetime

How the JS wrappers of Java objects live is chosen once per process by the
top-level `"wrapperLifetime"` object of the app's `package.json`, the same key
iOS reads:

```json
{ "wrapperLifetime": { "mode": "canary", "scope": "all" } }
```

A value that is not an object, or an unknown `mode` or `scope`, logs a warning
and keeps the default. `"rooted"` is iOS-only: it reads native retain counts,
which Java does not have. `scope` chooses whose JS properties a mode other
than `"resurrecting"` keeps while Java holds the object: `"extended"` those of
instances of JS-extended classes, `"all"` those of every wrapper.
`"resurrecting"` treats every wrapper alike whatever the scope.

`"resurrecting"` (the default) keeps a collected wrapper while Java may still
hold its object. The first collection resurrects it and makes the Java side
weak; a later collection releases the wrapper only once Java has collected the
object. The JS properties of a wrapper whose object Java holds therefore
survive, but the Java objects those properties reference were made weak in
the same collection, and Java may collect them under the wrapper: touching one
then throws `Attempt to use cleared object reference`.

`getWrapperLifetimeStats()` returns counters for the calling isolate, kept in
every build on cold paths only:

| counter | counts |
|---|---|
| `resurrections` | finalizer passes that kept a collected wrapper until the Java side says whether its object is still alive. Every pass counts, so a wrapper JS dropped counts at least twice (once to weaken the Java side, once more to check whether Java collected the object) and one whose object Java holds counts again on every major GC. Unlike iOS's counter of the same name, it is not a number of wrappers native code kept alive |
| `weakened` | Java objects held weakly because their wrapper was collected |
| `collected` | wrappers released because Java had collected their object |
| `releasedExplicitly` | links released through `__releaseNativeCounterpart` |
| `releasedAccesses` | lookups of the Java object of a wrapper whose link was released or whose Java object Java had already collected: calling its methods, using its fields or passing it to Java. Resolving an overloaded method looks its arguments up too, so one call can count more than once |
| `canaryStates` | `"canary"` only: state objects created to hold JS properties |
| `canaryNativeDeaths` | `"canary"` only: state objects let go of because Java collected their object |
| `canaryInterceptedWrites` | `"canary"` only: writes to canaries the write handler saw. Canaries without state have no handler |
| `canaryCachedWrites` | `"canary"` only: of those writes, rewrites of a name the handler knew to be a plain data property of the state, mirrored with one store |
| `canaryCachedFieldWrites` | `"canary"` only: of those writes, Java field writes the handler placed from an earlier write of the same name through an object with the same prototype, without looking the name up along the prototype chain |
| `canaryRebuilds` | `"canary"` only: canaries built anew for a JS-extended instance whose previous canary died while Java kept the object |
| `weakCollectionNativeCalls` | `"canary"` only: calls the weak collections make into the runtime: to make the key of a canary's Java object, to find the canary for a key, and to learn about canaries built for keyed objects since the last such call. A lookup of a value that was never a key makes none of its own, but the first lookup that misses after the runtime built such canaries, whatever value it looks up, makes that last call |

In `"canary"` mode only array buffers backed by Java buffers resurrect;
`weakened` counts objects held weakly because their canary died while they
had a record (JS state, a weak-collection key, or a JS-extended instance),
and `collected` counts canaries whose object had none, which Java no longer
holds for JS.

`"canary"` is the resurrection-free model the iOS runtime and the Node-API
runtimes share. Every wrapper of a Java object is a canary: a phantom-weak JS
object that dies with its JS references. `scope` chooses which canaries keep
their JS properties:

| mode / scope | JS-extended instances | other wrappers |
|---|---|---|
| `"resurrecting"` (either scope) | resurrected | resurrected |
| `"canary"` / `"extended"` (default) | canaries with state | canaries without state |
| `"canary"` / `"all"` | canaries with state | canaries with state |

- **State.** On a canary with state, a masking named interceptor (a setter, a
  deleter and a definer, nothing that runs on reads) mirrors every JS property
  written to the canary into a separate state object and lets V8 apply the
  write to the canary too, so reads cost what they cost on a plain object. A
  write that resolves to a Java field, another inherited accessor or a
  read-only property is not state. The state lives until Java collects the
  object; a canary built later for the same object gets its properties back,
  attributes, accessors and symbol keys included.
- **Java's side.** While a canary is alive, Java holds its object strongly.
  When it dies, Java holds an object with state weakly and releases any other.
  A thread watching those weak references tells the runtime when Java collects
  an object, and its state is let go of under the isolate's lock: on the
  runtime's thread, or on a thread calling in under
  `enableMultithreadedJavascript`.
- **JS-extended instances** (`extend()`, interface implementations, Java
  objects of those classes) keep a record from the moment they are registered,
  whether or not JS wrote to them, so that Java can still call into JS after
  their canary died: the runtime builds a new canary with the instance's
  prototype, implementation object and state.
- **Canaries without state.** Under `"extended"`, the wrapper of a Java
  object that is not a JS-extended instance (Java arrays included) has no write
  handler and no state. Once JS drops it, it dies and Java no longer holds the
  object for JS; when Java hands the object back later, its wrapper is a new
  object without the old one's JS properties. JS properties on plain native
  objects are therefore not preserved under `"extended"`: keep such state on a
  JS object of your own, such as a `WeakMap` keyed by the native object (in
  canary mode its entries live exactly as long as the Java object, see below),
  or use `"all"`, which gives every wrapper state.
  Array buffers backed by Java buffers keep the `"resurrecting"` lifetime under
  either scope.

What this trades: nothing JS references is released under it, and the state of
an object Java holds keeps everything it references. So state that references
its own object (a closure over `this`, `this.onTap = this.onTap.bind(this)`,
a `WeakMap` value naming it) keeps the object alive, through Java, for as long
as the cycle lasts; break such back references with a `WeakRef`.
`getWrapperClassCounts()` shows which classes grow across a repeated journey.
Java clears a watched object's `WeakReference` before it finalizes the object,
so a call a `finalize()` makes into a JS-implemented method has no object to
run on: it is dropped with a warning in the log (a primitive return gets its
type's default value), as is a Java call into an object whose link was
released. Other limits, as on
iOS: `Object.freeze`, `seal` and `preventExtensions` throw
on any wrapper built from a template that carries the write handler
(JS-extended instances, and every wrapper under `"all"`, released ones included); index-keyed properties are not mirrored and die with the canary;
a write through an object whose prototype is a canary lands on that object;
a prototype set later with `Object.setPrototypeOf` or `__proto__` is not
state, and a rebuilt canary has the prototype it was built with (V8 reports
no prototype change to the handler). Native `#private` fields are branded on
the canary and do not carry over. A class that extends a Java class with
`class X extends java.lang.Object` and no `extend()` (Java cannot call its
overrides either) is linked as a plain wrapper: under `"extended"`, a canary
built later for one of its objects has the Java class's prototype, not
`X.prototype`, and none of the old canary's JS properties.
A canary built after another died is a new JS object, which `===` cannot tell
because nothing kept the old one. `__releaseNativeCounterpart` drops the
object's state with its link, and the released canary is a plain JS object
from then on: what the weak collections keyed on its Java object stays keyed
on it, and lives as long as it does.

**Finding leaked cycles (experimental).** Each heap has its own collector,
so neither sees a cycle that crosses into the other. `findLeakCycles()` joins
them into one graph and asks what a single collector would keep: the JS heap
from a V8 heap snapshot (its roots minus the runtime's handles to canary
records), the Java heap from an HPROF dump (`android.os.Debug.dumpHprofData`;
its GC roots minus the runtime's object table, `Reference` referents skipped),
and the runtime's own edges between them (a live wrapper holds its Java object;
a Java object holds its canary record: state, weak-collection key, prototype
and implementation object; a Java object held weakly for a resurrected wrapper holds that wrapper). A `WeakMap` value is followed from its key only. A Java object the
runtime holds for a live wrapper, and that nothing else reaches, is leaked. For each, the report gives the path from the Java
object to its own wrapper through fields, properties and the runtime's edges,
a `signature` (the path's node labels from their smallest rotation, free of
ids), and the Java classes of the leaked objects on it (`members`).
`leakedOutsideCycles` counts leaked objects on no reported cycle: held by one,
or past the search limits (`truncated`: after 256 searches, or a search that
visited 2,000,000 nodes). V8 collects and the runtime settles the wrappers that
died before the snapshot, and Java is collected twice before the dump, so
objects only weak entries hold are gone and not counted. The report also gives
`mode`, `probed` (the Java objects modeled), `jsNodes`, `javaObjects`,
`dumpBytes` and `durationMs`. In `"resurrecting"` mode the report is empty and no dump is taken:
resurrection breaks these cycles. Under `"canary"` every wrapper is a canary
in either scope, so under `"extended"` too a cycle through a plain wrapper,
which resurrection used to break, is reported as a leak.

The probe is built into debug runtimes only; in a release build the function
exists but throws `findLeakCycles is available in debug builds only`. It suspends the whole process for the dump, writes the Java heap to
the app's cache directory (deleted once parsed, and swept by the next probe if
the process died first) and builds graphs of both heaps in native memory, so
it takes seconds; on the main thread that can trip an ANR. The snapshot and
the dump are taken one after the other, not atomically. Only the calling
runtime's wrappers are modeled: an object held only through another runtime's
(a worker's) wrappers can read as leaked, and probes in several runtimes run
one at a time. Cycles through JNI global references native code holds are
missed, since those are roots. The V8 object ids the snapshot assigns are
cleared afterwards, unless DevTools is connected and relies on them.

**Java objects in heap snapshots (experimental, debug builds).** Every heap
snapshot of a debug runtime's isolate, DevTools' Memory panel included,
shows the runtime's side of the JS ↔ Java edges: a `Java <class>` node per Java
object the isolate wraps or keeps a canary record for, `ns:retain` from a
wrapper to the Java object it holds, `ns:kept` from a Java object to the
resurrected wrapper it keeps, and from a Java object to what its canary record
keeps: `ns:state`, `ns:key` (weak-collection key), `ns:shell`,
`ns:prototype`, `ns:callSuper`, `ns:metadata` and `ns:implementation`. These
nodes have no size, and a Java object keeps its snapshot id from one snapshot
to the next. `findLeakCycles()`'s own snapshot has none of them.

`prepareHeapSnapshot()` adds the Java heap to the next snapshot taken of the
calling isolate, by anyone: DevTools proxies evaluate it and then send
`HeapProfiler.takeHeapSnapshot`. It does the slow part up front, as
`findLeakCycles()` does: V8 collects and the runtime settles, Java collects
twice, then the Java heap is dumped with the wrapped objects pinned and parsed
(the dump is deleted once parsed). That snapshot then also has the Java objects
the wrapped ones reach, breadth first, up to 8 references away and 200,000
objects, with their fields and array elements as edges named as in
`findLeakCycles()` paths (`java.util.ArrayList.elementData`, `[]`), and
shallow sizes from the dump (0 for class objects). Of the Java objects
Java's GC roots reach other than through the runtime's object table
(`Reference` referents skipped), as few as possible are roots
(`IsRootNode`): the wrapped ones, then, nearest them first, each one no root
marked so far reaches through the snapshot's own edges. So
every Java object a Java root keeps has a path from one, and a JS ↔ Java cycle
nothing else holds has none; its canary record's handles still show under
V8's `(Global handles)`. V8 types root nodes `synthetic`, so DevTools' Summary
groups the roots under `(synthetic)` rather than their class. The Java objects
the wrapped ones reach get snapshot ids of their own in that snapshot only,
since ART moves objects. The dump and the snapshot are not atomic: an object
wrapped since the dump is a plain `Java <class>` node, and one collected since
is not there.

The arming is used by one snapshot and then freed; it is also freed after
`timeoutMs` (default 30000), and replaced by a new `prepareHeapSnapshot()`.
`findLeakCycles()` neither uses nor disarms it. Preparing returns
`{ armed: true }` with `javaNodes` (Java objects the snapshot will have),
`wrapped` (those the runtime wraps), `rooted` (those Java's roots keep),
`roots` (those marked root), `javaObjects` (in the dump),
`dumpBytes` and `durationMs`, and throws `prepareHeapSnapshot: <reason>` when
the dump fails. It does not clear V8's object ids. It works in either wrapper
lifetime mode, and only the calling runtime's wrappers are modeled. In a
release build it throws `prepareHeapSnapshot is available in debug builds
only`.

**Weak collections.** What could notice a new canary is whatever keys on the
old one without keeping it, so in canary mode a builtin
(`js/weak-collections.js`) replaces `WeakMap`, `WeakSet`, `WeakRef` and
`FinalizationRegistry` with subclasses that key a Java object whose wrapper is
a canary by an opaque, frozen key the object's record holds. Entries and
targets therefore live exactly as long as the Java object; `WeakRef.prototype.deref`
(and the `get` alias) returns the live canary, a new one with the object's
state, or `undefined` once Java collected the object. `set`, `add`,
`getOrInsert`, `new WeakRef` and `register` create the key; lookups never do.
Neither gives the object a state. A Proxy around a Java object stays a
key of its own, and every other value passes through to the standard
collection. The cost is the other side of the same rooting: a `WeakMap` value
that references its Java key keeps the key, its record and so the Java object
alive for as long as the map lives. And `deref` builds a canary, which holds
the Java object strongly until it dies again, so a `WeakRef` to a Java object
that is dereferenced on every frame or event may keep the object from ever
being collected. In canary mode, an operation that can create the key costs a
native call for a Java object the collection does not hold yet; a plain JS
object costs only a V8 fast call that rules it out. Lookups (`get`, `has`,
`delete`, `unregister`, `deref`) make no native call, except a `deref` that
has to build a canary, and the first lookup that misses after the runtime
built canaries for keyed objects, which makes one call for all of them. An
operation that can create the
key also checks its receiver first so that a call that fails leaves no key
behind; that check names `has` (or
`unregister`) in its `TypeError`. The collections are subclasses of the
standard ones, which shows: `Object.getPrototypeOf(WeakMap.prototype)` is the
standard prototype, and `WeakMap.toString()` is not native code.

Remote-module security (`security.allowRemoteModules`,
`security.remoteModuleAllowlist`) is **not** part of this surface. Those
values are read once from nativescript.config / package.json the first time
the HTTP loader gates a fetch, and they cannot be inspected or changed
through `getConfig` / `setConfig`.

#### `debug`

Turns on the runtime's category-scoped trace logs. Categories:

| category | covers |
|---|---|
| `esm` | module resolution, compilation, linking, evaluation, registry keying |
| `fetch` | the HTTP module transport (one line per fetched URL — high volume) |
| `registry` | registry invalidation and dynamic-import cache bookkeeping |

Each write replaces the whole set, so `setConfig('debug', '')` disables
tracing and no caller needs to know what was already on. `getConfig('debug')`
returns the canonical comma-separated list of what is enabled. Unknown names
are ignored, with one warning line naming the valid ones.

The same list can be given before boot as the `NS_DEBUG` environment variable
(`NS_DEBUG=esm,fetch`), which is the only way to trace boot itself. Traces are
compiled into release builds as well: a release build that cannot be traced is
a release build that cannot be diagnosed.

*Platform note (Android):* each category writes under its own logcat tag —
`TNS.esm`, `TNS.fetch`, `TNS.registry` — so `adb logcat -s TNS.esm` can filter
them without matching message text.

### `ns:interop`

The cross-platform interop surface: working with native values, as opposed to
finding native symbols. It exists on every platform with whatever members that
platform supports, so a feature check (`"Pointer" in interop`) is how portable
code asks; a member a platform lacks is absent, never present-but-throwing.

Every platform has the native-subclass contract, `NativeClass` and
`initializer`, and the native-memory members: `Pointer`, `Reference`,
`FunctionReference`, `sizeof`, `alloc`, `free`, `handleof`,
`stringFromCString` and `types`.

#### Native memory

What C libraries (see [C libraries](#c-libraries)) take and return beyond
numbers and strings.

| member | description |
|---|---|
| `Pointer` | An address: `new Pointer(number \| bigint)`, with `add(bytes)`, `subtract(bytes)`, `toNumber()`, `toBigInt()`, `toHexString()` and `toDecimalString()`. Two pointers to one address are the same object while either is reachable. |
| `Reference` | Memory holding values. `new Reference()` is an out parameter, which takes the type of the parameter it is passed to; `new Reference(type, value)` allocates one value; `new Reference(type, pointer)` views the memory at a pointer. `.value` and `[index]` read and write. |
| `FunctionReference` | `new FunctionReference(fn)` returns `fn`, marked as one native code may call after the call it is passed to has returned. |
| `types` | The C types a `Reference` can hold. Called with a pointer, a type reads the value there: `types.int32(pointer)`. |
| `sizeof(x)` | The size in bytes of a type, or of a pointer for anything that is one. |
| `alloc(bytes)` | Zeroed memory, as a `Pointer` that owns it. |
| `free(pointer)` | Frees memory native code allocated with `malloc`. Does nothing to a pointer `alloc()` returned. |
| `handleof(x)` | The address behind a `Reference`, an `ArrayBuffer` or a view of one, a native function, or a `FunctionReference` native code has been given. |
| `stringFromCString(pointer, length?)` | The UTF-8 text there, up to its terminator or for `length` bytes. |

```js
const { Reference, stringFromCString } = require("ns:interop");
const { namespace } = require("ns:native");
const sqlite = namespace("ns:native/android/sqlite3");

const out = new Reference();
sqlite.sqlite3_open(":memory:", out);
const db = out.value; // a Pointer
stringFromCString(sqlite.sqlite3_errmsg(db)); // "not an error"
```

*Platform note (Android):* who frees what.

- Memory from `alloc()`, and the memory of a `Reference` that holds a value, is
  freed when JS can no longer reach it, through the object itself or through a
  `Pointer` or `Reference` made from it. Native code that keeps the address does
  not keep the memory: keep the JS object.
- A `Pointer` or `Reference` that came from native code owns nothing, and the
  runtime does not check that its memory is still valid. Reading or writing
  memory native code has freed, or past its end, is undefined, as in C.
- A `Pointer` or `Reference` posted to a worker arrives as an empty object, as
  every object with a native half does. Post the address, `toBigInt()`, and keep
  the memory reachable on the side that owns it.

*Platform note (Android):* `interop` on `globalThis` has none of these members
(see [Legacy globals](#legacy-globals)).

#### Native classes

An ES class extending a Java class or interface (`class MyView extends
android.view.View {}`) is a native subclass (NativeScript/rfcs#56). Every one
must be decorated with `NativeClass`; the runtime still registers an
undecorated one, with a warning naming it. The runtime registers a class the
first time it is used, reading its options, static members and prototype; code
that runs during that read (a static getter, an accessor on the prototype) and
uses the class throws a `TypeError`.

A class without a constructor of its own is created as its Java class is:
`new MyView(context)` runs the Java constructor those arguments resolve to.
`super(context, attrs)` in a constructor does the same.

A constructor runs for every instance, including the ones Java creates, so a
class that declares one takes a single options object: its own fields when JS
creates the instance, and `[initializer.native]` when Java does. That object is
then either passed on to `super(options)` or replaced by the Java constructor's
arguments:

- `[initializer.native]` is present when Java started the construction, and the
  options then hold nothing else besides `[initializer.args]`, the arguments
  Java constructed with; a constructor typed `Args<T>` sees that key as
  `undefined`, so one that reads them declares their types as `Args<T, I>`.
  `[initializer.native]` is a frozen `{ signature, args }`: the JNI signature of
  the Java constructor that ran, such as `(Landroid/content/Context;)V`, and the
  same array as `[initializer.args]`. Java has already run its constructor, so
  `super(...)` attaches to that instance whatever it is given; arguments other
  than Java's are ignored, with a warning once per class.
- When JS starts the construction, `super(...)` takes the Java constructor's
  arguments positionally, or the options themselves, which run the constructor
  with no parameters. Any object literal is options (`long(...)` and the other
  casts are arguments); its `[initializer.args]`, an array, lists the Java
  constructor's arguments instead: `super({ [initializer.args]: [context] })` is
  `super(context)`. A Java class takes the same object:
  `new android.view.View({ [initializer.args]: [context] })`.

While Java constructs an instance, the first construction of that class to reach
`super()` without Java's options takes Java's instance, so a constructor that
creates another instance of its own class does so after `super()`.

However an instance is created, by JS or by Java, the class's constructor
completes for it once, and the one JS object for its Java object is the instance
that constructor built. A constructor that throws before `super()` can run
again for the same instance: a prebuilt `Service` whose constructor threw is
constructed again at its next `onCreate`, so what a constructor does before
`super()` must be safe to repeat. Under the canary wrapper lifetime
(`"wrapperLifetime": { "mode": "canary" }`), when Java keeps an instance whose
JS object was collected, a later lookup rebuilds that JS object, with the same
class and state, without running the constructor again.

*Platform note (Android):* once a class registers, its Java name is the class
itself, as on iOS: `org.example.MyView === MyView`, so `instanceof`, statics and
`new org.example.MyView(context)` all go through the class. Before then, as for
a class with a `name` that JS has not used yet, the Java name gives the Java
class. `new` through it still creates an instance of the class, as Java would:
it runs the Java constructor those arguments resolve to, then the class's
constructor with `[initializer.native]` for that Java constructor, and returns
the instance. A class generated at runtime, whose name is computed, has no Java
name JS can reach. A member of an `ns:native/android/<package>` namespace is
fixed at its first read: read once the class has registered, it is the class;
read before, it stays the Java class.

*Platform note (Android):* an instance Java creates has no JS object until its
constructor reaches `super()`. JS can still get hold of the Java instance
before then, through a Java field the base constructor set, read by a static
getter during the class's registration or by the constructor before `super()`.
Reaching it then throws a `TypeError`: "The JavaScript object of
`org.example.MyClass` is not available until its constructor calls super()".
If the constructor throws before `super()`, or returns without calling it, an
`error` listener for that error that reaches the instance gets an instance of
the class that its constructor did not initialize: its methods are there, but
those that depend on what the constructor sets up, such as its private fields,
can throw.
When the error reaches Java instead, that object is released, and a later call
that initializes the instance constructs it again.

*Platform note (Android):* a Java constructor that calls a method the class
overrides runs the class's constructor at that call, before the Java
constructor returns, so it can see Java fields not yet set. Those options carry
a `null` signature and no arguments: the Java constructor is still running.
Prebuilt `Application` and `androidx.work` worker subclasses also see a `null`
signature and no arguments. An `Application` initializes when the runtime
starts. A worker initializes in its constructor, on the main thread, without the
constructor's arguments. A prebuilt `Service` initializes in its constructor,
with that constructor's signature and arguments, when the runtime is already
running on its thread, as it is once the app's `Application` has started it,
unless its Java superclass constructor first calls a method the class
overrides, which initializes it at that call as above. Created before that, it
initializes in `onCreate`, or earlier at an override Android calls before it,
such as `attachBaseContext`, with a `null` signature and no arguments.
Initializing at an override needs the runtime running on that thread: without
one, the call throws ("Cannot find runtime for ...").

A class whose Java base has a constructor with no parameters passes the options
on; one whose base has none passes them on only when Java created the instance:

```ts
import { NativeClass, initializer, type Args } from "ns:interop";

@NativeClass({ android: { interfaces: [android.view.View.OnClickListener] } })
class ClickHandler extends java.lang.Object {
  owner?: Owner;
  constructor(options: Args<{ owner: Owner }>) {
    super(options);
    if (!options[initializer.native]) this.owner = options.owner;
  }
  onClick(view: android.view.View) {}
}
new ClickHandler({ owner });

@NativeClass()
class Badge extends android.widget.TextView {
  label = "";
  constructor(options: Args<{ context: android.content.Context; label: string }>) {
    if (options[initializer.native]) {
      super(options);
    } else {
      super(options.context);
      this.label = options.label;
    }
  }
}
new Badge({ context, label: "new" });
```

The generated Android typings check this: a subclass's constructor must accept
the options Java passes, and `super(options)` from JS type-checks only over a
base with a constructor without parameters.

A class Java creates by name, such as an activity, needs no constructor:

```ts
@NativeClass({ name: "org.example.MainActivity" })
class MainActivity extends androidx.appcompat.app.AppCompatActivity {
  onCreate(savedInstanceState: android.os.Bundle) {
    super.onCreate(savedInstanceState);
  }
}
```

Options:

| option | Android |
|---|---|
| `name` | The Java class's fully qualified name. Set it for a class Java creates by name: an activity or service the manifest lists, a fragment Android restores. Without it the runtime names the class after where it is defined. |
| `android.interfaces` | Java interfaces the class implements besides what it extends. Deprecated, but still read when this option is absent, with a warning: a `static interfaces` array, and the prototype `interfaces` that `@Interfaces` sets. With this option set, those are ignored, also with a warning. Changing a class's interfaces after it is defined is undefined behavior. |
| `eager` | Registers the class when it is defined rather than on first use. |
| `id` | Reserved for tooling; checked to be a string. |

The Java class of an ES class that extends another ES class extends that
class's Java class. Extending another ES class is supported on a best-effort
basis only, and that support may be dropped at any time; the static binding
generator does not prebuild such a class. A class may not define `init`, the
constructor hook `extend()` classes use.

The static binding generator prebuilds a decorated class into the APK when it
can read it from the compiled script: the base a Java type it can name, the
options as object and array literals (in place, held by constants, or spread
from constants of the same file), the methods plainly named. The runtime checks the prebuilt class when the class
registers and generates the class instead if it differs. It warns about each native
subclass it does not prebuild and why; the runtime generates those classes
when they are first used, which a class Java creates by name before any script
runs cannot wait for. Classes extending another ES class are always generated
at runtime.

### `ns:interop/android`

Java-specific interop helpers. Android only: on other platforms the specifier
is not registered and fails like any unknown builtin.

| export | description |
|---|---|
| `long(x)`, `byte(x)`, `short(x)`, `char(x)`, `float(x)`, `double(x)` | Mark a JS value as the named Java primitive, for overload resolution and argument conversion: `method(long("123456789012"))` picks the `long` overload and passes the full 64-bit value. Each takes exactly one argument. |
| `newJavaArray(type, length)` | Creates a Java array of `length` elements. `type` is a primitive type name (`"int"`, `"char"`, `"boolean"`, …), a fully qualified Java class name (`"java.lang.String"`), or a Java class constructor (`java.lang.String`). Throws on any other arity, a non-integer or negative length, or a class name that does not resolve. |

```js
import { long, newJavaArray } from "ns:interop/android";

const bytes = newJavaArray("byte", 1024); // byte[1024]
const names = newJavaArray(java.lang.String, 3); // String[3]
someJavaObject.setTimestamp(long(Date.now()));
```

Its typings also export `JavaArray<T>`, the type of a Java array
(`{ length: number; [index: number]: T }`), which the generated Android
typings use for every array parameter and return value.

### Legacy globals

Before these modules existed the same functions were reachable only as
globals, and app code and `@nativescript/core` read them at module top level.
They remain, installed before any app code runs, as **aliases of the module
exports** — the very same function objects, per realm:

| global | module export |
|---|---|
| `interop.escapeException` | `ns:runtime`'s `escapeException` |
| `long`, `byte`, `short`, `char`, `float`, `double` (Android) | `ns:interop/android`'s members of those names |
| `Array.create` (Android) | `ns:interop/android`'s `newJavaArray` |

The global `interop` object, the cast globals and `Array.create` are ordinary
writable, enumerable, configurable data properties. On Android the global
`interop` has two members, `escapeException` and `ns:interop`'s
`initializer`; it is a plain object, not the `ns:interop` namespace. The global
`NativeClass` is `ns:interop`'s, non-enumerable. New code should import from
the modules.

### `ns:native`

Native APIs as modules (RFC rfcs#58). **Experimental.**

`ns:native` is the base module, with three exports:

| export | description |
|---|---|
| `namespace(specifier)` | The namespace object for `ns:native/<platform>/<namespace>`. |
| `resolve(specifier)` | The value of `ns:native/<platform>/<namespace>/<Name>`; throws an `Error` naming why when the namespace doesn't export it. |
| `tryResolve(specifier)` | The same value, or `undefined` when it is absent. |

```js
const { namespace, resolve, tryResolve } = require("ns:native");

const widgets = namespace("ns:native/android/android.widget");
const button = new widgets.Button(context);

const onClick = resolve("ns:native/android/android.view/View.OnClickListener");
const RecyclerView = tryResolve("ns:native/android/androidx.recyclerview.widget/RecyclerView"); // undefined unless the app bundles it
```

#### Specifiers

```
ns:native/<platform>/<namespace>          a namespace
ns:native/<platform>/<namespace>/<Name>   a single symbol (resolve() and tryResolve() only)
ns:native/shared/<library>                the C library the running platform has under that name
```

- On Android a namespace is a JVM package (`android.view`, `java.util`, the
  app's own packages), Java and Kotlin declarations alike, or a
  [C library](#c-libraries). On iOS it is a
  clang module (`Foundation`, `UIKit`); `ios`, `visionos` and `macos` all name
  the running target's metadata there.
- A symbol is the last `/` segment. A nested type is `Outer.Inner`, as many
  levels deep as it nests: `ns:native/android/android.view/View.OnClickListener`.
- Any other platform segment (`ios` on Android, `windows`, ...) is well
  formed: its namespace exists, and every name in it is absent.
- `ns:native/<platform>` alone, an empty segment, or a symbol specifier passed
  to `namespace()` or imported is an error: a `TypeError` from the functions,
  an `Error` from `require()` and `import`.

#### Namespace objects

A namespace object is a lazy, read-only view over the runtime's binding cache:

- One object per namespace and realm. `namespace()`, `require()` of the
  namespace specifier, and the namespace module's `default` export are all the
  same object.
- A member is the very value the global of that name holds:
  `namespace("ns:native/android/android.view").View === android.view.View`,
  and `resolve("ns:native/android/android.view/View.OnClickListener") ===
  android.view.View.OnClickListener`. Members are bound on first read and kept
  as non-enumerable, read-only, non-configurable own properties.
- A name the namespace doesn't export, one absent from the running app's
  metadata, and one whose native symbol or class the process lacks all read
  as `undefined`. So does every name of a namespace the metadata has no entry for,
  and of another platform's namespace.
- `in` and `hasOwnProperty` report `true` exactly for native names that read
  as a value. The object enumerates nothing: `Object.keys()` lists no members,
  touched or not.
- Its prototype is `Object.prototype`, which can't be replaced. Names it
  inherits from there (`toString`, `hasOwnProperty`) read as those functions
  and are `in` the object, but are not own properties.
- Assigning, defining or deleting a member, touched or not, and assigning or
  defining an index, fails (a `TypeError` in strict code).
  `Object.freeze()` and `Object.preventExtensions()` throw a `TypeError`: the
  object stays extensible so members can bind on first read.

#### As modules

`import widgets from "ns:native/android/android.widget"` and `await import(...)`
load a module whose only export is `default`, the namespace object. Named
imports from a namespace (`import { Button } from "ns:native/android/android.widget"`)
are the bundler's to lower to `namespace()` reads; the runtime module has no
named exports, so unlowered code fails to link.

*Platform note (Android):* a package exports the classes and interfaces it
declares directly: never a subpackage (`namespace("ns:native/android/android").view`
is `undefined`), and never a name containing `$`. Nested types are reached
from their outer type, through `resolve()` or a property read. A Kotlin
companion is the nested name it has in Kotlin source:
`resolve(".../KotlinClassWithCompanion.Companion")` is the companion object,
as `KotlinClassWithCompanion.Companion` is, while the `Outer$Companion` class
itself is not exported. Only types in the static metadata resolve, as for the
global package objects; a type the metadata lists but the device lacks (one
from a later API level) reads as `undefined` here, where the global's package
property throws.

#### C libraries

*Platform note (Android):* a C library is an `ns:native` namespace of its own,
`ns:native/android/<library>`. Its functions, variables, enums and constants are
the namespace's members. None of them is a global, and nothing of a library is
loaded before one of its functions or variables is read.

```js
const { namespace } = require("ns:native");
const sqlite = namespace("ns:native/android/sqlite3");
sqlite.sqlite3_libversion_number() === sqlite.SQLITE_VERSION_NUMBER;
```

Nothing is there until the app or a plugin declares it, the NDK's libraries
included. The declaration is `native-libraries.json`, in an app's
`App_Resources/Android/` or in a plugin's `platforms/android/`:

```json
{
  "libraries": {
    "sqlite3": {
      "library": "libsqlite3.so",
      "headers": ["sqlite3.h"]
    },
    "mylib": {
      "sources": ["sources/mylib.c"],
      "headers": ["mylib.h"]
    },
    "liblog": {}
  }
}
```

| Key | |
|---|---|
| `library` | The `.so` that exports the functions. The app has to ship it: in an AAR, or in a folder of `jniLibs`. With `sources` it is optional: the name of the file to compile, `lib<name>.so` by default. |
| `sources` | The C files to compile into the `.so`, instead of shipping one: see below. Their paths are relative to `native-libraries.json`. |
| `headers` | Headers to read, as written in an `#include <>`. They are looked up in the folder `include` next to `native-libraries.json`, then among the NDK's. |
| `exports` | Optional: patterns for other headers whose declarations count as the library's, for one that only includes others. `"curl/*.h"`; `**` also matches folders. |
| `defines` | Optional: macros to define, as `"SQLITE_HAS_CODEC"` or `"NAME=value"`, for headers that hide functions behind them. `sources` are compiled with them too. |

- A library exports what its `headers` declare, not what those include.
- They are read in order, as one file would include them. A plugin that ships
  the header with its library's build options can list that first instead of
  repeating them in `defines`.
- A library of the NDK needs only its name, that of its `.so`: `"liblog": {}`,
  `"libvulkan": {}`. The build error for an unknown one lists them.
- Names have ASCII letters, digits, `_` and `-`, and start with a letter or `_`.
  Two different libraries can't have one name, nor can a library have that of a
  Java package such as `java`: the build fails. Any number of plugins can declare
  the same library of the NDK, but two that each ship a library of one name
  clash, even if it is the same one.
- The app's build reads the headers for each ABI it builds. That needs no NDK: the
  first build with a declared library downloads about 30 MB, the
  [generator](https://github.com/NativeScript/metadata-generator) with the
  headers of the NDK. Without a declaration nothing is downloaded.
- When the build writes typings (`generateTypings`), `ns:native/android/<library>`
  is among them, except in the `global` format. They describe arm64: a few types
  differ on 32-bit ABIs, such as Vulkan's handles. `shared` names have none.

With `sources`, the app's build compiles the library for the same ABIs, a
plugin's as well as the app's own:

- It takes the NDK, of the version `android.ndkVersion` has in `app.gradle` or
  else the Android Gradle plugin's default. It has to be installed: the build
  doesn't download it, and its error says which one is missing.
- An `#include` finds the files next to the C file and those in `include`.
  Changes to any `.c`, `.h`, `.inc`, `.inl` or `.def` file in the folder of
  `native-libraries.json` compile the library again.
- Macros that change a struct or hide a function belong in `defines`, which both
  the C files and the metadata get. A header with build options that is only
  listed in `headers` doesn't reach the C files unless they include it.
- The library is linked to those of the NDK that it uses, at the app's
  `minSdkVersion`. A function that is nowhere to be found fails the build. It is
  compiled with `-O2` in every build type, and supports 16 KB pages.
- Only C is compiled. For C++, for other flags or for a build system of its own,
  build the `.so` as for any Android app and declare it as a `library`.
- Don't put the C files of a plugin in a folder named `cpp`: the CLI takes that
  for the sources of an AAR.

The build puts the metadata in the assets `metadata/native/<abi>/<library>.bin`.
Without it every name of the namespace reads as `undefined`, as does
a name that the headers don't declare, that the `.so` doesn't export or that
the runtime can't call; `resolve()` throws an error that says which.

- `<library>` is the name the library was declared with, not that of its `.so`.
  An app can have several libraries that export the same functions, such as two
  SQLites: each has its own name and `.so`, and calls its own functions.
- `ns:native/shared/<library>` is the same namespace object, and never a JVM
  package. On iOS it is the clang module of that name, so code for both
  platforms can use it for a library that has one name on both. It promises the
  name only: the functions are those each platform's library has.

How values convert:

| C | JS passes | JS gets |
|---|---|---|
| integers, enums | a number, a boolean or a bigint, truncated and clamped to the type; `NaN` is 0 | a number; a bigint for a 64-bit value outside the safe integers |
| `float`, `double` | a number or a boolean | a number |
| `bool` | a boolean, a number or a bigint | a boolean |
| `char *` | a string, copied for the duration of the call as UTF-8, or anything a pointer takes | a `Reference` to its bytes, or `null`; `stringFromCString()` reads the text |
| `struct S`, `union U` | one of its instances, or an object with any of its fields | an instance, a copy of its own |
| `T *` | a `Pointer`, a `Reference`, an `ArrayBuffer` or a view of one; for a struct also an instance, or an object with its fields, which is copied for the duration of the call | a `Reference`, or a `Pointer` for `void *` and opaque types; `null` for a null pointer |
| a function pointer | a function, a `FunctionReference`, a native function or a `Pointer` | a function |

- `null`, `undefined` and a missing argument are zero or a null pointer; extra
  arguments are ignored. Any other value a parameter can't take throws a
  `TypeError` that names the function and the argument.
- A string argument is gone when the call returns: a pointer to it that the
  function stored or returned must not be used after that. Where the library
  can be told to copy it, tell it to: `SQLITE_TRANSIENT`, a cast that is no
  constant, is `new interop.Pointer(-1)`. Otherwise allocate memory for it and
  keep that.
- A C variable is read each time the namespace's member is.
- Functions with variable arguments are not supported yet.

A struct or union is a constructor:

```js
const { VkExtent2D } = namespace("ns:native/android/libvulkan");
const extent = new VkExtent2D({ width: 640, height: 480 });
extent.width = 1280;
```

- `new S(fields)` takes any of the fields and leaves the others zero. `new S()`
  is all zero, and `new S(other)` copies another instance or the memory at a
  `Pointer`.
- `S(pointer)`, without `new`, is a view: it reads and writes the memory at the
  pointer, which has to stay allocated unless JS allocated it. It takes a
  `Reference` or a buffer too, which it keeps reachable.
- An `ArrayBuffer` that JS transfers, to a worker for example, keeps its old
  memory for the structs and pointers already made from it. A resizable buffer
  can't be used as native memory: pass a copy, `buffer.slice()`.
- A field that is a struct or an array is a view into its parent, so
  `line.start.x = 1` changes `line`. Assigning to one copies the value in. An
  assignment that throws leaves the struct as it was.
- The fields of an unnamed member are its parent's, as in C. A bitfield clamps
  as an integer type of its width does. An array field takes an array, which
  can be shorter, or a typed array. An index past its end throws a
  `RangeError`; for a C array that goes on after its declared length, make a
  `Reference` from `handleof()` the field. One declared with length 0, an older
  way to end a struct with an array of any length, has no end the runtime knows:
  as in C, only use the elements that are there.
- A pointer or string stored in a field stays valid for as long as the struct
  does, and for as long as a copy of it that JS made. When C keeps the struct's
  address, keep the struct reachable; when C copies the struct, keep what it
  points to. In a struct that is a variable of the library, it stays valid until
  something else is stored in the field.
- `S.equals(a, b)` compares the fields, not the bytes between them.
- A struct that ends in an array of unspecified length, or whose declaration
  sets an alignment of its own, can only be used through a pointer. Functions
  that take one by value read as `undefined`, and `resolve()` says why.

Functions that native code calls:

- A plain function can be called until the call it was passed to returns. One
  the library keeps, such as a listener, has to be a `FunctionReference` that JS
  keeps reachable for as long as the library may call it.
- What the function throws stops JS from being called again during that native
  call, and the native call throws it when it returns. Native code itself goes on, with 0
  as the function's result.
- Called on a thread that does not run the runtime, a function that returns
  nothing runs later on the runtime's thread, with the arguments copied but not
  what they point at. One that returns a value is not called, native code gets 0
  and the runtime logs why.
- A call to a function that is gone is dropped with a log line. That is a help
  in finding the mistake, not something to rely on: the runtime keeps the code of
  only the last few hundred such functions, and a call to an older one is
  undefined, as in C.

*Platform note (Android, prebuilt classes):* the static binding generator
prebuilds, as far as it can tell from the bundle alone, the class of a
`.extend()`, of a TypeScript class compiled to ES5 (`__extends`, with
`@JavaProxy` and `@Interfaces`), of an `interfaces: [...]` list and of a
`new Interface({...})`, the same way whether the type is a global
(`android.view.View`) or reached through `ns:native`. Any class it does not
prebuild, the runtime generates when the app first uses it, so what the
generator misses mostly costs startup time, with these exceptions:

- A final class, or one without a constructor a subclass can call, cannot be
  extended at runtime either: such an extend needs a change to the code.
- A generated class exists only once the script has run, so Android cannot
  create it before that, as it does an activity or another component the
  manifest names. If the runtime cannot add the class to the app's class
  loader, it loads it through a class loader of its own: JavaScript can use
  it, but `Class.forName` with the app's class loader cannot find it.

What the generator reads:

- It reads specifiers that are static: a string literal, a template literal
  without substitutions, or a `const` declared in the same file with one, for
  `namespace()`, `resolve()`, `tryResolve()`, `require()`, `import` and
  `import()` alike.
- It follows the module through `require()`, static and dynamic `import`
  (namespace, default and named imports of `ns:native`), local constants and
  `var`s that are never reassigned, destructuring (`const { View, View: V } =
  namespace(...)`), member reads, nested types (`View.OnClickListener` names
  `android.view.View$OnClickListener`, as the global does), `(0, x.namespace)(...)`,
  and webpack's externals in development and production builds, CommonJS or ES
  module output.
- It does not follow values through function parameters, other files, or
  computed member names.
- It binds nothing where the app reads `undefined`: the module namespace object
  of an `ns:native/<platform>/<namespace>` module has only `default`, as at
  runtime, so a type read from it (`import * as view from ...; view.View`, or
  `require(...).View` in webpack's ES module output, which hands `require()` the
  namespace object) is `undefined` on the device. So are the members of the
  objects TypeScript's `__importStar` and `__importDefault` make of a
  namespace, whose members are not enumerable, and those of the object webpack's
  `import()` makes in CommonJS output, which copies only the members something
  read before it ran. Read the type from `.default`, or use a default import.

The runtime checks a prebuilt class against the JavaScript class before using
it: an anonymous class must have the base, the interfaces and the members the
script gives it, and no other interfaces or overrides, and a named one
(`.extend("a.b.C", {...})`, `@JavaProxy`) the base class and interfaces. When
they differ it logs a warning and generates the class instead. A named class
that implements interfaces the script does not list is still used, with a
warning, since Android may create it by its name; Java calls to those
interfaces' methods fail unless the script defines them. A named class generated this way is named `a.b.C_runtime`:
the APK's `a.b.C` still answers every Java lookup of `a.b.C`, so Android keeps
creating that class for a component the manifest names. Such an instance gets
the JavaScript implementation only when the prebuilt class extends the
script's base class (or a subclass of it) and implements every interface the
script lists; otherwise creating it fails.

The build warns only where the generator found the base class on its classpath
and still cannot prebuild the class as the script defines it: an anonymous
implementation with a spread or computed member, class syntax without
`@NativeClass`, a final class or one without a constructor it can extend, and
overrides it cannot generate. A named class (`.extend("a.b.C", {...})`,
`@JavaProxy`) with a spread or computed member is still prebuilt, since Android
may create it by its name before any script runs, but only with the members the
generator can name: Java does not call an override defined through the spread
or computed member, and the build warns about it. Define such overrides as
members with plain names. The Gradle build shows these warnings as
`runSbg: Warning: ...` lines, even with `--quiet`.

To see every class the runtime generates because none was prebuilt, set
`"android": { "warnRuntimeGeneratedClasses": true }` in the app's
`package.json`. A debug build then logs a warning for each such class, once,
naming it, its base class and interfaces, and the call site. An interface
implemented with `java.lang.reflect.Proxy` (the `interfaceProxies` option)
gets no warning: no class is generated for it. The option is off by
default because an app served from a development server (HMR) has no prebuilt
classes at all; release builds never log it.

*Platform note (iOS):* a namespace exports what its module declares plus
everything the modules it re-exports declare, as clang and Swift see it, and
the generator records each module's re-exports in the metadata.
`ns:native/shared/<library>` resolves against the target's own metadata. A
class the metadata lists but the process lacks reads as `undefined` here,
where the global holds a constructor whose `new` throws.

*Platform note:* `namespace()` and `resolve()` share the lazy binding cache
with the global objects, so whichever path reaches an entry first creates its
value, and the extras the global path installs (on Android, an interface's
`Symbol.hasInstance` and `org.json.JSONObject.from`) are there either way. The
namespace modules are not registry rows: the module resolver serves any
`ns:native/` specifier from that one family, so they are not listed among the
rows below.

### `ns:module`

The module-loader control surface: import-map vocabulary, registry
invalidation, and the `createRequire` family. It is pure mechanism — every
policy concern (boot orchestration, hot-update protocols, full reload, CSS
apply, worker teardown) belongs to whatever tooling drives it.

| export | description |
|---|---|
| `configureLoader(config)` | Installs loader policy for the calling isolate. Sections: `importMap` (`imports` + `scopes`), `volatilePatterns` (URL substrings re-requested on every import instead of reused from the registry; see [HTTP caching](#http-caching)), `canonicalization` (registry-keying vocabulary). Each **present** section replaces its state wholesale, an empty array included. Throws `TypeError` on any malformed input, having validated the whole config first, so a rejected call installs nothing. |
| `invalidateModules(urls)` | Evicts the given URLs (canonicalized) from the module registry, so the next import of each requests it again. That request is an ordinary one: the server's caching headers decide whether a cache may answer it; see [HTTP caching](#http-caching). Takes an array of strings; throws `TypeError` otherwise. |
| `getLoadedModuleUrls()` | The URL-like keys currently in the module registry, as an array of strings (used to compute full-reload eviction sets). |
| `setHttpCacheEnabled(enabled)` | Turns the HTTP module cache on or off for the whole process: every isolate, workers included, from each one's next fetch on. Throws `TypeError` unless `enabled` is a boolean. See [Turning the cache off and clearing it](#turning-the-cache-off-and-clearing-it). |
| `clearHttpCache()` | Wipes the HTTP module cache before returning. See [Turning the cache off and clearing it](#turning-the-cache-off-and-clearing-it). |
| `createRequire(filenameOrURL)` | A `require` resolving against `filenameOrURL`'s directory (a trailing slash names the directory itself). Accepts an absolute path string, a `file:` URL string, or a URL object; anything else throws `TypeError`, and an `http(s)` base is refused outright because `require()` of a dev-served module is not supported — import those. ES module graphs load under Node's `require(esm)` rule: a graph containing top-level await is refused before it evaluates. |
| `createPumpingRequire(filenameOrURL, options?)` | Same argument contract and same resolution, but an ES module graph with top-level await is evaluated by driving the loop until it settles, instead of being refused. **Callable only from a task context.** See [Pumping requires](#pumping-requires). |

`ns:module` (loader policy — structured, installed ahead of traffic) is
deliberately separate from `ns:runtime` (live key-value runtime flags via
`setConfig`/`getConfig`).

Both functions validate their arguments and throw `TypeError` on anything
malformed — the behavior WebIDL gives a web API and `ERR_INVALID_ARG_TYPE`
gives a Node one. Nothing is silently skipped or filtered: a mistyped section
or a typo'd key is a caller bug, and reporting it is what keeps it from
becoming a config that quietly does nothing.

| condition | message |
|---|---|
| missing or non-object config | `configureLoader expects a config object` |
| a key other than the three sections | `configureLoader: unknown option '<key>'` |
| `volatilePatterns` not an array | `configureLoader: volatilePatterns must be an array of strings` |
| a non-string in `volatilePatterns` | `configureLoader: volatilePatterns[<index>] must be a string` |
| `canonicalization` not an object | `configureLoader: canonicalization must be an object` |
| a `canonicalization` sub-key not an array | `configureLoader: canonicalization.<key> must be an array of strings` |
| a non-string in a `canonicalization` sub-key | `configureLoader: canonicalization.<key>[<index>] must be a string` |
| `invalidateModules` argument not an array | `invalidateModules expects an array of URL strings` |
| a non-string in that array | `invalidateModules: urls[<index>] must be a string` |
| `setHttpCacheEnabled` argument not a boolean | `setHttpCacheEnabled expects a boolean` |

`configureLoader` validates the **entire** config — every section plus the key
names — before installing any of it. A call that throws therefore leaves all
three sections exactly as they were: the atomicity the import map alone used to
have now covers the whole call, so a config that is half-right cannot land
half-applied.

"Replaces its state wholesale" is keyed on a section being **present**, not on
its contents: `volatilePatterns: []` clears the list, and an absent section is
left alone. `undefined` counts as absent, so spreading an optional section is
safe.

```js
const { configureLoader, getLoadedModuleUrls, invalidateModules } =
  require("ns:module");

configureLoader({
  importMap: {
    imports: {
      "lodash": "http://localhost:8080/vendor/lodash.mjs",
      "@scope/pkg/": "http://localhost:8080/pkg/",
    },
  },
  volatilePatterns: ["/@ns/"],
});

// Later: drop everything the server says changed, so the next import refetches.
const stale = getLoadedModuleUrls().filter((url) => url.includes("/src/"));
invalidateModules(stale);
```

`getLoadedModuleUrls()` reports the **URL-like** keys only: `blob:` URLs and
http(s) URLs. A file module, keyed by its filesystem path and any query it was
imported with, is never in the result, even when that query holds `://`, so the
eviction set a dev client computes from it covers served modules rather than
the app's own bundled files.

`createRequire` gives a module-relative `require` from anywhere, including an
ES module that has no `__filename`:

```js
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const config = require("./config.json");
const helper = require("./helpers/format.js");
```

Neither require implements `require.resolve`, `require.cache`, or
`require.main`. They are **absent** rather than throwing, so a feature check
works; adding them is a change to this specification first.

Debug builds additionally carry `canonicalizeHttpUrlKey(url)`, a pure test
diagnostic that takes a string and throws
`canonicalizeHttpUrlKey expects a URL string` otherwise, and
`remoteUrlMatchesAllowlist(url, entries)`, which returns whether a release
build with `allowRemoteModules` on would fetch `url` under a
`security.remoteModuleAllowlist` of `entries` (`true` for `[]`) and throws
`remoteUrlMatchesAllowlist expects a URL string and an array of strings`
otherwise, and `streamedCompileStats()`, which returns process-wide counts of
how HTTP module bodies large enough for a background compile were compiled
(`finalized`, `discarded` after another walk registered the same key first,
`fellBack` to the JS thread), the background compiles `running` now, and the
isolate teardowns that waited one out (`teardownWaits`), and
`httpFetchDiagnostics(url)`, which returns how the loader would fetch `url`:
the active `transport` (`"okhttp"` or `"platform"`, see
[HTTP caching](#http-caching)), its `hostClass` (`"loopback"` or `"remote"`,
see [Fetch concurrency](#fetch-concurrency)) and that class's `concurrency`, and
throws `httpFetchDiagnostics expects a URL string` otherwise, and
`forcePlatformHttpTransport(force)`, which makes every isolate's later module
fetches use the platform transport even when the app ships OkHttp (`false`
undoes it) and throws `forcePlatformHttpTransport expects a boolean`
otherwise; release builds omit all five. Missing members are simply absent — never
present-but-throwing — so feature checks work. The module is registered in
every build: the security boundary for remote module loading sits at the
network layer (`security.allowRemoteModules` in nativescript.config, enforced
by the HTTP loader), not at the module registry and not at `ns:runtime`.

A `security.remoteModuleAllowlist` array with at least one item is in force:
a URL is fetched only when an entry matches it as a prefix ending at `/`, `?`,
`#` or the end of the URL. When the key is absent, not an array, or an empty
array, every URL is allowed. An item that is not a string, is empty, or is not
valid Unicode matches nothing but still keeps the list in force.

#### Import maps and scopes

`importMap` takes the WHATWG shape:

```js
const { configureLoader } = require("ns:module");

configureLoader({
  importMap: {
    imports: {
      "lodash": "http://host/vendor/lodash.mjs",
      "@scope/pkg/": "http://host/pkg/",
    },
    scopes: {
      "http://host/legacy/": { "lodash": "http://host/vendor/lodash-3.mjs" },
    },
  },
});
```

Within any one section, a specifier matches exactly first, then against the
longest trailing-slash key, whose remainder is appended to the target. A key
ending in `/` must have a target ending in `/`.

A **scope key is matched as a plain prefix of the importing module's canonical
registry key** — an absolute `http(s)` URL for a served module, or a canonical
absolute path for a file on disk, without the query a file module may have been
imported with. That key is this runtime's analogue of the
web's resolved referrer URL, which is what scope prefixes match in a browser.
An `http(s)` scope key is spelled the way registry keys are (see
[Registry canonicalization](#registry-canonicalization)) when the map is
installed, ending in `/` exactly when it is written so. End a scope key with
`/` to keep it on a directory boundary. Resolution
consults the most specific matching scope first (longest prefix wins), then
progressively less specific ones, then `imports` — so a scope can override a
global mapping for one subtree and fall through to it everywhere else. The
synchronous resolver, the graph walk, and `import()` all resolve through the
same cascade. The map rewrites only the specifiers a module imports, never the
importing module's own URL.

The whole map is parsed and validated before any of it is installed: a
rejected map throws a `TypeError` out of `configureLoader` and the previously
installed map keeps resolving, so a typo in an update cannot empty a live
session's vocabulary. Every message is prefixed `configureLoader: `.

| condition | message (after the `configureLoader: ` prefix) |
|---|---|
| `importMap` is neither an object nor a non-empty string | `importMap must be an object or a JSON string` |
| empty JSON | `an import map must be a non-empty JSON object` |
| unparseable JSON | `an import map must be valid JSON: <detail>` |
| JSON that is not an object | `an import map must be a JSON object` |
| any import-map section other than `imports`/`scopes` | `unsupported import-map section '<name>'; only "imports" and "scopes" are supported` |
| `imports` is not an object | `the "imports" section must be an object` |
| `scopes` is not an object | `the "scopes" section must be an object` |
| non-string scope key, or one with a lone surrogate | `scopes: every scope key must be a string` |
| empty scope key | `scopes: a scope key must not be empty` |
| a scope's value is not an object | `scopes: the map for scope '<scope>' must be an object` |

Inside either section — labelled `imports` or `scope '<scope>'`:

| condition | message |
|---|---|
| non-string specifier key, or one with a lone surrogate | `<section>: every key must be a string` |
| empty specifier key | `<section>: a specifier key must not be empty` |
| non-string target, or one with a lone surrogate | `<section>: the target for '<specifier>' must be a string` |
| empty target | `<section>: the target for '<specifier>' must not be empty` |
| target containing U+0000 | `<section>: the target for '<specifier>' must not contain U+0000` |
| trailing-slash key, non-trailing-slash target | `<section>: the target for '<specifier>' must end with '/' because the specifier key does` |

#### Registry canonicalization

The registry keys modules by a canonical URL. Before the vocabulary applies,
an absolute http(s) URL is spelled by the WHATWG URL parser with its authority
as written, whichever way it arrives — a specifier from any importer, an
import-map target, or `invalidateModules` — so `HTTP://host/a/../x.js` and
`http:/host/x.js` key as `http://host/x.js`. The mechanism — fragment strip,
cache-buster param drop, param sort — is the runtime's; the *vocabulary* is
server policy, supplied here:

| key | meaning |
|---|---|
| `stripParams` | query param names that are pure cache busters and are dropped for dev endpoints (e.g. `t`, `v`, `import`) |
| `forPathPrefixes` | path prefixes (starts-with) identifying the dev endpoints whose query may be normalized (e.g. `/ns/`, `/@id/`) |
| `preserveQueryFor` | path substrings whose query **is** the module identity and must be preserved verbatim (e.g. `/@ng/component`) |

```js
const { configureLoader } = require("ns:module");

configureLoader({
  canonicalization: {
    stripParams: ["t", "v", "import"],
    forPathPrefixes: ["/ns/", "/@id/"],
    preserveQueryFor: ["/@ng/component"],
  },
});
```

Presence of the `canonicalization` object marks the vocabulary as configured
and replaces the built-in fallback entirely; empty arrays are honored as
explicit policy. `preserveQueryFor` is checked before the dev-endpoint prefix
test, so a path that matches both keeps its query.

#### Reconfiguration and workers

The loader vocabulary is **per-isolate**: `configureLoader` writes the isolate
that calls it and nothing is shared between isolates, so no lock guards it.

A worker receives a **copy** of its parent's vocabulary, captured on the
parent's thread while the worker spawns and installed on the worker's isolate
before it loads its first module. That copy is a snapshot: reconfiguring the
parent afterwards leaves running workers on the vocabulary they started with.

Normatively: **tooling that reconfigures loader vocabulary must restart
workers for the change to reach them.** A worker started after the
`configureLoader` call resolves through the new vocabulary; a live worker
never observes a later reconfiguration.

### `ns:url`

The runtime's own `URL` and `URLSearchParams`, reachable by specifier, plus
the two path/URL converters. Its export set is exactly `node:url`'s, so that
shim re-exports every member unchanged. **Experimental.**

| export | description |
|---|---|
| `URL` | The runtime's `URL` constructor: the very function the global of that name was created with, so `require("ns:url").URL === globalThis.URL` unless the app has reassigned the global. `toJSON()` returns `href`, as WHATWG specifies, so `JSON.stringify(url)` is the href string. |
| `URLSearchParams` | Likewise the runtime's `URLSearchParams` constructor. |
| `fileURLToPath(url)` | Converts a `file:` or `app:` URL (a string, or any object with a string `href`, so a `URL` from another realm works) to an absolute path, percent-decoding it. |
| `pathToFileURL(path)` | Converts an absolute path to a `file:` URL, returning this module's `URL`. |

`URLPattern` stays a global only: Node's `node:url` has no counterpart, and
nothing in the module needs it.

The module exists so that typed code can name the URL classes without
depending on what `globalThis.URL` resolves to in the program's type
environment. The iOS runtime's `types/ns-url.d.ts` declares it, along with
the global `URL` and `URLSearchParams`; Android adds nothing to that surface,
so this package ships no declaration of its own for it.

The converters parse through the module's own `URL`, so `file://localhost/x` is
accepted (the URL spec folds a `localhost` authority to none) while any other
host throws, and the query and fragment are never part of the path.
`fileURLToPath` rejects any other scheme and rejects `%2F` in the path
rather than decoding a separator into it. An `app:` URL (`app:///<path below
the app root>`, the runtime's name for an app file, also taken by `import`,
`require` and `new Worker`) converts to the file's real path in every origin
mode, so the result works with file APIs; Node accepts only `file:`. A
`file:` URL in the runtime's own spelling of an app file (the `/app` virtual
root, so iOS's default `import.meta.url`) gives the real path the same way,
and every result is the canonical path `require.resolve` gives. Its host
must be empty or `localhost` too: `app://images/x.png` names no file, where
`app:///images/x.png` does. A trailing `/` is kept, as for `file:`. `pathToFileURL` returns a real `URL`
and requires an **absolute** path: Node resolves a relative one against the
process working directory, and there is no such thing here.

```js
const { fileURLToPath, pathToFileURL } = require("ns:url");

fileURLToPath("file:///data/src/main.js"); // "/data/src/main.js"
fileURLToPath("file://localhost/data/a.js"); // "/data/a.js"
fileURLToPath("file:///data/a.js?v=2#frag"); // "/data/a.js"
fileURLToPath("app:///images/logo.png"); // "<app root>/images/logo.png"
fileURLToPath("file:///app/images/logo.png"); // the same file

pathToFileURL("/app/my file.js").href; // "file:///app/my%20file.js"
```

Its `TypeError` messages are Node's:

| condition | message |
|---|---|
| argument is neither a string nor a URL-like object, or is unparseable | `The "path" argument must be of type string or an instance of URL.` |
| a scheme other than `file:` and `app:` | `The URL must be of scheme file` |
| an `app:` URL with an opaque path (`app:x.png`) | `File URL path must be absolute` |
| a host other than `localhost` or empty | `File URL host must be "localhost" or empty` |
| `%2F` in the path | `File URL path must not include encoded / characters` |
| `pathToFileURL` given a non-string | `The "path" argument must be of type string.` |
| `pathToFileURL` given a relative path | `The "path" argument must be an absolute path.` |

### `ns:worker_threads`

The runtime's own `Worker`, reachable by specifier; the `node:worker_threads`
shim adapts it. **Experimental.**

| export | description |
|---|---|
| `Worker` | The runtime's `Worker` constructor: the very function the global of that name was created with, so `require("ns:worker_threads").Worker === globalThis.Worker` unless the app has reassigned the global. Its constructor options — `android.priority` and Node's `resourceLimits` — are described in [worker-threads.md](worker-threads.md#worker-options). |

```js
import { Worker } from "ns:worker_threads";

const worker = new Worker("./heavy.js", {
  android: { priority: "lessFavorable" },
  resourceLimits: { maxOldGenerationSizeMb: 64 },
});
```

The module exists so that typed code can name the runtime's constructor and
its options without depending on what `globalThis.Worker` resolves to in the
program's type environment. The iOS runtime's `types/ns-worker-threads.d.ts`
declares the module, its cross-platform options and the global `Worker`; this
package's `types/ns-worker-threads-android.d.ts` adds `android` (and the
deprecated `androidPriority`) to both the module's and the global
`WorkerOptions`, merging with those declarations rather than restating them.
Cross-platform code can pass `ios` and `android` together: each runtime reads
its own object and ignores the other's.

### `ns:inspector`

Inspector protocol domains served from JavaScript to every connected client
(DevTools windows, CDP scripts), by any number of independent parties: the
app, `@nativescript/core`, plugins. **Experimental.** Available on iOS and
Android, with the same behavior.

| export | description |
|---|---|
| `provide(domain, options?)` | Serves `domain`: the runtime answers its `enable` and `disable`. Counted, not exclusive. `options.alwaysEnabled` is for domains with no `enable` command. |
| `handle(method, handler, options?)` | Adds `handler(params, session, next)` to the chain of `method` (`"Network.getResponseBody"`). `options.order` is `"pre"` or `"post"`. |
| `on(event, domain, listener)` | `"enable"`: `listener(session, params)` once a client has `domain` enabled. `"disable"`: `listener(session)` once it no longer has. |
| `on("close", listener)` | `listener(session)` once a client this module handed out leaves. |
| `emit(method, params?)` | Sends an event (`"Network.requestWillBeSent"`) to every client that has its domain enabled. `params` may be a function of the session. |
| `isEnabled(domain, session?)` | Whether any client, or `session`, has `domain` enabled. |
| `sessions(domain?)` | The connected clients, or those that have `domain` enabled. |
| `subtype(prototype, "node", options?)` | Makes the frontend treat objects with `prototype` on their chain as DOM nodes. `options.describe(value)` gives their `name#id.class` label. |
| `ProtocolError` | `new ProtocolError(code, message)`: thrown or rejected by a handler to answer with that protocol error code. |
| `monotonicTime()` | Seconds on the monotonic clock trace events use, sub-millisecond (`Network.MonotonicTime`). |
| `wallTime()` | Seconds since the epoch, fractional (`Network.TimeSinceEpoch`). |
| `captureStackTrace()` | The caller's stack as a `Runtime.StackTrace` (`Network.Initiator.stack`). |

`provide`, `handle`, `on` and `subtype` return a frozen `{ dispose() }` that is also
`[Symbol.dispose]`, so `using` and `DisposableStack` group them. Disposing
twice does nothing.

They throw a `TypeError` for a malformed name, function or option, and an
`Error` for a domain V8 or the runtime implements (`Runtime`, `Debugger`,
`Profiler`, `HeapProfiler`, `Console`, `Schema`, `Target`, `IO`, `Tracing`).
`handle` also throws an `Error` for `enable`, `disable` and
`Network.loadNetworkResource`, which the runtime answers itself.

```js
import { emit, handle, on, provide } from "ns:inspector";

provide("Network");
on("enable", "Network", (session) => {
  // replay state to a client that enabled the domain
});
handle("Network.getResponseBody", ({ requestId }, session, next) =>
  bodies.has(requestId) ? { body: bodies.get(requestId), base64Encoded: false } : next());
handle("Network.setCacheDisabled", ({ cacheDisabled }, session, next) => {
  client.setCacheEnabled(!cacheDisabled);
  return next();
}, { order: "pre" });

emit("Network.requestWillBeSent", params);
```

Rules:

- **The runtime keeps which client enabled which domain**, from the first
  `enable` it sends, whether or not anything provides the domain yet.
- **A provided domain's `enable` and `disable` are answered by the
  runtime**, with `{}`; handlers never receive them. A client has the domain
  enabled while it is provided and the client's last `enable` was not
  followed by a `disable`. An unprovided domain's `enable` and `disable` go
  on to a `__registerDomainDispatcher` handler of the domain, or to V8, which
  answers that it does not know them; an `enable` that handler refuses does
  not count once the domain is provided.
- **`on("enable")` runs when a client comes to have a domain enabled**: on
  its `enable`, with that command's params; when the domain becomes
  provided, and when the listener is added, with `undefined` params for each
  client that already has it. A repeated `enable` runs nothing. Listeners
  are synchronous: what they emit synchronously precedes the reply to
  `enable`, and a promise they return is ignored.
- **`on("disable")` runs when a client stops having it enabled**: on its
  `disable`, when it leaves (with `session.closed` already true), and for
  every enabled client when the last provider disposes, even if a listener
  provides the domain again meanwhile; the new provider then runs
  `on("enable")` for them afresh.
- **An `alwaysEnabled` domain** counts every connected client as enabled.
  Its `enable` and `disable` are acknowledged with `{}` and run no listener.
  The providers of a domain must agree on `alwaysEnabled`; `provide` throws
  for one that does not.
- **`emit` reaches only clients that have the domain enabled**, which none
  has while nothing provides it. A function as `params` is called once per
  client and its result sent to that client, or nothing if it returns
  `undefined`; that is how events carry remote objects. Params must be an
  object: anything else is a `TypeError`.
- **A command runs through its chain**: the `pre` handlers, the others, then
  the `post` handlers, each group in the order the handlers were added.
  `next()` runs the rest of the chain and returns what it returned, as is
  (a value, a promise, or `undefined`). It takes no arguments and may be
  called once.
- **What answers a command:** the value a handler returns, or what a
  returned promise resolves to; `undefined` answers `{}`. A throw or
  rejection answers with an error whose code is the `ProtocolError`'s, or
  -32000. A reply never reaches another client, and one for a client that
  left is dropped.
- **`next()` from the last handler passes the command on to the runtime**:
  to the domain's `__registerDomainDispatcher` handler, the runtime's own
  answer (as for `Network.setCacheDisabled`), or V8's "wasn't found".
  Exactly one answer goes out: a handler that passed the command on and also
  returns a value, or answers and then passes it on, has the extra one
  logged and dropped. A method with no handler goes straight to the runtime.
- **Commands run while the app is paused.** A command that must work at a
  breakpoint answers, or passes on, synchronously: promise callbacks, the
  handler's own included, run only after the resume.
- **Per client, messages go out in the order they are sent.** Events a
  handler emits precede its reply.
- **The `session` argument** stands for one client for as long as it is
  connected, and is the same object every time: `closed`, `emit(method,
  params)`, and `wrapObject(value, { objectGroup?, generatePreview? })`,
  `unwrapObject(objectId)`, `releaseObjectGroup(objectGroup)` and
  `addInspectedObject(get)` for remote objects. An object id belongs to the
  client it was made for. `addInspectedObject` makes the getter's value `$0`
  in that client's console. Once the client has left, `emit` does nothing
  and the object methods throw.
- **`on("close")`** runs once for every client this module handed out, as a
  listener, handler or `emit` params function argument or from
  `sessions()`, when it leaves, after
  its `on("disable")` listeners. Cleanup that must happen belongs there.
- **The runtime sees some commands first.** It answers
  `Network.loadNetworkResource`, `IO.*`, `Tracing.*` and `Target.*` itself,
  and they reach no handler. It applies `Network.setCacheDisabled` and
  `Network.clearBrowserCache` before the chain runs.
- **`subtype` sets `Runtime.RemoteObject.subtype`**, which V8 asks the
  runtime for while it builds every remote object: console arguments,
  evaluation results, preview properties, scope variables. An object has the
  subtype when a registered prototype is on its prototype chain, or on its
  target's for a Proxy. As in Chrome, a class's prototype is not a node: an
  object that is its own `constructor`'s `prototype` never has the subtype.
  The runtime matches natively, reading property descriptors only, so no
  getter, JS function or Proxy trap runs. The registration nearest the
  object on its chain wins, and the newest one on the same prototype.
- **A node's description comes from `describe(value)`**, called with the
  Proxy's target for a Proxy, inside a try/catch and without running
  microtasks. As in Chrome, where labels are native, building a remote
  object never pauses: breakpoints, `debugger` statements and exception
  pauses are off while `describe` runs, and the pause-on-exceptions setting
  is restored after it. A throw, a result that is not a non-empty string, and a value
  described from inside `describe` (a `console.log` there) get the
  constructor's name instead. Descriptions are cut at 1000 characters. The
  frontend reads them as `name#id.class`.
- **A `"node"` object makes the frontend send DOM commands for it**:
  `DOM.requestNode`, `Overlay.highlightNode` and others, by object id. Only
  register once something handles them.
- **In release builds and in workers** no client ever connects: every call
  validates its arguments as usual, `isEnabled` is false, `sessions()` is
  empty, `emit` sends nothing, `subtype` registers nothing, and
  `captureStackTrace` returns `undefined`.

On Android the inspector exists only in debuggable apps (see
[the inspector](extending-inspector.md)), so the module behaves there as it
does in a release build. How the module and `__registerDomainDispatcher`
handlers of the same domain work together is described in
[extending-inspector.md](extending-inspector.md#implementing-a-domain-in-javascript).
The iOS runtime's `types/ns-inspector.d.ts` declares the module; Android adds
nothing to it.

### `node:` compatibility shims

The same registry serves the `node:` scheme with **compatibility shims** so
npm packages that require Node builtins by their prefixed names can run
unmodified where a shim exists:

- A shim implements a documented **subset** of the corresponding Node module's
  API, backed by the runtime's own modules. Unimplemented members are simply absent
  (so `typeof util.promisify === "function"` feature-checks behave
  correctly); they are never present-but-throwing. The one exception is a
  member whose silent absence would read as a delivery bug rather than as a
  missing feature — it may be present and throw, and the table below names
  every such member.
- **One source file per specifier.** A shim is its own module that consumes
  the module it adapts through the internal require, and it owns *all* the
  adaptation — argument shapes, option names, aliases, anything that has to
  track Node. A standard `ns:` module never contains compatibility code and
  never knows a shim exists.
- Shims are **lazy**: a shim's source is only evaluated when its specifier is
  first resolved, so an app that never touches the `node:` scheme never pays
  for one.
- `node:` modules with no shim fail with the same error shape:
  `No such built-in module: node:<name>`.
- **Bare specifiers are untouched**: `require("util")` resolves through npm
  as it always has (many apps bundle the `util` polyfill package). Only the
  explicit `node:` prefix reaches the shim registry, so existing apps cannot
  break. Bundler-level aliases (webpack/rollup) continue to work and take
  precedence at build time.
- A shim is always a **distinct module object** from any `ns:` module, even
  when every member is re-exported unchanged. `ns:` modules may grow
  runtime-specific members freely; a `node:` shim only ever gains members that
  track Node's actual API. This mirrors how Bun (`bun:*`), Deno (`Deno.*`/JSR)
  and Cloudflare (`cloudflare:*`) all keep their own surface strictly apart
  from their `node:` compat layer.
- Shims ship on both runtimes under the same parity rule as `ns:` modules.

| module | exports | notes |
|---|---|---|
| `node:util` | `inspect`, `format`, `TextEncoder`, `TextDecoder` | Re-exports `ns:util`'s members unchanged (`nodeUtil.inspect === nsUtil.inspect`) from a **distinct, separately frozen module object**. `TextEncoder`/`TextDecoder` are the globals of those names, as they are in Node. Documented as partial. |
| `node:url` | `URL`, `URLSearchParams`, `fileURLToPath`, `pathToFileURL` | Re-exports `ns:url`'s members unchanged (`nodeUrl.fileURLToPath === nsUrl.fileURLToPath`) from a **distinct, separately frozen module object**; the converters throw Node's messages, and `fileURLToPath` also takes `app:` URLs. Documented as partial — no legacy `url.parse`/`format`/`resolve`, and no `URLPattern` (Node's `node:url` has none). |
| `node:module` | `createRequire` | Re-exports `ns:module`'s `createRequire` unchanged from a **distinct, separately frozen module object**. `createPumpingRequire` is deliberately absent: it has no Node counterpart, so code written against this shim keeps running on Node. `require.cache` is not implemented (`require.resolve` and `require.main` are), and neither is any other `node:module` member (`Module`, `builtinModules`, `isBuiltin`, `register`, `syncBuiltinESMExports`). Documented as partial. |
| `node:worker_threads` | the messaging and thread surface — see [worker-threads.md](worker-threads.md) | The channel half (`MessagePort`, `MessageChannel`, `BroadcastChannel`, `receiveMessageOnPort`) is the real implementation, the same objects the globals of those names hold; the thread half is a bridge over the `Worker` that `ns:worker_threads` exports. The channel half has no `ns:` counterpart — its surface tracks Node's, so there is nothing for a standard module to own. The one place it breaks the absent-not-throwing rule below is deliberate: `postMessageToThread` and `moveMessagePortToContext` are present and throw an `Error` naming themselves, because silently missing thread-addressed messaging reads as a delivery bug rather than as an unsupported call. Documented as partial. |

## Loading ES modules

### Specifier resolution

A module loaded over http(s) resolves the specifiers it imports, with `import`
and `import()` alike, as below. `ns:`/`node:` builtins resolve first, and the
[import map](#import-maps-and-scopes) is consulted next; the table covers a
specifier the map does not match.

| specifier | from an http(s) importer |
|---|---|
| `./x`, `../x` | the importer's URL, query kept |
| `/x` | the importer's origin, query kept |
| `//host/x` | the importer's scheme, query kept |
| `http(s)://…` | that URL |
| `file:///app/x` | the app root, on disk |
| `~/x` | refused |
| bare (`pkg`, `pkg/x`) | refused: it needs an import-map entry |

Only `/`, `./` and `../` prefixes are relative: `.x`, `.` and `..` are bare
specifiers and are refused without an import-map entry. Specifiers follow the
HTML module-specifier rules: the WHATWG URL parser, the one behind
`new URL()`, decides whether a specifier is relative, an absolute URL or bare,
and produces the path, query and fragment, so dot segments and `\` resolve and
the scheme is lowercased as in a browser. The authority (userinfo, host and
port) keeps its spelling from the importer's URL, or from the specifier when it
names one (`//host/x`, `http(s)://…`). A specifier that resolves to an http(s)
URL therefore names the same module as `new URL(specifier, importerUrl).href`
whenever that authority is already spelled the way `new URL()` spells it (a
lowercase host, no default port).

An import-map entry is never refused — it is explicit configuration, so it may
point an HTTP module at a `~/` path — though a relative or root-relative target
still resolves against the importer's URL. A specifier with any other URL
scheme (`data:`, `file:/x`) is never looked up on disk. A refused specifier fails
before anything is fetched or read from disk, with an `Error` whose message
names the specifier, the importer and what to use instead;
`createRequire(<file path>)` is the explicit way for an HTTP module to reach
CommonJS or ES modules on disk.

From a file module, `import 'pkg?x'` and `import('pkg?x')` both look `pkg?x`
up in the import map, exactly as written: an entry for `pkg` does not match it,
while a `pkg/` prefix entry matches `pkg/x.js?v=1`. A query or fragment is
dropped only when a file path is derived, so `./x.js?v=1` and `./x.js#f` load
`x.js`.

#### File module identity

As in browsers and Node, the query is part of a file module's identity:
`./x.js?v=1`, `./x.js?v=2` and `./x.js` are three instances of one file, each
evaluated once, whether imported statically or with `import()`; an import-map
target's query counts the same way. `./x.js?` is a fourth: the URL standard
keeps an empty query distinct from none. The fragment is not part of the
identity — `./x.js#a` and `./x.js#b` are the `./x.js` instance — matching how
this loader keys http(s) modules. The query is kept as the URL parser
serializes it.

Inside such a module, `import.meta.url` carries the query
(`file://<app root>/x.js?v=1`) while `import.meta.dirname` does not, and
relative imports, `createRequire(import.meta.url)`, `new Worker('./w.js')` and
import-map scopes resolve exactly as for the module without a query. Anything
that names a file without a specifier — the entry module, a worker's script,
`require()` of an ES module — loads the instance without a query. The code
cache is per file, shared by every instance. File modules are not listed by
`getLoadedModuleUrls()`, with or without a query, and `invalidateModules()`
given a `file://` URL with a query drops only that instance.

A module's `file://` URL spells its path verbatim after `file://`, so a `#` in
a directory or file name is part of the path there, not a fragment: a relative
`import()`, `createRequire(import.meta.url)` and `new Worker('./w.js')` from a
script under `a#b/` resolve inside `a#b/`. A `?` in a file name is not
supported: wherever a module's key or URL is read as a path, a `?` starts its
query.

`import()` resolves its specifier once, by the same rules and against the same
importer as a static import from the module that calls it, so the import map is
applied once: an entry's target is never looked up in the map again, and a
`./x` or `../x` that names no file is reported as written
(`Cannot find module './x' (tried <path>)`), as a static import reports it.

`import()` of a `blob:` URL loads from the blob store, from any importer. The
store is looked up the way the File API resolves a blob URL: without the
fragment and with the query, so `blobUrl + '#f'` loads the blob and
`blobUrl + '?x'` rejects with `Blob not found`. A blob URL with and without a
fragment is one module. A static import of a `blob:` URL does not resolve.

### The `require()` specifier

Every `require` — the global one and any minted by `createRequire` /
`createPumpingRequire` — takes a **string** specifier. Anything else throws a
`TypeError` with Node's `ERR_INVALID_ARG_TYPE` wording, before any builtin,
`http(s)` or filesystem handling runs:

```
The "id" argument must be of type string. Received <what>
```

`<what>` follows Node's `determineSpecificType`: `undefined`, `null`,
`type number (42)`, `an instance of Object`, `function foo`, and so on.

### `require()` of an ES module

`require()` of an ES module works, under Node's `require(esm)` rule: the graph
is loaded and evaluated synchronously **unless it contains top-level await**,
in which case it is refused *before evaluation* with an `Error` reading

```
require() cannot load ES module '<canonical path>': the module graph contains top-level await. Use import() or createPumpingRequire from ns:module instead.
```

The refusal never evicts the module: the graph stays instantiated, so the very
same module still loads through `import()`. Match the text with
`toContain`-style substring checks rather than full-string equality — how much
surrounding context a platform adds to a `require()` failure is not part of
this contract.

### What `require()` of an ES module returns

A namespace object is not a CommonJS exports object, so the runtime applies
Node's `populateCJSExportsFromESM` cascade, in this order:

1. **An own export literally named `module.exports` wins outright** — its value
   is what `require()` returns. This is the escape hatch for a module that
   wants full control of its CJS shape.
2. **Otherwise the namespace is returned unchanged** when it has **no own
   `default` export**, *or* when it **already declares its own `__esModule`**.
   Declaring `__esModule` yourself is therefore an explicit opt-out of step 3.
3. **Otherwise** (an own `default`, no own `__esModule`) `require()` returns a
   **live-binding facade**: a synthetic module re-exporting everything from the
   target plus `__esModule = true`. Transpiled consumers reading
   `_mod.__esModule ? _mod.default : _mod` find the default, and because the
   facade re-exports rather than copies, bindings stay live.

```js
// a.mjs — no default export: the namespace passes through.
export const x = 1;
// require("./a.mjs")  →  { x: 1 }

// b.mjs — a default and no __esModule: the facade is built.
export default function boot() {}
export const version = "1.0";
// require("./b.mjs")  →  { default: boot, version: "1.0", __esModule: true }

// c.mjs — takes over the CJS shape completely.
const handler = () => {};
export { handler as "module.exports" };
// require("./c.mjs")  →  handler
```

### Pumping requires

`createPumpingRequire` lifts the top-level-await refusal by driving the loop —
running nestable tasks and draining microtasks — until the graph settles. That
default slice services engine work only: a graph whose settling depends on a
JS timer, a worker reply, or anything else riding the platform loop needs
`pumpRunLoop: true` (see below), on both platforms.

Options are validated once, **when the require is minted**; a `require()` call
itself does no option work. Unknown keys throw rather than being silently
ignored.

| option | values | default | meaning |
|---|---|---|---|
| `deadlineSeconds` | positive finite number | `60` | how long the graph gets to settle in-pump. Governs the **evaluation-settle phase only** — the graph walk's fetch deadline is separate and unaffected. |
| `onTimeout` | `"throw"` \| `"return-pending"` | `"throw"` | what an expired deadline means. `"return-pending"` hands back a namespace whose evaluation is still in flight. |
| `pumpRunLoop` | boolean | `false` | also run the platform loop's own due work each pump iteration — a run-loop slice on iOS, the looper-equivalent drain on Android (JS timers, worker messages, plain loop posts) — for graphs whose progress depends on more than engine tasks and microtasks. |

Validation errors, all `TypeError`:

| condition | message |
|---|---|
| `options` present but not an object | `createPumpingRequire: options must be an object` |
| unrecognized key | `createPumpingRequire: unknown option '<key>'` |
| bad `deadlineSeconds` (non-number, non-finite, `<= 0`) | `createPumpingRequire: 'deadlineSeconds' must be a positive finite number` |
| bad `onTimeout` | `createPumpingRequire: 'onTimeout' must be 'throw' or 'return-pending'` |
| bad `pumpRunLoop` | `createPumpingRequire: 'pumpRunLoop' must be a boolean` |
| `options` passed to `createRequire` | `options are not supported on createRequire` |

Both requires share the base-argument contract, and both reject an `http(s)`
base:

| condition | message |
|---|---|
| not an absolute path, `file:` URL string, or URL object | `The argument 'filename' must be a file URL object, file URL string, or absolute path string.` |
| an `http(s)` base | `createRequire() cannot take an http(s) URL (<value>): require() of a dev-served module is not supported. Pass an app-root file path and use import() for remote modules.` |

**The microtask-reentrancy refusal.** The loop cannot be pumped re-entrantly:
the engine ignores a microtask checkpoint while the isolate is already draining
the microtask queue. A top-level await resumes through a promise reaction — a
microtask — so such a graph can never settle from inside a microtask turn.
Requiring one from after an `await` or inside a `.then` callback therefore
throws immediately, before evaluation, leaving the graph instantiated so
`import()` can still load it:

```
createPumpingRequire cannot settle module graph '<canonical path>' from inside a microtask (after an await or inside a promise callback): the event loop cannot be pumped re-entrantly. Call it from a task context, or use import().
```

Call it from a task context instead — a native boundary, an event handler, a
timer callback, or module evaluation itself. A **synchronous** graph needs no
pumping and stays legal from anywhere, microtask turns included.

**An `import()` started before the require settles after it.** While a
synchronous load runs (any `require()` of an ES module, pumping or not), a
module graph that an earlier `import()` is loading is not evaluated, and that
`import()`'s promise stays pending until the require returns. A graph that
awaits such a promise cannot settle in-pump: it waits out `deadlineSeconds`,
then follows `onTimeout`. An `import()` the graph starts itself, such as
`await import("./x.mjs")` in its own code, is not held back.

### What an HTTP module response must be

A module fetched over `http(s)` is classified by status and MIME type before it
ever reaches the compiler, so a dev server that answers with an error page
produces a clear diagnostic instead of a syntax error. Both the synchronous
fallback and the async graph walk use the same classifier, so they cannot
disagree about what a response means. Every failure below surfaces as a plain
`Error` whose `message` is exactly the quoted text — as a throw during module
instantiation, or as the rejection of a dynamic `import()`.

The MIME **essence** is the Content-Type with everything from the first `;`
discarded, then trimmed of spaces and tabs and lowercased — so
`Content-Type: TEXT/JavaScript; charset=utf-8` has essence `text/javascript`.

**Loads as JavaScript** — the HTML spec's JavaScript MIME type essence list,
matched exactly:

`application/ecmascript`, `application/javascript`, `application/x-ecmascript`,
`application/x-javascript`, `text/ecmascript`, `text/javascript`,
`text/javascript1.0`, `text/javascript1.1`, `text/javascript1.2`,
`text/javascript1.3`, `text/javascript1.4`, `text/javascript1.5`,
`text/jscript`, `text/livescript`, `text/x-ecmascript`, `text/x-javascript`.

**Loads as a JSON module**: essence `application/json`, `text/json`, or any
essence ending in `+json` (e.g. `application/vnd.api+json`).

**An empty 2xx body with a JavaScript MIME is a valid empty module.** Type-only
TypeScript modules transform to zero runtime code and dev servers serve them as
empty 200s; the runtime substitutes a canonical empty module rather than
failing the whole graph. An empty **JSON** body is a failure — there is no
canonical empty JSON module.

Failures, in the order they are checked:

| condition | message |
|---|---|
| no response at all | `HTTP import failed: <url> (network error)` |
| status 204 or 205 | `HTTP import failed: <url> (status=<status>, no content)` |
| any other non-2xx status | `HTTP import failed: <url> (status=<status>)` |
| missing or empty Content-Type | `Expected a JavaScript module but '<url>' responded with no MIME type` |
| JSON MIME, empty body | `Expected a JSON module but '<url>' responded with an empty body` |
| any other MIME (e.g. `text/html`) | `Expected a JavaScript module but '<url>' responded with MIME type '<essence>'` |

Ahead of all of these sits the security gate: when remote module loading is not
permitted, no request is made at all and the failure is
`HTTP import blocked: remote module loading is not allowed for <url>`.

204 and 205 are checked before the MIME type, so a "no content" response fails
as such even when it carries a JavaScript Content-Type — the web likewise
treats it as a network error for a module script rather than as an empty
module. The `<essence>` in the foreign-MIME message is the normalized essence,
not the raw header.

### HTTP caching

The loader fetches modules the way a browser fetches module scripts: while
the cache is on, the request carries no cache directives of its own (no
`Cache-Control`, no `Pragma`), the URL is requested exactly as resolved, and
connections are persistent. Whether a stored response may answer a request is
decided by the **response** headers, so a dev server must send:

- `Cache-Control: no-cache` (ideally with an `ETag` or `Last-Modified`
  validator, so an unchanged module costs a `304`) or `Cache-Control: no-store`
  for source modules. Either guarantees that a module re-requested after
  `invalidateModules` reflects what the server serves now.
- A long `max-age` with `immutable` only for content-addressed URLs (a hash in
  the path or query).

A response with neither `Cache-Control` nor `Expires` but with a
`Last-Modified` header is heuristically cacheable under HTTP and **can** be
served stale wherever a cache is in play: send explicit cache headers instead.

`invalidateModules` and `volatilePatterns` act on the module registry only.
The request they cause is an ordinary one.

On Android, which of the two transports fetches modules depends on whether the
app ships OkHttp (`com.squareup.okhttp3:okhttp`, 3.x to 5.x):

| | OkHttp in the app | no OkHttp |
|---|---|---|
| client | a dedicated `OkHttpClient`, never one the app configured | `HttpURLConnection` |
| HTTP cache | its own, on disk: `ns-module-http-cache` in the app's cache directory, 256 MB | none: a `ResponseCache` the app installs is neither read nor written, and every request reaches the origin |

Both send the same request headers, follow redirects within the same
protocol, apply the same timeouts and fetch deadline, pass the same security
gate and classify responses the same way. Besides caching, these differences
remain:

- Process-wide `java.net` defaults reach only `HttpURLConnection`: a default
  `CookieHandler`, `Authenticator`, and
  `HttpsURLConnection.setDefaultSSLSocketFactory` /
  `setDefaultHostnameVerifier`. The loader's OkHttp client uses none of them,
  so an https dev server trusted only through those defaults loads modules
  over `HttpURLConnection` but not over OkHttp.
- The platform connection pool keeps only a few idle connections, so after a
  burst of fetches fewer of them are reused than with OkHttp.
- OkHttp negotiates HTTP/2 with https servers that offer it, and then runs
  concurrent fetches as streams on one connection.

The OkHttp cache can answer a fresh response without a request, even after an
app restart, and revalidates a stored response with its validator. The
synchronous fallback fetch uses the same transport as the graph walk.

#### Turning the cache off and clearing it

These controls act on the cache the module loader keeps for `http(s)` modules
and nothing else: never on an HTTP cache the app uses for its own requests,
and never on V8's code cache.

The cache is **on** unless something turns it off:

| control | effect |
|---|---|
| app config `"moduleHttpCache": false` (top level, next to `security`) | the process starts with the cache off |
| launch option `--nativescript-no-module-cache` | this launch starts with the cache off |
| launch option `--nativescript-clear-module-cache` | wipes the cache before the launch's first fetch |
| `setHttpCacheEnabled(enabled)` from `ns:module` | turns it on or off from then on |
| `clearHttpCache()` from `ns:module` | wipes it |
| inspector `Network.setCacheDisabled {cacheDisabled: true}` | turns it off while that client stays connected |
| inspector `Network.clearBrowserCache` | wipes it |
| response header `Clear-Site-Data: "cache"` (or `"*"`) on a module response | clears what the cache holds for that response's origin |

The app config and the launch options are read once per process, at startup.
A numeric `moduleHttpCache` counts as `false` when it is `0` and as `true`
otherwise; any other value that is not a boolean logs a warning and leaves the
cache on. The process starts with the cache off when either the app config or
the launch option says so; `setHttpCacheEnabled` overrides both from then on.
`setHttpCacheEnabled` and `clearHttpCache` exist in debug and release builds.

While the cache is off, a module fetch neither reads from nor writes to it,
and its request carries `Cache-Control: no-cache` and `Pragma: no-cache` (what
Fetch's `no-store` mode sends) on either transport, so a cache between the app
and the server revalidates too. The switch is process-wide: the main isolate
and every worker share it, the graph walk and the synchronous fallback fetch
alike. Each fetch reads it when it is issued; fetches already in flight keep
the value they started with.

`clearHttpCache()` empties the cache before it returns, durably: the next
fetch reaches the origin, and so does the first fetch after the process is
killed right after the call. Without OkHttp, or before the loader's OkHttp
client exists, it deletes the cache directory's contents, so it also clears
what an earlier run stored. It does not touch the module registry: a module
already loaded stays loaded until `invalidateModules` evicts it.

A module response whose `Clear-Site-Data` header names the `"cache"` or `"*"`
type clears the cache's entries for the response's origin (its final URL's,
after redirects) before the loader receives the response. The types are
quoted strings, and an unquoted one is ignored, as in browsers. Plain `http`
origins count, since dev servers use them. The response's own entry goes too,
so a cacheable carrier does not clear the cache again on every cache hit. On
Android the cache can clear one origin only while the loader's OkHttp client
is open; otherwise (no OkHttp, or the platform transport fetched first) the
header clears the whole cache directory. Only the final response's header is
read, never one on a redirect, and an entry still being written when the
header arrives, such as a same-origin module fetched concurrently, survives.

The cache is in effect when the setting above is on **and** no connected
inspector client has it disabled, so DevTools' "Disable cache" turns it off
without changing the setting, and its effect ends when that client
disconnects; with several clients it stays off while any of them has it
disabled. The runtime applies both inspector commands first, from any
session and even while paused, then passes a main-session command on to the
JS `Network` domain handler registered with `__registerDomainDispatcher`
(@nativescript/core registers one), which answers it, also while paused. A
command no JS handler answers and a worker session's command get `{}` from
the runtime: every command gets exactly one response. A JS
handler that throws makes that response an error (`-32000`) with the thrown
message, and a command for a worker session that does not exist gets the
`Session not found` error (`-32001`) and changes nothing. A
`Network.setCacheDisabled` without a boolean `cacheDisabled` changes nothing,
and where the runtime answers it, the answer is an invalid-parameters error
(`-32602`). On Android the inspector exists only in debuggable apps (see
[the inspector](extending-inspector.md)).

On Android a launch option is a file in `/data/local/tmp`, named after the
application id, that the CLI creates **empty** before it starts the app, the
way it requests `--debug-brk` with `<appId>-debugbreak`:

```sh
adb shell "cat /dev/null > /data/local/tmp/<appId>-nativescript-no-module-cache"
adb shell "cat /dev/null > /data/local/tmp/<appId>-nativescript-clear-module-cache"
adb shell am start -n <appId>/<activity>
```

Only an empty file is in effect. The runtime consumes it at startup by
writing to it (an app cannot delete a file there), so it applies to one launch
and the CLI recreates it for the next. When the write fails the option still
applies, and keeps applying until the file is removed. The files the CLI
creates there are writable by every app on the device, so another app can
empty one to re-arm its option for the next launch. Only the app's default
process reads the options, in debug builds and in release builds that set
`security.allowRemoteModules`; other release builds load no HTTP module and
never look.

### Fetch concurrency

The module-graph walk fetches modules concurrently, up to a cap shared by
every isolate in the process. The cap depends on the module URL's host:

| host class | hosts | default |
|---|---|---|
| `loopback` | `127.0.0.1`, `[::1]`, `localhost`, and the emulator host aliases `10.0.2.2` (Android Emulator) and `10.0.3.2` (Genymotion) | 6 |
| `remote` | any other | 32 |

A loopback host on a device or emulator is almost always an `adb reverse`
tunnel (the Vite plugin sets one up for both), and adbd's listener overflows
when too many connections open at once; each overflow costs the client about
a second of SYN retry. The emulator host aliases go through the emulator's
NAT, which loads large graphs faster with few connections. A remote host is bound by its round trip instead, so
more fetches in flight load a graph faster. Fetches over the cap wait in a
queue for their class, and that wait counts against the graph walk's fetch
deadline.

An app can override either value in its app config:

```json
{
  "android": {
    "moduleFetchConcurrency": { "loopback": 6, "remote": 32 }
  }
}
```

Both keys are optional. Each must be a positive integer; a larger value than
64 is clamped to 64. Anything else (a non-object `moduleFetchConcurrency`, a
non-integer, zero or a negative number) logs a warning and keeps the default.
The values are read once, at the first module fetch.

### App entries and bootstraps

An app's entry can be either CommonJS or an ES module, and the choice decides
when loader vocabulary can be installed.

**The ordering rule is normative: `configureLoader` must run before any ES
module traffic it is meant to govern.** The import map is consulted inside the
engine's *synchronous* resolver, so it cannot be produced on demand — it has to
be installed ahead of the imports that need it.

**An ES module main entry is supported directly**, top-level await included.
When the app's `main` resolves to an ES module, the entry is evaluated as a
module rather than `require()`d, so `import`/`export` are legal there. A local
entry is given a **short, non-throwing yield**: one brief in-place window in
which the graph may settle, after which evaluation simply continues on the real
event loop. Only nestable tasks can run while the entry's frames are on the
stack, so a top-level await parked on anything else could never settle in
place; returning instead of throwing is the Node shape. Should the entry's
evaluation promise still be pending when the yield ends, a **boot backstop**
holds the process until it settles, **bounded at twice the module deadline** —
and the backstop, unlike the yield, drains the loop's own due work (JS timers
and worker messages included), so an entry parked on those settles there.

The trade-off: an ES module entry's own **static** imports resolve *before* its
body runs, so anything that needs `configureLoader` to have run must be reached
through a dynamic `import()` after that call. Keep the entry's static imports
to builtins only.

```js
// main.mjs — static imports are builtins only, so nothing races the config.
import { configureLoader } from "ns:module";

configureLoader({
  importMap: { imports: { "lodash": "http://localhost:8080/vendor/lodash.mjs" } },
});

// Everything that resolves through the map is reached dynamically, after.
const { start } = await import("./app.mjs");
start();
```

**A CommonJS bootstrap avoids that constraint by being synchronous**: it
configures the loader and then pulls in the ES module entry, with no static
imports to resolve early.

```js
// main.js — a CommonJS bootstrap for an ESM app.
const { configureLoader, createPumpingRequire } = require("ns:module");

configureLoader({
  importMap: { imports: { "lodash": "http://localhost:8080/vendor/lodash.mjs" } },
});

createPumpingRequire(__filename, {
  pumpRunLoop: true,
  onTimeout: "return-pending",
  deadlineSeconds: 1,
})("./entry.mjs");
```

Two warnings on that bootstrap, both load-bearing:

- `pumpRunLoop: true` is sane **only while boot owns the looper**. After boot
  the looper belongs to the app, and slicing it from inside a require re-enters
  arbitrary looper sources — including UI callbacks — underneath JS frames.
- With `onTimeout: "return-pending"` the returned namespace may still be
  evaluating. A bootstrap must **discard it** and never read a binding off it;
  reading one is a TDZ error at best.

Pick whichever fits the app: the ESM entry is simpler and needs no bootstrap
file, the CommonJS bootstrap buys unconstrained ordering.

*Platform note (Android):* there is no never-returning entry point here — the
entry is evaluated from `Runtime::RunModule`, which returns to Java when boot
finishes — so the boot backstop is on the path of every app, not just the ones
that park. Its two failures are fatal and reported in every build:
`Fatal: the main entry module's evaluation rejected during boot: <reason>` and
`Fatal: the main entry module '<path>' never settled within 120s`. A
**CommonJS** main that throws is fatal the same way: the failure is rethrown
through the boot boundary (prefixed `require() failed for module <path>`)
rather than left pending under the backstop, in every build.

## The internal require

Builtin modules reach each other — and only each other — through an internal
`require` the runtime provides to every builtin source. This is the mechanism
shims are built on, so it is normative: both runtimes provide it.

- It resolves **builtin specifiers only**. A path, a package name or any other
  specifier is not reachable from a builtin; an unregistered builtin name
  throws the same `No such built-in module: <specifier>` an app sees.
- It materializes the target module on first use and returns the realm's
  singleton afterwards, which is what makes shims lazy.
- Requiring a module that is still being built throws rather than recursing, so
  a dependency cycle between builtins is a loud error and not a hang. The
  message is exactly `Circular require of built-in module: <specifier>`.

## Adding a builtin module

- The name is a short, lowercase identifier (`ns:util`, `ns:timers`, ...).
- One module, one source file, one registry entry — including shims.
- New modules and new exports require this document to be updated first and
  an implementation on both runtimes before a stable release; a module may
  ship on one platform behind a documented "experimental, iOS-only" (or
  Android-only) note in between.
- Internal runtime machinery must never be reachable through the scheme.

That last rule holds because every registry row carries its tier, and the two
resolvers read the same table differently:

- The **`ns:`/`node:` resolver** — the app-facing one, behind `require()`,
  `import` and `import()` — serves only rows *not* marked internal-only. An
  internal-only specifier fails exactly as a name absent from the table does.
  Thirteen rows are public today: `ns:inspector`, `ns:interop`,
  `ns:interop/android`, `ns:module`, `ns:native`, `ns:runtime`, `ns:url`,
  `ns:util`, `ns:worker_threads`, `node:module`, `node:url`, `node:util`,
  `node:worker_threads`.
- The **internal require** builtins receive (previous section) is the only
  thing that can name an internal-only row. Seven rows are marked that way:
  `internal/broadcast-channel`, `internal/dom-exception`, `internal/events`,
  `internal/interop-globals`, `internal/message-channel`,
  `internal/message-event`, `internal/worker-events`. Their exports carry
  capabilities app code must not hold — listener-accounting hook keys, the
  error-reporter setter, the key a worker's rebuilt error travels under, base
  classes that must be the runtime's own rather than whatever a global
  currently names — or, for `internal/interop-globals`, install the legacy
  globals.
- Builtins with **no row at all** (the intrinsics snapshot, the require
  factory, the console formatter) are invoked straight from their native call
  sites. There is no specifier that could reach them and nothing to mark.

So a builtin is unreachable from app code unless a registry row says
otherwise, and exposing one means editing that row's tier — which is also the
change this document has to describe.

## Source-text modules: deliberately not supported

Builtins are classic function bodies, not ES modules, on both runtimes. If
cross-builtin code sharing is ever needed, the first answer is bundling at
generation time (author as ESM, emit function bodies); runtime source-text
builtin modules (Node's `kSourceTextModule`) are justified only by a concrete
need for live module semantics (TLA, live bindings, cyclic imports), which no
current or planned builtin has. Revisit here before building either.

## Android implementation notes (non-normative)

Builtin modules are function-body builtins
(`test-app/runtime/src/main/cpp/js/`, see the README there). A CMake custom
command runs `tools/js2c.mjs` to embed them into `generated/RuntimeBuiltins.cpp`,
and `BuiltinLoader::RunBuiltin` compiles them with an `internal/<name>.js`
script origin and a process-wide bytecode cache: the first compile in the
process runs eagerly and produces a code cache that every later realm —
including every worker — consumes instead of recompiling. The public registry
lives in `NsBuiltinModules.{h,cpp}` and intercepts specifiers in the CommonJS
require path (`ModuleInternal::RequireCallbackImpl`) and in the ES module
resolve and dynamic-import callbacks (`ModuleInternalCallbacks.cpp`); all three
paths share one `NsBuiltinModules::NotFoundMessage`, which is why the failure
text is identical across them. ESM consumption is served by a synthetic module
whose exports are populated from the same per-realm exports object. The
internal require is a fixed parameter of the builtin function wrapper
(`exports`, `require`, `module`, `binding`, `primordials`).

The files under `js/` that are *not* in the public registry — `primordials.js`,
`inspect.js`, `json-helper.js`, `events.js`,
`error-events.js`, `structured-clone.js`, `blob-url.js`, `performance.js`,
`weak-ref.js`, `interop-globals.js` — are the internal builtins: each is run
from its own native call site and none is named in the public registry.

`interop-globals.js` is the [legacy globals](#legacy-globals) layer. It runs
eagerly from `Runtime::PrepareV8Runtime` in every isolate, requires
`ns:runtime` and `ns:interop/android` through the internal require and assigns
their functions to the globals, so the compat knowledge lives only in that
consumer and neither module refers to it.

Per-realm builtin state — the exports objects, the synthetic modules, the
in-progress set that produces the circular-require error, the cached `format`,
the builtin `require` — and the loader's `ModuleLoaderState` (module registry,
loader vocabulary, in-flight graph loads) live in `RuntimeState` slots rather
than in isolate-keyed shared maps. A slot is reached with an isolate data-slot
read and a vector index, needs no lock, and is destroyed with its isolate, so a
worker gets its own instances as the spec requires and teardown cannot leave a
stale entry behind.

The ES module pipeline is a three-phase module map: a graph walk starting from
the entry discovers the transitive closure and compiles + registers every
module in it, so that by `InstantiateModule` time V8's synchronous
`ResolveModuleCallback` is a pure registry lookup — compile-and-register only,
never a fetch. Discovery is scheme-agnostic and every edge goes through the
same `ResolveSpecifierToPath` the resolver uses, so both agree on a module's
registry key; only the fetch differs per scheme. `http(s)` edges are fetched
concurrently off-thread and their completions hop back to the isolate's home
thread as **nestable** V8 foreground tasks on that isolate's event loop, so
`RunNestableV8Tasks` can drain them with JS frames already on the stack.

A local entry counts as an ES module when its path ends in `.mjs`. The module
deadline is a single constant, `kModuleEvaluateDeadlineSeconds` = 60 seconds
(`ModuleInternal.h`), shared by the HTTP entry's settle window, the pumped
graph walk, and — doubled, at 120 seconds — the boot backstop. The waits are
*designed* to nest — transport timeouts within the module deadline within the
boot backstop. Each fetch attempt gets a connect timeout and a read timeout
of 30 seconds in debug builds and 5 seconds in release builds
(`ModuleFetchTimeoutMs` in `HttpLoader.cpp`, the same values as iOS), and a
transport error is retried once after 120 ms. A
pumped graph walk passes its own deadline down to every fetch it issues: an
attempt clamps both timeouts to the time remaining, the retry is skipped when
the remaining budget cannot fit its delay, and an attempt that would start
after the deadline — including one still queued behind the concurrency cap —
fails as `HTTP import failed: <url> (module graph fetch deadline exceeded)`
without issuing a request. A dynamic `import()` of an HTTP root nothing pumps
for passes no deadline, and the synchronous fallback fetch keeps the plain
per-attempt timeouts. The timeouts are still per-connect and per-read
inactivity bounds, not totals, so a response that keeps dripping in can run
past the deadline; the pumped wait gives up on it at the deadline regardless.
The local entry's short yield is deliberately *not* derived from that
constant: it is an independent one-second literal in
`BootEntryEvaluationOptions`, with `return-pending` behavior. An HTTP entry instead gets the full deadline and throws on expiry,
because the tooling driving it needs the rejection reason synchronously. The
backstop itself is `HoldBootBackstop` in `Runtime.cpp`, called from both
`Runtime::RunModule` overloads; it pumps the isolate's event loop in place
(`EventLoop::PumpUntil`) until the entry and all async graph work settle.

Every pump on Android runs the same `EventLoop::PumpUntil` primitive, in one
of two modes that mirror the iOS pump exactly:

- **The default slice** — nestable V8 tasks plus a microtask checkpoint —
  is all a pumping require gets unless it opts in, matching iOS's default
  pump body. Work outside that lane (JS timers, worker messages, `Handler`
  posts) does not run: it rides Java `Handler` messages or its own fds, which
  cannot dispatch while the pump's JS frames hold the thread.
- **`pumpRunLoop: true` adds the looper-equivalent drain**, standing exactly
  where iOS slices its run loop: due ordered-lane work (JS timers) and plain
  internal-lane posts (worker messages, Node-API completions) run directly
  from the pump, which is what lets a graph parked on `setTimeout` or a
  worker reply settle in-pump. The boot backstop and the pumped graph walk
  always drain, just as iOS's boot path always pumps its run loop. The pump
  still never re-enters the platform looper itself, and non-nestable V8
  tasks stay queued in both modes.

The drain runs the loop's own work *early*, while the looper is blocked: a
due timer callback can execute in the middle of a `require()` — before
`Handler.post` runnables queued ahead of it — and can observe the require in
progress. That is inherent to pumping (iOS's run-loop slice does the same)
and is the reason the default mode stays conservative.

Workers copy the loader vocabulary from the parent at spawn
(`CaptureLoaderVocabulary` on the parent's thread, `InstallLoaderVocabulary`
before the worker's first module load) and, for WHATWG parity, keep the
implicit port's message queue disabled until the worker entry finishes
evaluating — including after a pending top-level await settles. Messages sent
before that stay buffered.

Android's `.d.ts` declarations for the `ns:` modules live in `types/` and
cover only what this runtime adds to them (today, `ns:worker_threads`'s
`android` option). The iOS runtime's `types/` is the source of truth for the
shared surface: two `declare module` blocks that both declare the same value
conflict, so these files declare only new names and merge into the iOS ones.
A program that includes only the Android types therefore sees the additions
but not the shared exports. The other `.d.ts` files in this repo describe the
Android platform classes, not this surface.

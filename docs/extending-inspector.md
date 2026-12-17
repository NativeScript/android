# The inspector and additional protocol domains

The runtime's inspector is V8's own, so out of the box it speaks only the
[domains V8 implements](https://chromedevtools.github.io/devtools-protocol/v8):
`Runtime`, `Debugger`, `Profiler`, `HeapProfiler`, `Console` and `Schema`.
Anything else a DevTools frontend sends, such as `DOM`, `CSS`, `Network` or
`Overlay`, is implemented in JavaScript by the app or a framework
(`@nativescript/core` implements `DOM`, `CSS` and `Network`).

The inspector exists only in debuggable apps.

## Connecting

The app listens on an abstract local socket named
`<applicationId>-inspectorServer` and speaks the protocol over WebSocket:

```sh
adb forward tcp:40000 localabstract:<applicationId>-inspectorServer
```

`ns debug android` does this for you. Any number of frontends can be
connected at once, for example Chrome DevTools and an IDE:

- Each frontend has its own V8 session. A reply goes only to the frontend
  that sent the command, so two frontends can use the same ids.
- Console messages reach every frontend that enabled `Runtime`, and each
  replays the history logged before it connected.
- Pausing is shared: when one frontend pauses or hits a breakpoint, every
  frontend with the debugger enabled sees the pause, and any of them can
  resume or step. A frontend that leaves while paused ends the pause only if
  no other frontend still has the debugger enabled.
- `Debugger.pause` stops JS that is running, and JS that is idle at the next
  function call, timers and Java callbacks included.
- Workers are offered to each frontend that sends `Target.setAutoAttach`, and
  each one's worker sessions are its own.
- Tracing has one owner: a `Tracing.start` while another frontend traces is
  an error. Streams opened with `Network.loadNetworkResource` belong to the
  frontend that opened them.
- A frontend that stops reading while more than 16M characters wait for it,
  and makes no progress for 30 seconds, is disconnected. Until then, whatever
  sends to it waits.

### Waiting for the debugger

When the empty file `/data/local/tmp/<applicationId>-debugbreak` exists at
startup (`ns debug android --debug-brk` creates it), the app consumes it and
waits before running any app code. Frontends connected during the wait are
waited for until each sends `Runtime.runIfWaitingForDebugger`, or leaves.
One that never sends it is waited for 3 seconds. The app then pauses in a
script named `nativescript-debug-brk.js`, before the first line of the app,
so breakpoints can still be set. After 30 seconds, the app stops waiting for
frontends to connect: one that connected in time still gets its wait and the
pause, and with none, the app continues without pausing.

The wait blocks the app's startup, so Android may report the app as not
responding before the 30 seconds are up.

## Implementing a domain in JavaScript

Implement domains with the [`ns:inspector`](ns-builtin-modules.md#nsinspector)
builtin module. Any number of parties (the app, `@nativescript/core`,
plugins) can serve the same domain: the runtime keeps which frontend enabled
which domain, events go only to the frontends that enabled theirs, and every
command reaches a chain of handlers that each answer it or pass it on:

```js
import { emit, handle, on, provide } from "ns:inspector";

provide("MyDomain");
on("enable", "MyDomain", (session) => {
    session.emit("MyDomain.thingChanged", { name: "first" });
});
handle("MyDomain.getThing", ({ name }, session, next) =>
    things.has(name) ? { thing: things.get(name) } : next());

emit("MyDomain.thingChanged", { name: "second" });
```

The section below describes the older global, `__registerDomainDispatcher`,
which one object per domain implements alone. Both can serve the same domain;
see [Using both](#using-both).

### `__registerDomainDispatcher`

Register an object for a domain with `__registerDomainDispatcher`. Its
methods are the domain's commands:

```js
__registerDomainDispatcher("MyDomain", function MyDomain() {
    this.enable = function () {
        return true;
    };
    this.disable = function () {
        return true;
    };
    this.getThing = function (params, message) {
        return { thing: lookUp(params.name) };
    };
});
```

The constructor runs once; a later registration for the same domain is
ignored. Domains belong to the main thread: commands for a worker's session
go to that worker's V8 inspector only.

#### Commands

A command whose method the object defines calls it with the command's
`params` and the whole message, and its return value answers the command:

| returned | reply |
|---|---|
| `true`, `undefined` or `null` | `{}` |
| an object with a `result` property | that object, with the command's id |
| any other object | the object as the `result` |
| `false`, or anything else | none yet; reply later (see below) |

A method that throws answers the command with an error, code `-32000`, whose
message is the thrown error's. A command the object does not define goes on
to V8, which answers that it does not know the method.

To answer later, send the reply with `__inspectorSendEvent`, using the `id`
of the message the method received:

```js
this.getLater = function (params, message) {
    fetchThing(params.name).then((thing) => {
        __inspectorSendEvent(JSON.stringify({ id: message.id, result: { thing } }));
    });
    return false;
};
```

That `id` is not the frontend's: the runtime gives each call its own, so
replies reach the right frontend even when two use the same id. The runtime
puts the frontend's id back before sending the reply. A reply to a frontend
that left, or to a command already answered, is dropped.

`Network.setCacheDisabled` and `Network.clearBrowserCache` cannot be
answered later: when the method returns `false`, the runtime answers them
with `{}` at once, and the later reply is dropped.

Commands also run while the app is paused, but promise callbacks do not:
they run only after the resume. A command that must work at a breakpoint
answers synchronously.

#### Enabling and disabling

Every frontend's `<Domain>.enable` calls `enable`, so it must tolerate being
called while the domain is already enabled. `<Domain>.disable` calls
`disable` only when no other frontend still has the domain enabled; until
then, the runtime answers it with `{}`. A frontend that leaves counts as
having disabled its domains, but `disable` is not called for it. A frontend
has the domain enabled while one of its `enable` calls has succeeded or is
still unanswered; an `enable` that throws, or that is answered later with an
error, does not count.

#### Events

`__inspectorSendEvent` sends a message with a `method`, an event, to every
connected frontend, whether or not it enabled the domain:

```js
__inspectorSendEvent(JSON.stringify({ method: "MyDomain.thingChanged", params: { name } }));
```

It cannot send an event to one frontend only; `ns:inspector`'s
`session.emit` can.

### Commands the runtime handles

Some commands never reach a JavaScript domain or V8:

- `Network.loadNetworkResource`, `IO.read` and `IO.close` read the app's
  files, such as source maps.
- `Tracing.start` and `Tracing.end` record a V8 trace.
- `Target.setAutoAttach` attaches frontends to workers, and
  `Target.setDiscoverTargets`, `Target.setRemoteLocations` and
  `Target.detachFromTarget` are acknowledged.

A message with a `sessionId` goes to that worker's V8 inspector.

`Network.setCacheDisabled` and `Network.clearBrowserCache` are applied by
the runtime first, then passed to a `Network` domain if the app registered
one (see [HTTP module cache controls](ns-builtin-modules.md)).

### Using both

Once `ns:inspector` has loaded, it sees every command for a domain V8 does
not implement before a `__registerDomainDispatcher` object does, except those
the runtime handles (above):

- A command without `ns:inspector` handlers, or whose last handler calls
  `next()`, goes on to the `__registerDomainDispatcher` object, then to the
  runtime's own answer (as for `Network.setCacheDisabled`), then to V8, which
  answers that it does not know the method. So a handler can add to a
  command the older object implements, or answer only some of its calls.
- `enable` and `disable` of a domain that something `provide`s are answered
  by the runtime and never reach the object. Those of a domain nothing
  provides go on to the object as before.
- A frontend that enabled a domain through the object, or sent its `enable`
  before `ns:inspector` loaded, counts as having it enabled once the domain
  is provided.
- `__inspectorSendEvent` still sends to every frontend; `ns:inspector`'s
  `emit` only to those that enabled the domain.

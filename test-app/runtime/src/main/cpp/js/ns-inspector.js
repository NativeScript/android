"use strict";

// The `ns:inspector` builtin module: inspector protocol domains served from
// JavaScript, by any number of independent parties. The runtime keeps which
// frontend enabled which domain; `provide` makes a domain answer `enable` and
// `disable`, `handle` adds a command handler to a per-method chain, `on`
// observes enables, disables and departures, and `emit` sends events to the
// frontends that enabled a domain. `subtype` makes the frontend treat objects
// as DOM nodes. See docs/ns-builtin-modules.md for the contract.
//
// The native side (InspectorModule.cpp) routes every command V8 does not
// implement through the router passed to `attach`, and is the only way out
// to a frontend. In release builds and in workers there is no client:
// `available` is false, no frontend ever connects, and every call still
// validates its arguments the same way.

const {
  available,
  attach,
  checkDomain,
  passOn,
  addSubtype,
  removeSubtype,
  connections,
  send,
  wrapObject,
  unwrapObject,
  releaseObjectGroup,
  addInspectedObject,
  captureStackTrace,
  monotonicTime,
  wallTime,
  logError,
} = binding;
const {
  Error,
  Map,
  Set,
  String,
  TypeError,
  ArrayIsArray,
  ArrayPrototypeIndexOf,
  ArrayPrototypePush,
  ArrayPrototypeSlice,
  ArrayPrototypeSplice,
  FunctionPrototypeApply,
  FunctionPrototypeCall,
  JSONStringify,
  MapPrototypeDelete,
  MapPrototypeGet,
  MapPrototypeSet,
  NumberIsInteger,
  ObjectDefineProperty,
  ObjectFreeze,
  PromisePrototypeThen,
  PromiseResolve,
  RegExpPrototypeTest,
  SetIteratorPrototypeNext,
  SetPrototypeAdd,
  SetPrototypeDelete,
  SetPrototypeHas,
  SetPrototypeValues,
  StringPrototypeIndexOf,
  StringPrototypeSlice,
  SymbolDispose,
} = primordials;

const kDomainName = /^[A-Z][A-Za-z0-9]*$/;
const kMemberName = /^[A-Za-z][A-Za-z0-9]*$/;
const kServerError = -32000;
// Answered on the socket thread before any domain is asked.
const kNativeMethods = ["Network.loadNetworkResource"];
const kBuckets = { __proto__: null, pre: 0, post: 2 };
// Embedder subtypes the frontend gives behavior to.
const kSubtypes = ["node"];

class ProtocolError extends Error {
  constructor(code, message) {
    if (!NumberIsInteger(code)) {
      throw new TypeError("ProtocolError code must be an integer");
    }
    super(message);
    this.code = code;
  }
}
ObjectDefineProperty(ProtocolError.prototype, "name", {
  value: "ProtocolError",
  writable: true,
  configurable: true,
});

function setValues(set) {
  const values = [];
  const iterator = SetPrototypeValues(set);
  for (;;) {
    const entry = SetIteratorPrototypeNext(iterator);
    if (entry.done) {
      return values;
    }
    ArrayPrototypePush(values, entry.value);
  }
}

function isParams(params) {
  return params !== null && typeof params === "object" && !ArrayIsArray(params);
}

// `value` as JSON, which must be an object: `toJSON` may turn it into
// anything, or into nothing.
function serializeObject(value, message) {
  if (!isParams(value)) {
    throw new TypeError(message);
  }
  const json = JSONStringify(value);
  if (typeof json !== "string" || json[0] !== "{") {
    throw new TypeError(message);
  }
  return json;
}

// Refused rather than coerced, so that other forms stay free to mean something.
function checkParams(params) {
  if (params !== undefined && !isParams(params)) {
    throw new TypeError("emit expects params to be an object");
  }
}

// The text of anything thrown, whatever it is.
function messageOf(error) {
  try {
    const message = error instanceof Error ? error.message : String(error);
    return typeof message === "string" ? message : String(message);
  } catch {
    return "";
  }
}

function report(error) {
  try {
    logError(error instanceof Error && typeof error.stack === "string" ? error.stack : `${error}`);
  } catch {
    // Reporting must not break the protocol bookkeeping around it.
  }
}

function checkDomainName(domain, what) {
  if (typeof domain !== "string" || !RegExpPrototypeTest(kDomainName, domain)) {
    throw new TypeError(`${what} expects a domain name such as 'Network'`);
  }
}

// [domain, member] of a "Domain.member" name, or a TypeError.
function splitMethod(method, what) {
  const dot = typeof method === "string" ? StringPrototypeIndexOf(method, ".") : -1;
  const domain = dot > 0 ? StringPrototypeSlice(method, 0, dot) : "";
  const member = dot > 0 ? StringPrototypeSlice(method, dot + 1) : "";
  if (!RegExpPrototypeTest(kDomainName, domain) || !RegExpPrototypeTest(kMemberName, member)) {
    throw new TypeError(`${what} expects a name such as 'Network.${what === "emit" ? "requestWillBeSent" : "getResponseBody"}'`);
  }
  return [domain, member];
}

function checkFunction(value, what) {
  if (typeof value !== "function") {
    throw new TypeError(`${what} expects a function`);
  }
}

function disposable(dispose) {
  let disposed = false;
  const run = () => {
    if (!disposed) {
      disposed = true;
      dispose();
    }
  };
  return ObjectFreeze(SymbolDispose === undefined
    ? { dispose: run }
    : { dispose: run, [SymbolDispose]: run });
}

// connectionId -> Session, for the frontends this module has a Session for.
const sessions = new Map();
// Connection ids whose Session app code was handed, which on("close") is for.
const exposed = new Set();
// Connection ids are never reused, so one that left stays left.
const departed = new Set();

class Session {
  #connectionId;
  #closed = false;

  constructor(connectionId) {
    this.#connectionId = connectionId;
  }

  get closed() {
    return this.#closed;
  }

  emit(method, params) {
    splitMethod(method, "emit");
    checkParams(params);
    if (this.#closed) {
      return;
    }
    const json = params === undefined ? "{}" : serializeObject(params, "emit expects params to be an object");
    send(this.#connectionId, `{"method":${JSONStringify(method)},"params":${json}}`);
  }

  wrapObject(value, options) {
    const objectGroup = options !== undefined && options !== null ? options.objectGroup : undefined;
    const generatePreview = options !== undefined && options !== null && !!options.generatePreview;
    this.#ensureOpen();
    return wrapObject(this.#connectionId, value,
      typeof objectGroup === "string" ? objectGroup : "", generatePreview);
  }

  unwrapObject(objectId) {
    if (typeof objectId !== "string") {
      throw new TypeError("unwrapObject expects an object id");
    }
    this.#ensureOpen();
    try {
      return unwrapObject(this.#connectionId, objectId);
    } catch (error) {
      throw new ProtocolError(kServerError, error instanceof Error ? error.message : `${error}`);
    }
  }

  releaseObjectGroup(objectGroup) {
    if (typeof objectGroup !== "string") {
      throw new TypeError("releaseObjectGroup expects a group name");
    }
    this.#ensureOpen();
    releaseObjectGroup(this.#connectionId, objectGroup);
  }

  addInspectedObject(get) {
    checkFunction(get, "addInspectedObject");
    this.#ensureOpen();
    addInspectedObject(this.#connectionId, get);
  }

  static isSession(value) {
    return value !== null && typeof value === "object" && #connectionId in value;
  }

  static close(session) {
    session.#closed = true;
  }

  static connectionId(session) {
    return session.#connectionId;
  }

  #ensureOpen() {
    if (this.#closed) {
      throw new Error("The session is closed");
    }
  }
}

function sessionFor(connectionId) {
  let session = MapPrototypeGet(sessions, connectionId);
  if (session === undefined) {
    session = new Session(connectionId);
    if (SetPrototypeHas(departed, connectionId)) {
      Session.close(session);
    } else {
      MapPrototypeSet(sessions, connectionId, session);
    }
  }
  return session;
}

// The Session of `connectionId`, for app code. Disable listeners still get it
// while the client leaves, before it is dropped from `sessions`.
function exposedSession(connectionId) {
  const session = sessionFor(connectionId);
  if (MapPrototypeGet(sessions, connectionId) === session) {
    SetPrototypeAdd(exposed, connectionId);
  }
  return session;
}

function reply(session, id, result) {
  if (session.closed) {
    return;
  }
  let json;
  try {
    json = result === undefined || result === null
      ? "{}"
      : serializeObject(result, "A command must answer with an object");
  } catch (error) {
    replyError(session, id, error);
    return;
  }
  send(Session.connectionId(session), `{"id":${JSONStringify(id)},"result":${json}}`);
}

function replyError(session, id, error) {
  if (session.closed) {
    return;
  }
  let isProtocolError = false;
  try {
    // Throws for a revoked proxy.
    isProtocolError = error instanceof ProtocolError;
  } catch {
    // Not one of ours.
  }
  if (!isProtocolError) {
    report(error);
  }
  let code = kServerError;
  if (isProtocolError) {
    try {
      // `code` is writable, so it may no longer be an integer.
      const candidate = error.code;
      if (NumberIsInteger(candidate)) {
        code = candidate;
      }
    } catch {
      // Keep the default.
    }
  }
  const message = messageOf(error);
  // Spelled out, like the result: an object here would go through any
  // toJSON the app installed on Object.prototype.
  send(Session.connectionId(session),
    `{"id":${JSONStringify(id)},"error":{"code":${code},"message":${JSONStringify(message || "Internal error")}}}`);
}

// Calls onResult or onError once `value` settles, right away when it is not
// a promise.
function whenSettled(value, onResult, onError) {
  let then;
  try {
    // `then` may be a getter, which may throw, and is read once: what it
    // returned is what the value is adopted with.
    then = value !== null && (typeof value === "object" || typeof value === "function")
      ? value.then
      : undefined;
  } catch (error) {
    onError(error);
    return;
  }
  if (typeof then !== "function") {
    onResult(value);
    return;
  }
  const adopt = {
    __proto__: null,
    then(resolve, reject) {
      return FunctionPrototypeCall(then, value, resolve, reject);
    },
  };
  PromisePrototypeThen(PromiseResolve(adopt), onResult, onError);
}

// --- Enable state ---------------------------------------------------------

// domain -> { count, alwaysEnabled }, for provided domains.
const providers = new Map();
// domain -> Set of connection ids that sent <domain>.enable and no disable
// since, whether or not the domain was provided then.
const recorded = new Map();
const recordedDomains = [];
// domain -> Set of connection ids the enable listeners were told about and
// the disable listeners were not since: the clients that have the provided,
// not alwaysEnabled, domain enabled.
const active = new Map();
// domain -> Set of connection ids a disposed provider served whose disable
// listeners have not run yet. Kept out of `active` so that a provider or an
// enable listener added meanwhile never treats them as enabled first.
const retiring = new Map();

function setFor(map, domain) {
  let set = MapPrototypeGet(map, domain);
  if (set === undefined) {
    set = new Set();
    MapPrototypeSet(map, domain, set);
    if (map === recorded) {
      ArrayPrototypePush(recordedDomains, domain);
    }
  }
  return set;
}

// Connection ids that have `domain` enabled: none unless it is provided.
function enabledIds(domain) {
  const provider = MapPrototypeGet(providers, domain);
  if (provider === undefined) {
    return [];
  }
  const ids = provider.alwaysEnabled ? connections() : setValues(setFor(active, domain));
  const result = [];
  for (let i = 0; i < ids.length; i++) {
    if (!SetPrototypeHas(departed, ids[i])) {
      ArrayPrototypePush(result, ids[i]);
    }
  }
  return result;
}

function isEnabledFor(domain, connectionId) {
  return ArrayPrototypeIndexOf(enabledIds(domain), connectionId) !== -1;
}

// --- Listeners --------------------------------------------------------------

// domain -> [entry], in registration order.
const enableListeners = new Map();
const disableListeners = new Map();
const closeListeners = [];

function addEntry(list, entry) {
  ArrayPrototypePush(list, entry);
  return disposable(() => {
    entry.active = false;
    const index = ArrayPrototypeIndexOf(list, entry);
    if (index !== -1) {
      ArrayPrototypeSplice(list, index, 1);
    }
  });
}

function listFor(map, key) {
  let list = MapPrototypeGet(map, key);
  if (list === undefined) {
    list = [];
    MapPrototypeSet(map, key, list);
  }
  return list;
}

// Listeners are user code that may throw, or pause, during which the client
// may leave or change the domain. Each runs from a copy of the list taken
// before the first one, skips those disposed meanwhile, and stops once
// `stillTrue` no longer holds. With a `connectionId`, the listeners get its
// session first, exposed only once one of them is about to run.
function fire(list, stillTrue, connectionId, ...rest) {
  if (list === undefined || list.length === 0) {
    return;
  }
  const entries = ArrayPrototypeSlice(list);
  let args;
  for (let i = 0; i < entries.length && stillTrue(); i++) {
    if (!entries[i].active) {
      continue;
    }
    if (args === undefined) {
      args = connectionId === undefined ? rest : [exposedSession(connectionId)];
      for (let j = 0; connectionId !== undefined && j < rest.length; j++) {
        ArrayPrototypePush(args, rest[j]);
      }
    }
    try {
      FunctionPrototypeApply(entries[i].listener, undefined, args);
    } catch (error) {
      report(error);
    }
  }
}

function isActive(domain, connectionId) {
  const set = MapPrototypeGet(active, domain);
  return set !== undefined && SetPrototypeHas(set, connectionId);
}

function isRetiring(domain, connectionId) {
  const set = MapPrototypeGet(retiring, domain);
  return set !== undefined && SetPrototypeHas(set, connectionId);
}

// domain -> Map of connectionId -> number of enable and disable transitions.
const transitions = new Map();

function transitionOf(domain, connectionId) {
  const counts = MapPrototypeGet(transitions, domain);
  const count = counts === undefined ? undefined : MapPrototypeGet(counts, connectionId);
  return count === undefined ? 0 : count;
}

function nextTransition(domain, connectionId) {
  let counts = MapPrototypeGet(transitions, domain);
  if (counts === undefined) {
    counts = new Map();
    MapPrototypeSet(transitions, domain, counts);
  }
  const count = transitionOf(domain, connectionId) + 1;
  MapPrototypeSet(counts, connectionId, count);
  return count;
}

// The client has the domain enabled now, if it is provided, the client
// enabled it, and the listeners have not been told yet.
function activate(domain, connectionId, params) {
  const provider = MapPrototypeGet(providers, domain);
  if (provider === undefined || provider.alwaysEnabled || SetPrototypeHas(departed, connectionId) ||
      !SetPrototypeHas(setFor(recorded, domain), connectionId) || isActive(domain, connectionId) ||
      isRetiring(domain, connectionId)) {
    return;
  }
  SetPrototypeAdd(setFor(active, domain), connectionId);
  const transition = nextTransition(domain, connectionId);
  const list = MapPrototypeGet(enableListeners, domain);
  if (list === undefined || list.length === 0) {
    return;
  }
  fire(list, () => transitionOf(domain, connectionId) === transition, connectionId, params);
}

function deactivate(domain, connectionId) {
  const set = MapPrototypeGet(active, domain);
  if (set === undefined || !SetPrototypeDelete(set, connectionId)) {
    const owed = MapPrototypeGet(retiring, domain);
    if (owed === undefined || !SetPrototypeDelete(owed, connectionId)) {
      return;
    }
  }
  const transition = nextTransition(domain, connectionId);
  const list = MapPrototypeGet(disableListeners, domain);
  if (list === undefined || list.length === 0) {
    return;
  }
  const session = sessionFor(connectionId);
  // Once its close listeners ran, the client is gone for good.
  fire(list, () => transitionOf(domain, connectionId) === transition &&
    (!session.closed || MapPrototypeGet(sessions, connectionId) === session), connectionId);
}

// --- Command chains -------------------------------------------------------

// "Domain.command" -> [entry], sorted by bucket, then registration order.
const handlers = new Map();

// One command's run through its chain. `next` from the last handler passes
// the command on to the runtime: to a __registerDomainDispatcher handler of
// the domain, the runtime's own answer, or V8's "wasn't found".
class Invocation {
  constructor(session, id, method, message, chain) {
    this.session = session;
    this.id = id;
    this.method = method;
    this.message = message;
    this.chain = chain;
    this.inDispatch = true;
    this.passed = false;
    this.answered = false;
  }

  run(index, params) {
    while (index < this.chain.length && !this.chain[index].active) {
      index++;
    }
    if (index === this.chain.length) {
      return this.passOn();
    }
    let called = false;
    const next = (...args) => {
      if (args.length !== 0) {
        throw new TypeError("next takes no arguments");
      }
      if (called) {
        throw new Error("next was already called");
      }
      called = true;
      if (this.answered || this.passed) {
        report(new Error(`${this.method} was already answered; a later next() runs nothing`));
        return undefined;
      }
      return this.run(index + 1, params);
    };
    return FunctionPrototypeCall(this.chain[index].handler, undefined, params, this.session, next);
  }

  passOn() {
    this.passed = true;
    // The router has returned already; inside it, returning false passes it on.
    if (!this.inDispatch && !this.session.closed) {
      passOn(Session.connectionId(this.session), this.message);
    }
    return undefined;
  }

  settle(value) {
    if (this.passed) {
      if (value !== undefined) {
        report(new Error(`${this.method} was passed on with next(); the value its handler returned is ignored`));
      }
      return;
    }
    this.answered = true;
    reply(this.session, this.id, value);
  }

  fail(error) {
    if (this.passed) {
      report(error);
      return;
    }
    this.answered = true;
    replyError(this.session, this.id, error);
  }
}

function dispatchCommand(connectionId, id, method, params, message) {
  const list = MapPrototypeGet(handlers, method);
  if (list === undefined || list.length === 0) {
    return false;
  }
  const invocation = new Invocation(exposedSession(connectionId), id, method, message,
    ArrayPrototypeSlice(list));
  let result;
  let threw = false;
  try {
    result = invocation.run(0, params === undefined ? {} : params);
  } catch (error) {
    threw = true;
    result = error;
  }
  // Through whenSettled too: a `then` getter it reads may call next().
  try {
    if (threw) {
      invocation.fail(result);
    } else {
      whenSettled(result, (value) => invocation.settle(value), (error) => invocation.fail(error));
    }
  } finally {
    invocation.inDispatch = false;
  }
  return !invocation.passed;
}

function dispatchEnable(connectionId, id, domain, enable, params) {
  if (!enable) {
    SetPrototypeDelete(setFor(recorded, domain), connectionId);
  }
  if (MapPrototypeGet(providers, domain) === undefined) {
    // Passed on; the runtime calls `enabled` once an enable stands.
    return false;
  }
  if (enable) {
    SetPrototypeAdd(setFor(recorded, domain), connectionId);
    activate(domain, connectionId, params === undefined ? {} : params);
  } else {
    deactivate(domain, connectionId);
  }
  reply(sessionFor(connectionId), id);
  return true;
}

const router = ObjectFreeze({
  __proto__: null,
  // An enable this module passed on stands: a legacy handler accepted it, or
  // nothing handles the domain yet. Maybe one this module loaded during.
  // Idempotent.
  enabled(connectionId, domain) {
    if (SetPrototypeHas(departed, connectionId)) {
      return;
    }
    SetPrototypeAdd(setFor(recorded, domain), connectionId);
    activate(domain, connectionId, undefined);
  },
  // Whether JS answers the command or takes it over; false passes it on.
  dispatch(connectionId, id, domain, command, params, message) {
    try {
      if (command === "enable" || command === "disable") {
        return dispatchEnable(connectionId, id, domain, command === "enable", params);
      }
      return dispatchCommand(connectionId, id, `${domain}.${command}`, params, message);
    } catch (error) {
      report(error);
      return false;
    }
  },
  closed(connectionId) {
    SetPrototypeAdd(departed, connectionId);
    const domains = ArrayPrototypeSlice(recordedDomains);
    const wasActive = [];
    for (let i = 0; i < domains.length; i++) {
      SetPrototypeDelete(MapPrototypeGet(recorded, domains[i]), connectionId);
      if (isActive(domains[i], connectionId) || isRetiring(domains[i], connectionId)) {
        ArrayPrototypePush(wasActive, domains[i]);
      }
    }
    let session = MapPrototypeGet(sessions, connectionId);
    if (session === undefined && wasActive.length !== 0) {
      session = new Session(connectionId);
      MapPrototypeSet(sessions, connectionId, session);
    }
    if (session === undefined) {
      return;
    }
    Session.close(session);
    for (let i = 0; i < wasActive.length; i++) {
      deactivate(wasActive[i], connectionId);
    }
    MapPrototypeDelete(sessions, connectionId);
    if (SetPrototypeDelete(exposed, connectionId)) {
      fire(closeListeners, () => true, undefined, session);
    }
    for (let i = 0; i < domains.length; i++) {
      const counts = MapPrototypeGet(transitions, domains[i]);
      if (counts !== undefined) {
        MapPrototypeDelete(counts, connectionId);
      }
    }
  },
});

// --- Public API -------------------------------------------------------------

function provide(domain, options) {
  checkDomainName(domain, "provide");
  if (options !== undefined && (options === null || typeof options !== "object")) {
    throw new TypeError("provide expects an options object");
  }
  const alwaysEnabled = options === undefined ? undefined : options.alwaysEnabled;
  if (alwaysEnabled !== undefined && typeof alwaysEnabled !== "boolean") {
    throw new TypeError("'alwaysEnabled' must be a boolean");
  }
  checkDomain(domain);
  let provider = MapPrototypeGet(providers, domain);
  if (provider !== undefined && provider.alwaysEnabled !== (alwaysEnabled === true)) {
    throw new Error(provider.alwaysEnabled
      ? `The ${domain} domain is already provided as always enabled`
      : `The ${domain} domain is already provided with enable and disable`);
  }
  const first = provider === undefined;
  if (first) {
    provider = { count: 0, alwaysEnabled: alwaysEnabled === true };
    MapPrototypeSet(providers, domain, provider);
  }
  provider.count++;
  if (first && !provider.alwaysEnabled) {
    // Clients that enabled it while nothing provided it.
    const ids = setValues(setFor(recorded, domain));
    for (let i = 0; i < ids.length && MapPrototypeGet(providers, domain) === provider; i++) {
      activate(domain, ids[i], undefined);
    }
  }
  return disposable(() => {
    provider.count--;
    if (provider.count !== 0 || MapPrototypeGet(providers, domain) !== provider) {
      return;
    }
    MapPrototypeDelete(providers, domain);
    // Every client the last provider served is told it is disabled, even when
    // a listener provides the domain again meanwhile; that replacement serves
    // each one only after it was told.
    const served = setFor(active, domain);
    const ids = setValues(served);
    const owed = setFor(retiring, domain);
    for (let i = 0; i < ids.length; i++) {
      SetPrototypeDelete(served, ids[i]);
      SetPrototypeAdd(owed, ids[i]);
    }
    for (let i = 0; i < ids.length; i++) {
      if (SetPrototypeHas(owed, ids[i])) {
        deactivate(domain, ids[i]);
      }
    }
    const replacement = MapPrototypeGet(providers, domain);
    if (replacement !== undefined && !replacement.alwaysEnabled) {
      const again = setValues(setFor(recorded, domain));
      for (let i = 0; i < again.length && MapPrototypeGet(providers, domain) === replacement; i++) {
        activate(domain, again[i], undefined);
      }
    }
  });
}

function handle(method, handler, options) {
  const parts = splitMethod(method, "handle");
  const domain = parts[0];
  const command = parts[1];
  checkFunction(handler, "handle");
  if (options !== undefined && (options === null || typeof options !== "object")) {
    throw new TypeError("handle expects an options object");
  }
  const order = options === undefined ? undefined : options.order;
  if (order !== undefined && order !== "pre" && order !== "post") {
    throw new TypeError("'order' must be 'pre' or 'post'");
  }
  checkDomain(domain);
  if (command === "enable" || command === "disable") {
    throw new Error(`${method} is answered by the runtime; use provide() and on('${command}')`);
  }
  if (ArrayPrototypeIndexOf(kNativeMethods, method) !== -1) {
    throw new Error(`${method} is answered by the runtime`);
  }
  const bucket = order === undefined ? 1 : kBuckets[order];
  const list = listFor(handlers, method);
  const entry = { handler, bucket, active: true };
  let index = list.length;
  while (index > 0 && list[index - 1].bucket > bucket) {
    index--;
  }
  ArrayPrototypeSplice(list, index, 0, entry);
  return disposable(() => {
    entry.active = false;
    const at = ArrayPrototypeIndexOf(list, entry);
    if (at !== -1) {
      ArrayPrototypeSplice(list, at, 1);
    }
  });
}

function on(event, domainOrListener, listener) {
  if (event === "close") {
    checkFunction(domainOrListener, "on('close')");
    return addEntry(closeListeners, { listener: domainOrListener, active: true });
  }
  if (event !== "enable" && event !== "disable") {
    throw new TypeError("on expects 'enable', 'disable' or 'close'");
  }
  checkDomainName(domainOrListener, `on('${event}')`);
  checkFunction(listener, `on('${event}')`);
  checkDomain(domainOrListener);
  const domain = domainOrListener;
  const entry = { listener, active: true };
  const result = addEntry(listFor(event === "enable" ? enableListeners : disableListeners, domain), entry);
  if (event === "enable") {
    // Taken before the first call: a client whose transition moves on
    // meanwhile was told by the activation that moved it.
    const ids = setValues(setFor(active, domain));
    const marks = [];
    for (let i = 0; i < ids.length; i++) {
      ArrayPrototypePush(marks, transitionOf(domain, ids[i]));
    }
    for (let i = 0; i < ids.length; i++) {
      fire([entry], () => transitionOf(domain, ids[i]) === marks[i] && isActive(domain, ids[i]) &&
        !SetPrototypeHas(departed, ids[i]), ids[i], undefined);
    }
  }
  return result;
}

function emit(method, params) {
  const domain = splitMethod(method, "emit")[0];
  const build = typeof params === "function";
  if (!build) {
    checkParams(params);
  }
  if (enabledIds(domain).length === 0) {
    return;
  }
  const prefix = `{"method":${JSONStringify(method)},"params":`;
  // User code (toJSON, the builder) may change who has the domain enabled,
  // so targets are read after it runs.
  if (!build) {
    const message = prefix +
      (params === undefined ? "{}" : serializeObject(params, "emit expects params to be an object")) + "}";
    const ids = enabledIds(domain);
    for (let i = 0; i < ids.length; i++) {
      send(ids[i], message);
    }
    return;
  }
  const ids = enabledIds(domain);
  for (let i = 0; i < ids.length; i++) {
    if (!isEnabledFor(domain, ids[i])) {
      continue;
    }
    const built = FunctionPrototypeCall(params, undefined, exposedSession(ids[i]));
    if (built === undefined) {
      continue;
    }
    const message = prefix +
      serializeObject(built, "emit's params function must return an object or undefined") + "}";
    if (isEnabledFor(domain, ids[i])) {
      send(ids[i], message);
    }
  }
}

function isEnabled(domain, session) {
  checkDomainName(domain, "isEnabled");
  if (session !== undefined && !Session.isSession(session)) {
    throw new TypeError("isEnabled expects a session from ns:inspector");
  }
  const ids = enabledIds(domain);
  if (session === undefined) {
    return ids.length !== 0;
  }
  return !session.closed && ArrayPrototypeIndexOf(ids, Session.connectionId(session)) !== -1;
}

function listSessions(domain) {
  if (domain !== undefined) {
    checkDomainName(domain, "sessions");
  }
  const ids = domain === undefined ? connections() : enabledIds(domain);
  const result = [];
  for (let i = 0; i < ids.length; i++) {
    ArrayPrototypePush(result, exposedSession(ids[i]));
  }
  return result;
}

if (available) {
  // [domain, connectionId] pairs: frontends that enabled a domain before
  // this module loaded.
  const enabledBefore = attach(router);
  for (let i = 0; i < enabledBefore.length; i++) {
    SetPrototypeAdd(setFor(recorded, enabledBefore[i][0]), enabledBefore[i][1]);
  }
}

// Mirrors instances of `prototype` with a RemoteObject subtype. The runtime
// matches them natively; only `describe` runs JS, for values already matched.
function subtype(prototype, name, options) {
  if (prototype === null || (typeof prototype !== "object" && typeof prototype !== "function")) {
    throw new TypeError("subtype expects a prototype object");
  }
  if (ArrayPrototypeIndexOf(kSubtypes, name) === -1) {
    throw new TypeError(`'${String(name)}' is not a supported subtype; expected "node"`);
  }
  if (options !== undefined && (options === null || typeof options !== "object")) {
    throw new TypeError("subtype expects an options object");
  }
  const describe = options === undefined ? undefined : options.describe;
  if (describe !== undefined && typeof describe !== "function") {
    throw new TypeError("'describe' must be a function");
  }
  const id = available ? addSubtype(prototype, name, describe) : 0;
  return disposable(() => {
    if (id !== 0) {
      removeSubtype(id);
    }
  });
}

exports.provide = provide;
exports.handle = handle;
exports.on = on;
exports.emit = emit;
exports.isEnabled = isEnabled;
exports.sessions = listSessions;
exports.subtype = subtype;
exports.ProtocolError = ProtocolError;
exports.monotonicTime = monotonicTime;
exports.wallTime = wallTime;
// Native, so that the trace starts at its caller.
exports.captureStackTrace = captureStackTrace;
ObjectFreeze(exports);

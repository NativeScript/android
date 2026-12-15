#ifndef LEAKPROBE_H_
#define LEAKPROBE_H_

#include "v8.h"

namespace tns {

// ns:runtime's findLeakCycles(): finds the JS <-> Java cycles the canary
// wrapper lifetime mode keeps alive, which the resurrecting mode breaks.
//
// Each heap has its own collector, so neither sees a cycle that crosses into
// the other: the runtime roots a canary record's state while Java holds the
// object, and Java holds an object while a canary is alive. The probe joins
// both heaps into one graph and asks what a single collector would keep:
// - the JS heap from a V8 heap snapshot, its roots minus the runtime's own
//   handles to canary records;
// - the Java heap from an HPROF dump (android.os.Debug.dumpHprofData), its GC
//   roots minus the runtime's object table, with Reference referents skipped;
// - the runtime's cross-heap edges: a live wrapper holds its Java object, and
//   a Java object holds its canary record (state, prototype, implementation).
// A recorded Java object nothing reaches is leaked; the report gives each
// leaked group a cycle through it, with a signature free of ids.
//
// Slow by design: it suspends the process for a full heap dump and parses it.
//
// Every heap snapshot of an attached isolate also gets the runtime's side as a
// V8 embedder graph: a "Java <class>" node per Java object the runtime wraps
// or keeps a canary record for, an ns:retain edge from a wrapper holding its
// object, ns:kept from an object to the resurrected wrapper it keeps, and
// ns:state, ns:key, ns:shell, ns:prototype, ns:callSuper, ns:metadata and
// ns:implementation from an object to what its canary record keeps.
// ns:runtime's prepareHeapSnapshot() adds the Java heap to the next one.
//
// Built into debug runtimes only (APPLICATION_IN_DEBUG).
class LeakProbe {
 public:
  // The report object, or empty with a JS exception pending.
  static v8::MaybeLocal<v8::Object> FindLeakCycles(v8::Isolate* isolate);

  // Dumps and parses the Java heap now, for the next heap snapshot taken of
  // isolate within timeoutMs: its embedder graph then also has the Java
  // objects the wrapped ones reach, with their fields and shallow sizes. Of
  // those Java's GC roots reach other than through the runtime's object table,
  // as few are roots as let the snapshot reach all of them. The result object,
  // or empty with a JS exception pending.
  static v8::MaybeLocal<v8::Object> PrepareHeapSnapshot(v8::Isolate* isolate, double timeoutMs);

  // Adds the embedder graph to isolate's heap snapshots.
  static void Attach(v8::Isolate* isolate);
};

}  // namespace tns

#endif /* LEAKPROBE_H_ */

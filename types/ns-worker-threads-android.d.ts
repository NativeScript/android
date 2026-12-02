// Android's additions to `ns:worker_threads`. The iOS runtime's
// types/ns-worker-threads.d.ts (@nativescript/ios) owns the module itself:
// `Worker`, `WorkerOptions`, `resourceLimits` and the event shapes. This file
// declares only names that one does not, so the two merge whichever is read
// first. It must stay a script (no top-level import or export): as a module,
// the block below would become an augmentation and fail in a program without
// the iOS declarations.

declare module "ns:worker_threads" {
  /**
   * An `android.os.Process` thread priority: one of its `THREAD_PRIORITY_*`
   * constants by camelCase name, or a nice value. A number outside -20..19 is
   * clamped into it; `NaN` throws a `TypeError`. Lowering a thread's nice
   * value below 0 may need a privilege the app does not hold.
   */
  export type WorkerAndroidPriority =
    | "lowest"
    | "background"
    | "lessFavorable"
    | "default"
    | "moreFavorable"
    | "foreground"
    | "display"
    | "urgentDisplay"
    | "video"
    | "audio"
    | "urgentAudio"
    | number;

  /**
   * Android-specific worker options. A non-object value throws a
   * `TypeError`; keys the runtime does not know are ignored.
   */
  export interface WorkerAndroidOptions {
    /**
     * The worker thread's priority; `"background"` when omitted. A value
     * that is neither a known name nor a number throws a `TypeError`. Wins
     * over the deprecated top-level `androidPriority` when both are given.
     */
    priority?: WorkerAndroidPriority;
  }

  export interface WorkerOptions {
    android?: WorkerAndroidOptions | null;
    /** @deprecated Use `android.priority`, which wins when both are given. */
    androidPriority?: WorkerAndroidPriority;
  }
}

// The same members on the script-level `WorkerOptions`, which the iOS
// declarations and the DOM libs also merge into, so the options type-check on
// the global constructor too.
interface WorkerOptions {
  android?: import("ns:worker_threads").WorkerAndroidOptions | null;
  /** @deprecated Use `android.priority`, which wins when both are given. */
  androidPriority?: import("ns:worker_threads").WorkerAndroidPriority;
}

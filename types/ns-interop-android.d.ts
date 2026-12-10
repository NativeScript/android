// Android's additions to `ns:interop`. The iOS runtime's types/ns-interop.d.ts
// (@nativescript/ios) owns the module itself: `NativeClass`, `initializer`,
// `Args`, `NativeInit`, `NativeBornOptions` and the options. This file declares
// only what Android adds to its interfaces, so the two merge whichever is read
// first. It must stay a script (no top-level import or export): as a module, the
// block below would become an augmentation and fail in a program without the
// iOS declarations.

declare module "ns:interop" {
  export interface NativeClassPlatformOptions {
    android?: {
      /**
       * Java interfaces the class implements besides what it extends, e.g.
       * `[android.view.View.OnClickListener]`. The static binding generator
       * prebuilds the class only when this is an array literal of types it can
       * name, such as `java.lang.Runnable` or one read from `ns:native`.
       */
      readonly interfaces?: readonly (abstract new (...args: any[]) => any)[];
    };
  }

  export interface NativeClassMembers<O> {
    android: O extends { readonly android?: { readonly interfaces?: infer L } } ? InterfaceMembers<L> : unknown;
  }

  /**
   * What the classes `android.interfaces` lists require: the `implementation`
   * object each interface's typings accept, which lists its abstract methods as
   * required and its default methods as optional, so a declared one is still
   * checked. Only literal lists name their interfaces.
   */
  type InterfaceMembers<L> = L extends readonly (infer C)[] ? UnionToIntersection<Implementation<C>> : unknown;

  // Interface typings declare `constructor(implementation)` and then `constructor()`;
  // inference reads overloads from the last, so both are matched.
  type Implementation<C> = C extends { new (implementation: infer I): any; new (): any } ? I : unknown;

  type UnionToIntersection<U> = (U extends unknown ? (u: U) => void : never) extends (i: infer I) => void
    ? I
    : unknown;

  export interface NativeInit {
    /**
     * The JNI signature of the Java constructor that ran, e.g.
     * `(Landroid/content/Context;)V`; `null` when the runtime cannot tell.
     */
    readonly signature?: string | null;
  }

  // `initializer` comes from the iOS package's declarations of this module. Without
  // them, these stand in, so a program with only the Android typings still compiles.
  const fallbackArgs: unique symbol;
  const fallbackNative: unique symbol;
  type InitializerKeys = typeof import("ns:interop") extends {
    readonly initializer: { readonly args: infer Args; readonly native: infer Native };
  }
    ? { args: Args; native: Native }
    : { args: typeof fallbackArgs; native: typeof fallbackNative };
  const initializerArgs: InitializerKeys["args"];
  const initializerNative: InitializerKeys["native"];

  global {
    namespace androidNative {
      /**
       * The options object of a Java class's constructor, which the generated
       * Android typings declare for every class: `A` unions its constructors'
       * parameter lists. `new X({ [initializer.args]: [context] })` is
       * `new X(context)`; a native subclass's constructor receives
       * `[initializer.native]` when Java created the instance.
       */
      interface ClassOptions<A> {
        readonly [initializerArgs]?: A;
        readonly [initializerNative]?: NativeInit;
      }
    }
  }

  // Only what is marked `export` above is exported.
  export {};
}

// Android's additions to `ns:interop`, and `ns:interop/android`. The shared
// declarations own `ns:interop` itself: `NativeClass`, `initializer`, `Args`,
// `NativeInit`, `NativeBornOptions` and the options. This file declares only
// what Android adds, so the two merge whichever is read first. It must stay a
// script (no top-level import or export), so the blocks merge instead of
// replacing the shared ones. The generated Android typings declare minimal
// `ClassOptions`, `NativeOptions` and `JavaArray` interfaces of their own, so
// these stay interfaces to merge with them.

declare module "ns:interop" {
  export interface NativeClassPlatformOptions {
    android?: {
      /**
       * Java interfaces the class implements besides what it extends, e.g.
       * `[android.view.View.OnClickListener]`. The static binding generator
       * prebuilds the class only when this is an array literal, or a constant
       * holding one, of types it can name, such as `java.lang.Runnable` or one
       * read from `ns:native`; it may spread such constants of the same file.
       * A constant the file writes to, such as by `push`, is not read.
       * The runtime generates the class instead when the list holds other types
       * by the time the class registers. A named class that implements more
       * interfaces than the list holds is kept, with a warning.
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
   * checked. A list whose element type is a union of interfaces, such as an
   * array literal, requires all of them.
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

  /**
   * The options a native subclass passes on to `super(options)` when its Java
   * base has a no-argument constructor, which runs when JS starts the
   * construction unless `[initializer.args]` lists other arguments. The
   * generated Android typings declare it on every class that can be subclassed.
   */
  export interface ClassOptions {
    readonly [initializer.args]?: unknown;
    readonly [initializer.native]?: NativeInit;
  }

  /**
   * The options a native subclass passes on to `super(options)` when its Java
   * base has no no-argument constructor: only those Java hands the constructor
   * when it creates the instance. A construction JS starts calls `super(...)`
   * with the Java constructor's arguments.
   */
  export interface NativeOptions {
    readonly [initializer.args]?: unknown;
    readonly [initializer.native]: NativeInit;
  }

  // Only what is marked `export` above is exported.
  export {};
}

declare module "ns:interop/android" {
  /**
   * Marks `value` as a Java `long` for overload resolution and argument
   * conversion: `method(long("123456789012"))` picks the `long` overload and
   * passes the full 64-bit value. The global `long` is the same function.
   */
  export function long(value: number | string): any;
  /** Marks `value` as a Java `byte`. The global `byte` is the same function. */
  export function byte(value: number): any;
  /** Marks `value` as a Java `short`. The global `short` is the same function. */
  export function short(value: number): any;
  /** Marks `value` as a Java `char`. The global `char` is the same function. */
  export function char(value: string | number): any;
  /** Marks `value` as a Java `float`. The global `float` is the same function. */
  export function float(value: number): any;
  /** Marks `value` as a Java `double`. The global `double` is the same function. */
  export function double(value: number): any;

  /**
   * A Java array: `newJavaArray` creates one, and Java methods take and return
   * them. Its index signature is inherited from Record, because one declared
   * directly would not merge with the generated typings' own declaration.
   */
  export interface JavaArray<T> extends Record<number, T> {
    length: number;
  }

  /**
   * Creates a Java array of `length` elements. `type` is a primitive type name
   * (`"int"`, `"char"`, `"boolean"`, …), a fully qualified Java class name
   * (`"java.lang.String"`), or a Java class (`java.lang.String`). Throws on a
   * non-integer or negative length, or a class name that does not resolve. The
   * global `Array.create` is the same function.
   */
  export function newJavaArray(type: string | (abstract new (...args: any[]) => any), length: number): JavaArray<any>;
}

// Two copies of the android-declarations.d.ts module form outputs write, a global form output's, the
// older forms of androidNative.Array and the runtime's ns:interop typings, in one program. A script, so nothing imports the modules.
declare const javaArray: import("ns:interop/android").JavaArray<number>;
declare const legacyArray: androidNative.Array<number>;
const fromJavaArray: androidNative.Array<number> = javaArray;
const fromLegacyArray: import("ns:interop/android").JavaArray<number> = legacyArray;
const element: number = javaArray[0] + legacyArray[0] + javaArray.length + legacyArray.length;
const created: androidNative.Array<string> = (null as unknown as typeof import("ns:interop/android")).newJavaArray("java.lang.String", 1);

declare const initializerArgs: typeof import("ns:interop").initializer.args;
const classOptions: import("ns:interop").ClassOptions = { [initializerArgs]: [] };
const nativeOptions: import("ns:interop").NativeOptions = {};
// @ts-expect-error an unrelated object is not an options object
const notOptions: import("ns:interop").ClassOptions = { foo: 1 };

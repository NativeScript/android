// Stands in for the runtime's ns:interop typings, which export explicitly and add the options' keys.
declare module "ns:interop" {
    export const initializer: { readonly args: unique symbol };
    export interface ClassOptions {
        readonly [initializer.args]?: unknown;
    }
    export interface NativeOptions {
        readonly [initializer.args]?: unknown;
    }
    export {};
}
declare module "ns:interop/android" {
    export interface JavaArray<T> {
        length: number;
        [index: number]: T;
    }
    export function newJavaArray(type: string, length: number): JavaArray<any>;
}

/* eslint-disable */
// collection-1.1.0-alpha01.jar
/// <reference path="./android-declarations.d.ts" />

declare module "ns:native/android/androidx.collection" {
	import * as ns_androidx_collection from "ns:native/android/androidx.collection";
	import * as ns_java_lang from "ns:native/android/java.lang";
	import * as ns_java_util from "ns:native/android/java.util";
	export class ArrayMap<K, V>  extends ns_java_util.Map<any,any> {
		public static class: ns_java_lang.Class<ns_androidx_collection.ArrayMap<any,any>>;
		public constructor(capacity: number);
		public constructor(map: ns_androidx_collection.SimpleArrayMap<any,any>);
		public constructor();
		public constructor(map: ns_androidx_collection.SimpleArrayMap<any,any>);
		public constructor(options: import("ns:interop").ClassOptions);
		public containsAll(collection: ns_java_util.Collection<any>): boolean;
		public putAll(array: ns_androidx_collection.SimpleArrayMap<any,any>): void;
		public putAll(map: ns_java_util.Map<any,any>): void;
		public removeAll(collection: ns_java_util.Collection<any>): boolean;
		public retainAll(collection: ns_java_util.Collection<any>): boolean;
		public entrySet(): ns_java_util.Set<ns_java_util.Map.Entry<any,any>>;
		public keySet(): ns_java_util.Set<any>;
		public values(): ns_java_util.Collection<any>;
	}
	export class ArraySet<E>  extends ns_java_lang.Object {
		public static class: ns_java_lang.Class<ns_androidx_collection.ArraySet<any>>;
		public constructor();
		public constructor(capacity: number);
		public constructor(set: ns_androidx_collection.ArraySet<E> | null);
		public constructor(set: ns_java_util.Collection<E> | null);
		public clear(): void;
		public ensureCapacity(minimumCapacity: number): void;
		public contains(key: any): boolean;
		public indexOf(key: any): number;
		public valueAt(index: number): E | null;
		public isEmpty(): boolean;
		public add(value: E | null): boolean;
		public append(value: E): void;
		public addAll(array: ns_androidx_collection.ArraySet<any>): void;
		public remove(object: any): boolean;
		public removeAt(index: number): E;
		public removeAll(array: ns_androidx_collection.ArraySet<any>): boolean;
		public size(): number;
		public toArray(): import("ns:interop/android").JavaArray<any>;
		public toArray(array: import("ns:interop/android").JavaArray<any>): import("ns:interop/android").JavaArray<any>;
		public equals(object: any): boolean;
		public hashCode(): number;
		public toString(): string;
		public iterator(): ns_java_util.Iterator<E>;
		public containsAll(collection: ns_java_util.Collection<any>): boolean;
		public addAll(collection: ns_java_util.Collection<any>): boolean;
		public removeAll(collection: ns_java_util.Collection<any>): boolean;
		public retainAll(collection: ns_java_util.Collection<any>): boolean;
	}
	export class CircularArray<E>  extends ns_java_lang.Object {
		public static class: ns_java_lang.Class<ns_androidx_collection.CircularArray<any>>;
		public constructor();
		public constructor(minCapacity: number);
		public addFirst(e: E): void;
		public addLast(e: E): void;
		public popFirst(): E;
		public popLast(): E;
		public clear(): void;
		public removeFromStart(numOfElements: number): void;
		public removeFromEnd(numOfElements: number): void;
		public getFirst(): E;
		public getLast(): E;
		public get(n: number): E;
		public size(): number;
		public isEmpty(): boolean;
	}
	export class CircularIntArray {
		public static class: ns_java_lang.Class<ns_androidx_collection.CircularIntArray>;
		public constructor();
		public constructor(minCapacity: number);
		public addFirst(e: number): void;
		public addLast(e: number): void;
		public popFirst(): number;
		public popLast(): number;
		public clear(): void;
		public removeFromStart(numOfElements: number): void;
		public removeFromEnd(numOfElements: number): void;
		public getFirst(): number;
		public getLast(): number;
		public get(n: number): number;
		public size(): number;
		public isEmpty(): boolean;
	}
	export class ContainerHelpers {
		public static class: ns_java_lang.Class<ns_androidx_collection.ContainerHelpers>;
		public static idealIntArraySize(need: number): number;
		public static idealLongArraySize(need: number): number;
		public static idealByteArraySize(need: number): number;
		public static equal(a: any, b: any): boolean;
	}
	export class LongSparseArray<E>  extends ns_java_lang.Cloneable {
		public static class: ns_java_lang.Class<ns_androidx_collection.LongSparseArray<any>>;
		public constructor();
		public constructor(initialCapacity: number);
		public constructor(options: import("ns:interop").ClassOptions);
		public clone(): ns_androidx_collection.LongSparseArray<any>;
		public get(key: number): any;
		public get(key: number, valueIfKeyNotFound: any): any;
		public delete(key: number): void;
		public remove(key: number): void;
		public remove(key: number, value: any): boolean;
		public removeAt(index: number): void;
		public replace(key: number, value: any): any;
		public replace(key: number, oldValue: any, newValue: any): boolean;
		public put(key: number, value: any): void;
		public putAll(other: ns_androidx_collection.LongSparseArray<any>): void;
		public putIfAbsent(key: number, value: any): any;
		public size(): number;
		public isEmpty(): boolean;
		public keyAt(index: number): number;
		public valueAt(index: number): any;
		public setValueAt(index: number, value: any): void;
		public indexOfKey(key: number): number;
		public indexOfValue(value: any): number;
		public containsKey(key: number): boolean;
		public containsValue(value: any): boolean;
		public clear(): void;
		public append(key: number, value: any): void;
		public toString(): string;
	}
	export class LruCache<K, V>  extends ns_java_lang.Object {
		public static class: ns_java_lang.Class<ns_androidx_collection.LruCache<any,any>>;
		public constructor(maxSize: number);
		public constructor(options: import("ns:interop").NativeOptions);
		public resize(maxSize: number): void;
		public get(key: K): V | null;
		public put(key: K, value: V): V | null;
		public trimToSize(maxSize: number): void;
		public remove(key: K): V | null;
		public entryRemoved(evicted: boolean, key: K, oldValue: V, newValue: V | null): void;
		public create(key: K): V | null;
		public sizeOf(key: K, value: V): number;
		public evictAll(): void;
		public size(): number;
		public maxSize(): number;
		public hitCount(): number;
		public missCount(): number;
		public createCount(): number;
		public putCount(): number;
		public evictionCount(): number;
		public snapshot(): ns_java_util.Map<K,V>;
		public toString(): string;
	}
	export abstract class MapCollections<K, V>  extends ns_java_lang.Object {
		public static class: ns_java_lang.Class<ns_androidx_collection.MapCollections<any,any>>;
		public static containsAllHelper(map: ns_java_util.Map<any,any>, collection: ns_java_util.Collection<any>): boolean;
		public static removeAllHelper(map: ns_java_util.Map<any,any>, collection: ns_java_util.Collection<any>): boolean;
		public static retainAllHelper(map: ns_java_util.Map<any,any>, collection: ns_java_util.Collection<any>): boolean;
		public toArrayHelper(offset: number): import("ns:interop/android").JavaArray<any>;
		public toArrayHelper(array: import("ns:interop/android").JavaArray<any>, offset: number): import("ns:interop/android").JavaArray<any>;
		public static equalsSetHelper(set: ns_java_util.Set<any>, object: any): boolean;
		public getEntrySet(): ns_java_util.Set<ns_java_util.Map.Entry<K,V>>;
		public getKeySet(): ns_java_util.Set<K>;
		public getValues(): ns_java_util.Collection<V>;
		public colGetSize(): number;
		public colGetEntry(param0: number, param1: number): any;
		public colIndexOfKey(param0: any): number;
		public colIndexOfValue(param0: any): number;
		public colGetMap(): ns_java_util.Map<K,V>;
		public colPut(param0: K, param1: V): void;
		public colSetValue(param0: number, param1: V): V;
		public colRemoveAt(param0: number): void;
		public colClear(): void;
	}
	export class SimpleArrayMap<K, V>  extends ns_java_lang.Object {
		public static class: ns_java_lang.Class<ns_androidx_collection.SimpleArrayMap<any,any>>;
		public constructor();
		public constructor(capacity: number);
		public constructor(map: ns_androidx_collection.SimpleArrayMap<K,V>);
		public constructor(options: import("ns:interop").ClassOptions);
		public clear(): void;
		public ensureCapacity(minimumCapacity: number): void;
		public containsKey(key: any): boolean;
		public indexOfKey(key: any): number;
		public containsValue(value: any): boolean;
		public get(key: any): V | null;
		public getOrDefault(key: any, defaultValue: V): V;
		public keyAt(index: number): K;
		public valueAt(index: number): V;
		public setValueAt(index: number, value: V): V;
		public isEmpty(): boolean;
		public put(key: K, value: V): V | null;
		public putAll(array: ns_androidx_collection.SimpleArrayMap<any,any>): void;
		public putIfAbsent(key: K, value: V): V | null;
		public remove(key: any): V | null;
		public remove(key: any, value: any): boolean;
		public removeAt(index: number): V;
		public replace(key: K, value: V): V | null;
		public replace(key: K, oldValue: V, newValue: V): boolean;
		public size(): number;
		public equals(object: any): boolean;
		public hashCode(): number;
		public toString(): string;
	}
	export class SparseArrayCompat<E>  extends ns_java_lang.Cloneable {
		public static class: ns_java_lang.Class<ns_androidx_collection.SparseArrayCompat<any>>;
		public constructor();
		public constructor(initialCapacity: number);
		public constructor(options: import("ns:interop").ClassOptions);
		public clone(): ns_androidx_collection.SparseArrayCompat<any>;
		public get(key: number): any;
		public get(key: number, valueIfKeyNotFound: any): any;
		public delete(key: number): void;
		public remove(key: number): void;
		public remove(key: number, value: any): boolean;
		public removeAt(index: number): void;
		public removeAtRange(index: number, size: number): void;
		public replace(key: number, value: any): any;
		public replace(key: number, oldValue: any, newValue: any): boolean;
		public put(key: number, value: any): void;
		public putAll(other: ns_androidx_collection.SparseArrayCompat<any>): void;
		public putIfAbsent(key: number, value: any): any;
		public size(): number;
		public isEmpty(): boolean;
		public keyAt(index: number): number;
		public valueAt(index: number): any;
		public setValueAt(index: number, value: any): void;
		public indexOfKey(key: number): number;
		public indexOfValue(value: any): number;
		public containsKey(key: number): boolean;
		public containsValue(value: any): boolean;
		public clear(): void;
		public append(key: number, value: any): void;
		public toString(): string;
	}
}

declare module "ns:native" {
	interface NativeModules {
		"ns:native/android/androidx.collection": typeof import("ns:native/android/androidx.collection");
	}
}


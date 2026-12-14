/* eslint-disable */
// collection-1.1.0-alpha01.jar
/// <reference path="android-declarations.d.ts"/>

declare namespace androidx {
	export namespace collection {
		export class ArrayMap<K, V>  extends java.util.Map<any,any> {
			public static class: java.lang.Class<androidx.collection.ArrayMap<any,any>>;
			public constructor(capacity: number);
			public constructor(map: androidx.collection.SimpleArrayMap<any,any>);
			public constructor();
			public constructor(map: androidx.collection.SimpleArrayMap<any,any>);
			public containsAll(collection: java.util.Collection<any>): boolean;
			public putAll(array: androidx.collection.SimpleArrayMap<any,any>): void;
			public putAll(map: java.util.Map<any,any>): void;
			public removeAll(collection: java.util.Collection<any>): boolean;
			public retainAll(collection: java.util.Collection<any>): boolean;
			public entrySet(): java.util.Set<java.util.Map.Entry<any,any>>;
			public keySet(): java.util.Set<any>;
			public values(): java.util.Collection<any>;
		}
	}
}

declare namespace androidx {
	export namespace collection {
		export class ArraySet<E>  extends java.lang.Object {
			public static class: java.lang.Class<androidx.collection.ArraySet<any>>;
			public constructor();
			public constructor(capacity: number);
			public constructor(set: androidx.collection.ArraySet<E> | null);
			public constructor(set: java.util.Collection<E> | null);
			public clear(): void;
			public ensureCapacity(minimumCapacity: number): void;
			public contains(key: any): boolean;
			public indexOf(key: any): number;
			public valueAt(index: number): E | null;
			public isEmpty(): boolean;
			public add(value: E | null): boolean;
			public append(value: E): void;
			public addAll(array: androidx.collection.ArraySet<any>): void;
			public remove(object: any): boolean;
			public removeAt(index: number): E;
			public removeAll(array: androidx.collection.ArraySet<any>): boolean;
			public size(): number;
			public toArray(): androidNative.Array<any>;
			public toArray(array: androidNative.Array<any>): androidNative.Array<any>;
			public equals(object: any): boolean;
			public hashCode(): number;
			public toString(): string;
			public iterator(): java.util.Iterator<E>;
			public containsAll(collection: java.util.Collection<any>): boolean;
			public addAll(collection: java.util.Collection<any>): boolean;
			public removeAll(collection: java.util.Collection<any>): boolean;
			public retainAll(collection: java.util.Collection<any>): boolean;
		}
	}
}

declare namespace androidx {
	export namespace collection {
		export class CircularArray<E>  extends java.lang.Object {
			public static class: java.lang.Class<androidx.collection.CircularArray<any>>;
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
	}
}

declare namespace androidx {
	export namespace collection {
		export class CircularIntArray {
			public static class: java.lang.Class<androidx.collection.CircularIntArray>;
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
	}
}

declare namespace androidx {
	export namespace collection {
		export class ContainerHelpers {
			public static class: java.lang.Class<androidx.collection.ContainerHelpers>;
			public static idealIntArraySize(need: number): number;
			public static idealLongArraySize(need: number): number;
			public static idealByteArraySize(need: number): number;
			public static equal(a: any, b: any): boolean;
		}
	}
}

declare namespace androidx {
	export namespace collection {
		export class LongSparseArray<E>  extends java.lang.Cloneable {
			public static class: java.lang.Class<androidx.collection.LongSparseArray<any>>;
			public constructor();
			public constructor(initialCapacity: number);
			public clone(): androidx.collection.LongSparseArray<any>;
			public get(key: number): any;
			public get(key: number, valueIfKeyNotFound: any): any;
			public delete(key: number): void;
			public remove(key: number): void;
			public remove(key: number, value: any): boolean;
			public removeAt(index: number): void;
			public replace(key: number, value: any): any;
			public replace(key: number, oldValue: any, newValue: any): boolean;
			public put(key: number, value: any): void;
			public putAll(other: androidx.collection.LongSparseArray<any>): void;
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
}

declare namespace androidx {
	export namespace collection {
		export class LruCache<K, V>  extends java.lang.Object {
			public static class: java.lang.Class<androidx.collection.LruCache<any,any>>;
			public constructor(maxSize: number);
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
			public snapshot(): java.util.Map<K,V>;
			public toString(): string;
		}
	}
}

declare namespace androidx {
	export namespace collection {
		export abstract class MapCollections<K, V>  extends java.lang.Object {
			public static class: java.lang.Class<androidx.collection.MapCollections<any,any>>;
			public static containsAllHelper(map: java.util.Map<any,any>, collection: java.util.Collection<any>): boolean;
			public static removeAllHelper(map: java.util.Map<any,any>, collection: java.util.Collection<any>): boolean;
			public static retainAllHelper(map: java.util.Map<any,any>, collection: java.util.Collection<any>): boolean;
			public toArrayHelper(offset: number): androidNative.Array<any>;
			public toArrayHelper(array: androidNative.Array<any>, offset: number): androidNative.Array<any>;
			public static equalsSetHelper(set: java.util.Set<any>, object: any): boolean;
			public getEntrySet(): java.util.Set<java.util.Map.Entry<K,V>>;
			public getKeySet(): java.util.Set<K>;
			public getValues(): java.util.Collection<V>;
			public colGetSize(): number;
			public colGetEntry(param0: number, param1: number): any;
			public colIndexOfKey(param0: any): number;
			public colIndexOfValue(param0: any): number;
			public colGetMap(): java.util.Map<K,V>;
			public colPut(param0: K, param1: V): void;
			public colSetValue(param0: number, param1: V): V;
			public colRemoveAt(param0: number): void;
			public colClear(): void;
		}
	}
}

declare namespace androidx {
	export namespace collection {
		export class SimpleArrayMap<K, V>  extends java.lang.Object {
			public static class: java.lang.Class<androidx.collection.SimpleArrayMap<any,any>>;
			public constructor();
			public constructor(capacity: number);
			public constructor(map: androidx.collection.SimpleArrayMap<K,V>);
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
			public putAll(array: androidx.collection.SimpleArrayMap<any,any>): void;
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
	}
}

declare namespace androidx {
	export namespace collection {
		export class SparseArrayCompat<E>  extends java.lang.Cloneable {
			public static class: java.lang.Class<androidx.collection.SparseArrayCompat<any>>;
			public constructor();
			public constructor(initialCapacity: number);
			public clone(): androidx.collection.SparseArrayCompat<any>;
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
			public putAll(other: androidx.collection.SparseArrayCompat<any>): void;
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
}

//Generics information:
//androidx.collection.ArrayMap:2
//androidx.collection.ArraySet:1
//androidx.collection.CircularArray:1
//androidx.collection.LongSparseArray:1
//androidx.collection.LruCache:2
//androidx.collection.MapCollections:2
//androidx.collection.SimpleArrayMap:2
//androidx.collection.SparseArrayCompat:1


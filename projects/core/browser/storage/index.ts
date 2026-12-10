import {
  type CreateSignalOptions,
  ErrorHandler,
  isSignal,
  signal,
  type WritableSignal,
} from '@angular/core';
import { isPlainObject, setupContext } from '@signality/core/internal';
import { toValue } from '@signality/core/utilities';
import type { MaybeSignal, WithInjector } from '@signality/core/types';
import { listener, setupSync } from '@signality/core/browser/listener';
import { watcher } from '@signality/core/reactivity/watcher';
import { proxySignal } from '@signality/core/reactivity/proxy-signal';

export interface StorageOptions<T> extends CreateSignalOptions<T>, WithInjector {
  /**
   * Storage type to use.
   * @default 'local'
   */
  readonly type?: 'local' | 'session';

  /**
   * Custom serializer for read/write operations.
   *
   * If not provided, the serializer is automatically inferred from the initial value type:
   * - `string` → pass-through (no transformation)
   * - `number` → handles Infinity, -Infinity, NaN
   * - `boolean` → strict true/false conversion
   * - `bigint` → string representation
   * - `Date` → ISO 8601 format
   * - `Map` → JSON array of entries
   * - `Set` → JSON array
   * - `object/array` → JSON serialization
   * - `null/undefined` → nothing to infer from, values are stored with `String()`
   *
   * @example
   * ```typescript
   * // Use built-in serializers
   * import { Serializers } from '@signality/core';
   *
   * const counter = storage('count', 0, {
   *   serializer: Serializers.number,
   * });
   *
   * // or create a custom serializer
   * const userSettings = storage('settings', defaultSettings, {
   *   serializer: {
   *     write: (v) => JSON.stringify(v),
   *     read: (s) => ({ ...defaultSettings, ...JSON.parse(s) }),
   *   },
   * });
   * ```
   */
  readonly serializer?: Serializer<T>;

  /**
   * Merge resolver function when reading from storage.
   *
   * Receives stored value and default value, returns the final value.
   * Default: shallow merge for objects ({ ...initialValue, ...stored })
   *
   * Useful for handling schema migrations when default has new properties.
   *
   * @example
   * ```typescript
   * const settings = storage('settings', { theme: 'dark', fontSize: 14 }, {
   *   mergeResolver: (stored, initial) => ({ ...initial, ...stored }),
   * });
   *
   * // Or with custom merge
   * const settings = storage('settings', defaultSettings, {
   *   mergeResolver: (stored, initial) => deepMerge(initial, stored),
   * });
   * ```
   */
  readonly mergeResolver?: (storedValue: T, initialValue: T) => T;
}

/**
 * Serializer interface for converting values to/from strings for storage.
 */
export interface Serializer<T> {
  readonly write: (value: T) => string;
  readonly read: (raw: string) => T;
}

/**
 * Custom event dispatched to synchronize `storage` signals within the same
 * document when the underlying storage is not a built-in `Storage` (e.g. a
 * proxied localStorage), because a `StorageEvent` cannot be constructed with a
 * non-built-in `storageArea`.
 */
const STORAGE_EVENT_NAME = 'signality-storage';

interface StorageEventLike {
  readonly key: string | null;
  readonly oldValue: string | null;
  readonly newValue: string | null;
  readonly storageArea: Storage | null;
}

/**
 * Signal-based wrapper around the [Web Storage API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API) (localStorage/sessionStorage).
 *
 * @param key - Storage key (can be a signal for dynamic keys)
 * @param initialValue - Default value if key doesn't exist
 * @param options - Configuration options
 * @returns A WritableSignal that automatically syncs with storage
 *
 * @remarks
 * A stored value that can't be read does not throw. The signal falls back to `initialValue`,
 * or keeps its current value when the change comes from another tab or another `storage()`,
 * and the error is passed to Angular's `ErrorHandler`. Writes through `set()`/`update()` throw.
 *
 * @example
 * Basic usage with automatic serialization:
 * ```typescript
 * @Component({
 *   template: '
 *     <input [(ngModel)]="username" />
 *     <p>Count: {{ count() }}</p>
 *     <button (click)="count.set(count() + 1)">Increment</button>
 *   '
 * })
 * export class UserPreview {
 *   readonly username = storage('username', '');
 *   readonly count = storage('counter', 0); // number serialization inferred
 *   readonly lastVisit = storage('lastVisit', new Date()); // Date serialization inferred
 * }
 * ```
 *
 * @example
 * With options:
 * ```typescript
 * const preferences = storage('prefs', defaultPrefs, {
 *   type: 'session',
 *   mergeWithInitial: true,
 * });
 * ```
 */
export function storage<T>(
  key: MaybeSignal<string>,
  initialValue: T,
  options?: StorageOptions<T>
): WritableSignal<T> {
  const { runInContext } = setupContext(options?.injector, storage);

  return runInContext(({ isServer, injector }) => {
    const type = options?.type ?? 'local';

    if (isServer || !storageAvailable(type)) {
      return signal(initialValue, options);
    }

    const targetStorage = type === 'local' ? window.localStorage : window.sessionStorage;

    if (ngDevMode && initialValue == null && !options?.serializer) {
      console.warn(
        `[storage] The initial value for "${toValue(key)}" is ${initialValue}, so the serializer ` +
          'cannot be inferred and values are stored with `String()`. ' +
          'Pass a `serializer` (e.g. `Serializers.object`) to store anything other than strings.'
      );
    }

    const serializer = resolveSerializer(initialValue, options);

    // Resolved lazily: a custom ErrorHandler may itself depend on `storage()`.
    const reportError = (message: string, cause: unknown): void => {
      const error = new Error(`[storage] ${message}`, { cause });
      let errorHandler: ErrorHandler;

      try {
        errorHandler = injector.get(ErrorHandler);
      } catch {
        // The ErrorHandler is still being created, and its own `storage()` failed.
        console.error(error);
        return;
      }

      errorHandler.handleError(error);
    };

    const processValue = (storedValue: T) => {
      if (options?.mergeResolver) {
        return options.mergeResolver(storedValue, initialValue);
      }

      if (isPlainObject(initialValue)) {
        if (typeof storedValue !== 'object' || storedValue === null || Array.isArray(storedValue)) {
          throw new TypeError('The stored value is not an object');
        }
        return { ...initialValue, ...storedValue };
      }

      if (Array.isArray(initialValue) && !Array.isArray(storedValue)) {
        throw new TypeError('The stored value is not an array');
      }

      return storedValue;
    };

    const readValue = (storageKey: string): T => {
      try {
        const raw = targetStorage.getItem(storageKey);

        if (raw !== null) {
          return processValue(serializer.read(raw));
        }
      } catch (error) {
        reportError(`Failed to read "${storageKey}"`, error);
        return initialValue;
      }

      if (initialValue != null) {
        try {
          writeValue(initialValue);
        } catch (error) {
          // A full or blocked storage is recoverable; an initial value that can't be serialized is a bug.
          if (!(error instanceof DOMException)) {
            throw error;
          }
          reportError(`Failed to write the initial value for "${storageKey}"`, error);
        }
      }

      return initialValue;
    };

    const dispatchStorageEvent = (
      key: string,
      oldValue: string | null,
      newValue: string | null
    ) => {
      const detail: StorageEventLike = { key, oldValue, newValue, storageArea: targetStorage };
      window.dispatchEvent(new CustomEvent<StorageEventLike>(STORAGE_EVENT_NAME, { detail }));
    };

    const writeValue = (value: T): void => {
      const storageKey = toValue(key);
      const oldValue = targetStorage.getItem(storageKey);

      if (value == null) {
        targetStorage.removeItem(storageKey);
        dispatchStorageEvent(storageKey, oldValue, null);
      } else {
        const serialized = serializer.write(value);
        if (oldValue !== serialized) {
          targetStorage.setItem(storageKey, serialized);
          dispatchStorageEvent(storageKey, oldValue, serialized);
        }
      }
    };

    const source = signal<T>(readValue(toValue(key)), options);

    const syncFromEvent = (event: StorageEventLike): void => {
      const currKey = toValue(key);

      if (event.key !== currKey || event.storageArea !== targetStorage) {
        return;
      }

      let newValue: T;

      try {
        newValue =
          event.newValue === null ? initialValue : processValue(serializer.read(event.newValue));
      } catch (error) {
        reportError(`Failed to read "${currKey}"`, error);
        return;
      }

      source.set(newValue);
    };

    setupSync(() => {
      // cross-document (other tab) changes to a built-in Storage arrive as a
      // native `'storage'` event fired by the browser.
      if (targetStorage instanceof Storage) {
        listener(window, 'storage', syncFromEvent);
      }

      // same-document changes arrive as the CustomEvent dispatched on write.
      listener<CustomEvent<StorageEventLike>>(window, STORAGE_EVENT_NAME, e =>
        syncFromEvent(e.detail)
      );
    });

    if (isSignal(key)) {
      watcher(key, newKey => source.set(readValue(newKey)));
    }

    return proxySignal(
      source,
      {
        set: (value: T) => {
          writeValue(value);
          source.set(value);
        },
      },
      { equal: options?.equal }
    );
  });
}

// `new Map()`/`new Set()` accept `null` and strings, so check for an array first.
function parseArray<T>(v: string): T[] {
  const value: unknown = JSON.parse(v);
  if (!Array.isArray(value)) {
    throw new TypeError(`"${v}" is not an array`);
  }
  return value;
}

export const Serializers = {
  string: {
    read: (v: string): string => v,
    write: (v: string): string => v,
  } satisfies Serializer<string>,

  number: {
    read: (v: string): number => {
      if (v === 'NaN') return NaN;

      // `Number()` also parses 'Infinity' and rejects trailing garbage, but reads a blank string as 0.
      const value = v.trim() === '' ? NaN : Number(v);
      if (Number.isNaN(value)) {
        throw new SyntaxError(`"${v}" is not a number`);
      }
      return value;
    },
    write: (v: number): string => {
      if (Number.isNaN(v)) return 'NaN';
      if (v === Infinity) return 'Infinity';
      if (v === -Infinity) return '-Infinity';
      return String(v);
    },
  } satisfies Serializer<number>,

  boolean: {
    read: (v: string): boolean => {
      if (v !== 'true' && v !== 'false') {
        throw new SyntaxError(`"${v}" is not a boolean`);
      }
      return v === 'true';
    },
    write: (v: boolean): string => (v ? 'true' : 'false'),
  } satisfies Serializer<boolean>,

  bigint: {
    read: (v: string): bigint => {
      // `BigInt()` reads a blank string as 0n.
      if (v.trim() === '') {
        throw new SyntaxError(`"${v}" is not a bigint`);
      }
      return BigInt(v);
    },
    write: (v: bigint): string => v.toString(),
  } satisfies Serializer<bigint>,

  /*
   * Date serializer - uses ISO 8601 format for maximum compatibility.
   */
  date: {
    read: (v: string): Date => {
      const date = new Date(v);
      if (Number.isNaN(date.getTime())) {
        throw new SyntaxError(`"${v}" is not a valid date`);
      }
      return date;
    },
    write: (v: Date): string => v.toISOString(),
  } satisfies Serializer<Date>,

  object: {
    read: <T>(v: string): T => JSON.parse(v) as T,
    write: <T>(v: T): string => JSON.stringify(v),
  } satisfies Serializer<unknown>,

  map: {
    read: <K, V>(v: string): Map<K, V> => new Map(parseArray<[K, V]>(v)),
    write: <K, V>(v: Map<K, V>): string => JSON.stringify([...v.entries()]),
  } satisfies Serializer<Map<unknown, unknown>>,

  set: {
    read: <T>(v: string): Set<T> => new Set(parseArray<T>(v)),
    write: <T>(v: Set<T>): string => JSON.stringify([...v]),
  } satisfies Serializer<Set<unknown>>,

  /*
   * Any serializer - fallback that treats everything as string.
   */
  any: {
    read: <T>(v: string): T => v as T,
    write: (v: unknown): string => String(v),
  } satisfies Serializer<unknown>,
} as const;

function resolveSerializer<T>(initialValue: T, options?: StorageOptions<T>): Serializer<T> {
  if (options?.serializer) {
    return options.serializer;
  }
  const type = inferSerializerType(initialValue);
  return Serializers[type] as Serializer<T>;
}

function inferSerializerType<T>(value: T): keyof typeof Serializers {
  if (value === null || value === undefined) {
    return 'any';
  }

  if (value instanceof Map) {
    return 'map';
  }

  if (value instanceof Set) {
    return 'set';
  }

  if (value instanceof Date) {
    return 'date';
  }

  switch (typeof value) {
    case 'string':
      return 'string';
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'bigint':
      return 'bigint';
    case 'object':
      return 'object';
    default:
      return 'any';
  }
}

function storageAvailable(type: 'local' | 'session'): boolean {
  let storage: Storage | undefined;

  try {
    storage = window[`${type}Storage`];
    const testKey = '__storage_test__';
    storage.setItem(testKey, testKey);
    storage.removeItem(testKey);
    return true;
  } catch (e) {
    return (
      e instanceof DOMException &&
      e.name === 'QuotaExceededError' &&
      storage !== undefined &&
      storage.length !== 0
    );
  }
}

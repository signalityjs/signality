import {
  computed,
  type CreateSignalOptions,
  inject,
  linkedSignal,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { ActivatedRoute, type NavigationExtras, type Params, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import type { Observable } from 'rxjs';
import { setupContext } from '@signality/core/internal';
import type { WithInjector } from '@signality/core/types';
import { proxySignal } from '@signality/core/reactivity/proxy-signal';

export interface QueryParamsValidator<T> {
  /**
   * Parse and validate data, throwing an error if validation fails.
   */
  parse(data: unknown): T;
}

/**
 * Subset of the [Standard Schema](https://standardschema.dev) specification (v1) that
 * `queryParams` relies on. Declared here so no extra dependency is required.
 */
export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown
    ) => StandardSchemaV1Result<Output> | Promise<StandardSchemaV1Result<Output>>;
    readonly types?: { readonly input: Input; readonly output: Output } | undefined;
  };
}

export type StandardSchemaV1Result<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<StandardSchemaV1Issue> };

export interface StandardSchemaV1Issue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined;
}

/**
 * Error exposed through `QueryParamsRef.error` when a Standard Schema reports issues.
 */
export class QueryParamsSchemaError extends Error {
  constructor(readonly issues: ReadonlyArray<StandardSchemaV1Issue>) {
    super(issues.map(issue => issue.message).join('; '));
    this.name = 'QueryParamsSchemaError';
  }
}

export interface QueryParamsRef<T> {
  /**
   * Writable signal containing validated query parameters.
   *
   * Reading throws an error if validation failed. Use `isValid()` to check before reading.
   * Writing navigates to the current route with the given query parameters, replacing the
   * existing ones.
   */
  readonly value: WritableSignal<T>;

  /**
   * Signal indicating whether the current query parameters are valid.
   * Returns `true` when validation succeeded, `false` when validation failed.
   */
  readonly isValid: Signal<boolean>;

  /**
   * Signal containing validation error, or null if valid.
   */
  readonly error: Signal<unknown | null>;
}

export type QueryParamsOptions<T extends Params = Params> = CreateSignalOptions<T> &
  WithInjector &
  Pick<NavigationExtras, 'replaceUrl'>;

export type QueryParamsWithSchemaOptions<T extends Params = Params> = QueryParamsOptions<T> & {
  /**
   * Validator schema. Either an object with a `parse` method (e.g., a Zod schema) or any
   * [Standard Schema](https://standardschema.dev) compliant schema (Zod, Valibot, ArkType, ...).
   *
   * When both are implemented, `parse` takes precedence. Standard Schemas must validate
   * synchronously.
   */
  readonly schema: QueryParamsValidator<T> | StandardSchemaV1<unknown, T>;
};

function parseWithSchema<T>(
  schema: QueryParamsWithSchemaOptions<Params>['schema'],
  data: unknown
): T {
  if ('parse' in schema && typeof schema.parse === 'function') {
    return schema.parse(data) as T;
  }

  const result = (schema as StandardSchemaV1<unknown, T>)['~standard'].validate(data);

  if (result instanceof Promise) {
    result.catch(() => undefined);
    throw new TypeError('`queryParams` does not support schemas that validate asynchronously.');
  }

  if (result.issues) {
    throw new QueryParamsSchemaError(result.issues);
  }

  return result.value;
}

/**
 * Reactive wrapper around the [Angular Router](https://angular.dev/guide/routing) query parameters.
 *
 * @param options - Optional configuration including signal options, injector and navigation behavior
 * @returns A writable signal containing the current query parameters
 *
 * @example
 * ```typescript
 * @Component({
 *   template: `
 *     <div>
 *       <p>Search: {{ searchParams().q }}</p>
 *       <p>Sort: {{ searchParams().sort }}</p>
 *       <button (click)="sortByDate()">Sort by date</button>
 *     </div>
 *   `
 * })
 * export class SearchParamsDemo {
 *   // Route: /search?q=angular&sort=name
 *   readonly searchParams = queryParams<{ q: string; sort: string }>();
 *
 *   sortByDate() {
 *     this.searchParams.update(params => ({ ...params, sort: 'date' }));
 *   }
 * }
 * ```
 */
export function queryParams<T extends Params = Params>(
  options?: QueryParamsOptions<T>
): WritableSignal<T>;

/**
 * Reactive wrapper around the [Angular Router](https://angular.dev/guide/routing) query parameters with schema validation.
 *
 * @param options - Configuration including schema validator
 * @returns A QueryParamsRef object with a writable value, isValid, and error signals
 *
 * @example
 * ```typescript
 * @Component({
 *   template: `
 *     @if (params.isValid()) {
 *       <p>Search: {{ params.value().q }}</p>
 *       <p>Page: {{ params.value().page }}</p>
 *       <button (click)="nextPage()">Next page</button>
 *     } @else {
 *       <p>Invalid parameters</p>
 *     }
 *   `
 * })
 * export class ValidatedSearchParamsDemo {
 *   readonly schema = z.object({
 *     q: z.string().min(1).optional(),
 *     page: z.coerce.number().int().positive().default(1),
 *   });
 *
 *   readonly params = queryParams({ schema: this.schema });
 *
 *   nextPage() {
 *     this.params.value.update(params => ({ ...params, page: params.page + 1 }));
 *   }
 * }
 * ```
 */
export function queryParams<T extends Params = Params>(
  options: QueryParamsWithSchemaOptions<T>
): QueryParamsRef<T>;

export function queryParams<T extends Params = Params>(
  options?: QueryParamsOptions<T> | QueryParamsWithSchemaOptions<T>
): WritableSignal<T> | QueryParamsRef<T> {
  const { runInContext } = setupContext(options?.injector, queryParams);

  return runInContext(() => {
    const router = inject(Router);
    const { queryParams: paramsChanges, snapshot } = inject(ActivatedRoute);

    const equal = options?.equal;
    const debugName = options?.debugName;
    const replaceUrl = options?.replaceUrl;
    const hasSchema = options && 'schema' in options && options.schema !== undefined;

    const rawParams = toSignal<T, T>(paramsChanges as Observable<T>, {
      initialValue: snapshot.queryParams as T,
    });

    const set = async (params: T, source: WritableSignal<T>) => {
      const succeeded = await router.navigate([], {
        queryParams: params,
        queryParamsHandling: 'replace',
        preserveFragment: true,
        replaceUrl,
      });

      if (succeeded) {
        source.set(params);
      }
    };

    if (!hasSchema) {
      const source = linkedSignal(rawParams, { equal, debugName });
      return proxySignal(source, { set }, { equal });
    }

    const schema = options.schema;

    const result = computed(() => {
      const value = rawParams();

      try {
        return { valid: true, value: parseWithSchema<T>(schema, value), error: null } as const;
      } catch (error) {
        return { valid: false, value, error } as const;
      }
    });

    const isValid = computed(() => result().valid);
    const error = computed(() => result().error);

    const parsedValue = proxySignal(
      linkedSignal(() => result().value, { equal, debugName }),
      { set },
      { equal }
    );

    const value = proxySignal(parsedValue, {
      get: parsed => {
        const { valid, error } = result();

        if (!valid) {
          throw error;
        }

        return parsed();
      },
    });

    return {
      value,
      isValid,
      error,
    };
  });
}

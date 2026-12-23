import {
  CommonConfig,
  config,
  DeveloperError,
  provider,
  Provider,
  ProviderSetup,
  systemInfo,
} from '@leyyo/core';
import { apiDocServing } from './serving.ts';
import { apiDocAttachWatch } from './attach-watch.ts';

/** Leyyo options of every API document (`.doc(...)`). */
export interface ApiDocOptions {
  /**
   * Where the document is served, below the context path: the format's default path when left
   * out (`/infra/openapi.json`, next to the probes and metrics, so one rule in front of a service
   * closes all of `/infra`), another path such as `/openapi.json` (one read from outside), or
   * `false` for a document that is only built (`document()`), never served.
   */
  readonly path?: string | false;
  /** The name of the API; the application's full package name by default (`@acme/orders-service`). */
  readonly title?: string;
  /** The version of the API; the application's package version by default. */
  readonly version?: string;
  /**
   * A longer text of the API; Markdown is allowed. By default `TITLE` of the config, else the
   * `description` of the application's package.json.
   */
  readonly description?: string;
}

/** Options an API document setup collects, by setup method. */
export interface ApiDocSetupOptions {
  readonly doc?: ApiDocOptions;
}

/** The setup of an API document: `.doc(...)`, the format's own method, `.attach()`. */
export class ApiDocSetup<
  P extends ApiDocProvider,
  O extends ApiDocSetupOptions = ApiDocSetupOptions,
> extends ProviderSetup<P, O> {
  /** The options every API document takes. */
  doc(options: ApiDocOptions): this {
    return this.set('doc', options);
  }
}

/**
 * Describes the API of the application in a format of its own (OpenAPI for HTTP, later AsyncAPI
 * for events): it builds the document from the contracts, the DTOs and the doc decorators, and
 * may serve it. The area holds several, one per format, named after it by default.
 */
export abstract class ApiDocProvider<N = unknown> extends Provider<N> {
  readonly area = 'api-doc';
  /** Where the document is served; `undefined`: not served. */
  readonly path: string | undefined;
  readonly title: string;
  readonly version: string;
  private readonly _description: string | undefined;
  private readonly _pages: string[] = [];
  /** The media type of the document, e.g. `application/json`. */
  abstract readonly mediaType: string;

  /**
   * Takes the format, the name and the options every API document shares.
   * @param tech The format: `openapi`.
   * @param name The name of the provider; the format by default.
   * @param options The options of `.doc(...)`.
   * @param defaultPath Where the format serves a document whose options give no path.
   * @throws {DeveloperError} `leyyo.doc.invalid-path`.
   */
  protected constructor(
    tech: string,
    name: string | undefined,
    options: ApiDocOptions = {},
    defaultPath?: string,
  ) {
    super(tech, name);
    const path = options.path === false ? undefined : (options.path ?? defaultPath);
    if (path !== undefined && !apiDocServing.isPath(path)) {
      throw new DeveloperError(
        'leyyo.doc.invalid-path',
        `The path of an API document is such as '/openapi.json', not '${path}'`,
        {
          path,
          hint: 'The document is served at this path below the context path of the HTTP server; it is one or more URL segments that start with /.',
          fix: "Give a path such as .doc({ path: '/openapi.json' }), leave it out for the default (/infra/openapi.json), or give path: false to build the document without serving it.",
        },
      );
    }
    this.path = path;
    this.title = options.title ?? systemInfo.name ?? 'api';
    this.version = options.version ?? systemInfo.version ?? '0.0.0';
    this._description = options.description;
  }

  /**
   * The text of the API: the one of `.doc(...)`, else `TITLE` of the config (read when the document
   * is built, after the load), else the `description` of the application's package.json.
   */
  get description(): string | undefined {
    const title = config.isLoaded ? config.get(CommonConfig).title : undefined;
    return this._description ?? title ?? systemInfo.description;
  }

  /**
   * The pages that show the document to people (Swagger UI, the AsyncAPI viewer), by their full
   * paths, context path included; set by a viewer when it serves them. `@leyyo/app-web` names them
   * in the API catalog (`service-doc`) and in `llms.txt` (doc-150).
   */
  get pages(): readonly string[] {
    return this._pages;
  }

  /**
   * Names a page that shows the document. Only the viewers of leyyo/doc-mono call it.
   * @internal
   */
  addPage(path: string): void {
    if (!this._pages.includes(path)) {
      this._pages.push(path);
    }
  }

  /**
   * Loads what the document describes but the process may not have loaded yet, the lazy classes
   * (`@Lazy()`), before `document()`: the served route and the hub declaration call it. A class
   * that fails to load is left out (logged) and `isPartial` says so; the next call tries again.
   * Nothing to load by default.
   */
  prepare(): Promise<ApiDocPreparation> {
    return Promise.resolve({ isPartial: false });
  }

  /** Builds the document from what is defined now. */
  abstract document(): Readonly<Record<string, unknown>>;
}

/** What `ApiDocProvider.prepare` loaded. */
export interface ApiDocPreparation {
  /** Whether a lazy class the document describes failed to load and is left out. */
  readonly isPartial: boolean;
}

provider.defineArea<ApiDocProvider>({
  area: 'api-doc',
  base: ApiDocProvider,
  multiple: true,
  // A host refuses a document it would have served, attached after its ready hook (record-39).
  onAttach: (doc) => {
    apiDocAttachWatch.added(doc);
  },
});

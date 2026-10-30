import {
  classNode,
  Injectable,
  OnBootstrap,
  provider,
  registry,
  setupError,
  type AnyClass,
  type ProviderFactory,
  type TypeNode,
} from '@leyyo/core';
import {
  ApiDocProvider,
  ApiDocSetup,
  docOf,
  JSON_SCHEMA_DIALECT,
  SchemaBuilder,
  type ApiDocSetupOptions,
  type FieldSchema,
  type JsonSchema,
} from '@leyyo/doc';
import {
  Controller,
  declaredSourcesOf,
  HttpList,
  HttpServerProvider,
  joinPath,
  routesOf,
  type ControllerOptions,
  type ErrorClass,
  type HttpMethod,
  type HttpRoute,
  type HttpSource,
} from '@leyyo/server';

/**
 * Options of `.openapi(...)`: parts of the OpenAPI document written as they are. Leyyo writes
 * `openapi`, `jsonSchemaDialect`, `paths` and `components.schemas`, and `info.title`,
 * `info.version` and `info.description` from `.doc(...)`.
 */
export interface OpenApiOptions {
  /** More of the Info Object: `contact`, `license`, `termsOfService`, `summary`. */
  readonly info?: Readonly<Record<string, unknown>>;
  /** The Server Objects, e.g. `[{ url: 'https://api.example.com' }]`. */
  readonly servers?: readonly Readonly<Record<string, unknown>>[];
  /** Security Scheme Objects by name, written to `components.securitySchemes`. */
  readonly securitySchemes?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** Security Requirement Objects every operation needs, e.g. `[{ bearer: [] }]`. */
  readonly security?: readonly Readonly<Record<string, readonly string[]>>[];
  /** Tag Objects: descriptions of the tags `@Tag` gives. */
  readonly tags?: readonly Readonly<Record<string, unknown>>[];
  readonly externalDocs?: Readonly<Record<string, unknown>>;
}

/** Options an OpenAPI document setup collects. */
export interface OpenApiSetupOptions extends ApiDocSetupOptions {
  readonly openapi?: OpenApiOptions;
}

/** The setup of `OpenApiProvider`. */
export class OpenApiSetup extends ApiDocSetup<OpenApiProvider, OpenApiSetupOptions> {
  /** The parts of the OpenAPI document Leyyo does not write itself. */
  openapi(options: OpenApiOptions): this {
    return this.set('openapi', options);
  }
}

/** The OpenAPI version the document follows. */
export const OPENAPI_VERSION = '3.1.0';

/** Name of the schema of error answers in `components.schemas`. */
export const ERROR_SCHEMA = 'leyyo.http.Error';

/** Name of the schema of the paging info of list answers in `components.schemas`. */
export const PAGINATION_SCHEMA = 'leyyo.http.Pagination';

const REF_PREFIX = '#/components/schemas/';

/** Methods whose input comes from the query by default; the others read the body. */
const QUERY_METHODS: readonly HttpMethod[] = ['GET', 'DELETE'];

/** The body of an error answer, as the server writes it. */
const ERROR_BODY: JsonSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'The class of the error; tells errors apart.' },
    message: { type: 'string' },
    params: { type: 'object' },
    items: { type: 'array', items: { $ref: `${REF_PREFIX}${ERROR_SCHEMA}` } },
    correlationId: { type: 'string' },
  },
  required: ['name', 'message', 'params'],
};

/** How a list answer (`HttpList`) was cut, as the server writes it. */
const PAGINATION_BODY: JsonSchema = {
  type: 'object',
  properties: {
    limit: { type: 'integer', minimum: 0, description: 'The limit the call really used.' },
    offset: { type: 'integer', minimum: 0, description: 'The offset the call really used.' },
    total: {
      type: 'integer',
      minimum: 0,
      description: 'The number of all records that match the filters.',
    },
    more: { type: 'boolean', description: 'More records follow; for lists that do not count.' },
  },
};

/** An error answer of one status: the errors that give it. */
interface ErrorAnswer {
  readonly status: number;
  readonly names: string[];
}

/**
 * The OpenAPI 3.1 document of the HTTP routes: every controller's routes with their parameters,
 * bodies, answers and errors, the DTOs as JSON Schema and what the doc decorators add.
 * `OpenApiProvider.create().doc({ path: '/openapi.json' }).attach()`; with a path,
 * `OpenApiHost` serves it below the context path. There is no library behind it; `native` is
 * `undefined`.
 */
export class OpenApiProvider extends ApiDocProvider<undefined> {
  readonly native = undefined;
  readonly mediaType = 'application/json';
  private readonly _options: OpenApiOptions;

  /** The setup of an OpenAPI document: `.openapi(...)`, `.doc(...)`, `.attach()`. */
  static create(name?: string): OpenApiSetup {
    const factory: ProviderFactory<OpenApiProvider, OpenApiSetupOptions> = (o, n) =>
      new OpenApiProvider(n, o);
    return new OpenApiSetup(name, factory);
  }

  protected constructor(name: string | undefined, options: Readonly<OpenApiSetupOptions>) {
    super('openapi', name, options.doc);
    this._options = options.openapi ?? {};
  }

  /**
   * Builds the document of the controllers (every class with `@Controller`, or `controllers`),
   * their paths below the context path of the attached HTTP server.
   */
  document(controllers?: readonly AnyClass[]): Readonly<Record<string, unknown>> {
    const builder = new SchemaBuilder({ refPrefix: REF_PREFIX });
    const contextPath = provider.find(HttpServerProvider)?.contextPath ?? '';
    const paths: Record<string, Record<string, unknown>> = {};
    for (const cls of controllers ?? registry.classesBy(registry.get(Controller))) {
      const [host] = registry.decoratorsOf(cls, { def: registry.get(Controller) });
      const basePath = (host?.options as ControllerOptions | undefined)?.path ?? '';
      for (const route of routesOf(cls, basePath)) {
        const path = joinPath(contextPath, route.path).replaceAll(/:([^/]+)/g, '{$1}');
        paths[path] = {
          ...paths[path],
          [route.method.toLowerCase()]: this._operation(cls, route, builder),
        };
      }
    }
    const o = this._options;
    return {
      openapi: OPENAPI_VERSION,
      jsonSchemaDialect: JSON_SCHEMA_DIALECT,
      info: {
        ...o.info,
        title: this.title,
        version: this.version,
        ...(this.description === undefined ? {} : { description: this.description }),
      },
      ...(o.servers === undefined ? {} : { servers: o.servers }),
      ...(o.security === undefined ? {} : { security: o.security }),
      ...(o.tags === undefined ? {} : { tags: o.tags }),
      ...(o.externalDocs === undefined ? {} : { externalDocs: o.externalDocs }),
      paths,
      components: {
        schemas: {
          ...builder.defs,
          [ERROR_SCHEMA]: ERROR_BODY,
          [PAGINATION_SCHEMA]: PAGINATION_BODY,
        },
        ...(o.securitySchemes === undefined ? {} : { securitySchemes: o.securitySchemes }),
      },
    };
  }

  private _operation(cls: AnyClass, route: HttpRoute, builder: SchemaBuilder): JsonSchema {
    const classDoc = docOf(cls);
    const doc = docOf(cls, route.member);
    const tags = [...new Set([...classDoc.tags, ...doc.tags])];
    const input =
      route.inputClass === undefined ? [] : this._inputOf(route, route.inputClass, builder);
    const parameters = input
      .filter((i) => i.source === 'path' || i.source === 'query' || i.source === 'header')
      .map((i) => ({
        name: i.key,
        in: i.source,
        required: i.source === 'path' || i.field.isRequired,
        schema: i.field.schema,
      }));
    const body = input.filter((i) => i.source === 'body' || i.source === 'upload');
    return {
      operationId: `${cls.name}.${route.member}`,
      ...(doc.summary === undefined ? {} : { summary: doc.summary }),
      ...(doc.description === undefined ? {} : { description: doc.description }),
      ...(tags.length === 0 ? {} : { tags }),
      ...(doc.deprecated === undefined && classDoc.deprecated === undefined
        ? {}
        : { deprecated: true }),
      ...(parameters.length === 0 ? {} : { parameters }),
      ...(body.length === 0 ? {} : { requestBody: this._body(body) }),
      responses: {
        ...this._success(route, builder),
        ...this._errors(route),
      },
    };
  }

  /** Every field of the input with its source, as the server reads it. */
  private _inputOf(
    route: HttpRoute,
    cls: AnyClass,
    builder: SchemaBuilder,
  ): readonly { readonly field: FieldSchema; readonly source: HttpSource; readonly key: string }[] {
    const declared = declaredSourcesOf(cls);
    const defaultSource: HttpSource = QUERY_METHODS.includes(route.method) ? 'query' : 'body';
    const args = route.input?.kind === 'ref' ? route.input.args : [];
    return builder.fields(cls, args).map((field) => {
      const source = declared.get(field.name);
      if (source !== undefined) {
        return { field, source: source.source, key: source.key };
      }
      return {
        field,
        source: route.params.includes(field.name) ? 'path' : defaultSource,
        key: field.name,
      };
    });
  }

  private _body(
    fields: readonly { readonly field: FieldSchema; readonly source: HttpSource }[],
  ): JsonSchema {
    const hasUpload = fields.some((f) => f.source === 'upload');
    const required = fields.filter((f) => f.field.isRequired).map((f) => f.field.name);
    const schema = {
      type: 'object',
      properties: Object.fromEntries(
        fields.map((f) => [
          f.field.name,
          f.source === 'upload' ? uploadSchema(f.field.node) : f.field.schema,
        ]),
      ),
      ...(required.length === 0 ? {} : { required }),
    };
    return {
      required: required.length > 0,
      content: { [hasUpload ? 'multipart/form-data' : 'application/json']: { schema } },
    };
  }

  private _success(route: HttpRoute, builder: SchemaBuilder): JsonSchema {
    const status =
      route.status ?? (route.output === undefined ? 204 : route.method === 'POST' ? 201 : 200);
    if (route.output === undefined) {
      return { [String(status)]: { description: 'Done' } };
    }
    const item = listItemOf(route.output);
    const schema =
      item === undefined
        ? builder.of(route.output)
        : {
            type: 'object',
            properties: {
              items: { type: 'array', items: builder.of(item) },
              pagination: { $ref: `${REF_PREFIX}${PAGINATION_SCHEMA}` },
            },
            required: ['items', 'pagination'],
          };
    return {
      [String(status)]: {
        description: item === undefined ? 'Done' : 'A page of records',
        content: { 'application/json': { schema } },
      },
    };
  }

  /** The declared errors by status, and 422 for an invalid input. */
  private _errors(route: HttpRoute): JsonSchema {
    const answers = new Map<number, ErrorAnswer>();
    const add = (status: number, name: string): void => {
      const answer = answers.get(status) ?? { status, names: [] };
      if (!answer.names.includes(name)) {
        answer.names.push(name);
      }
      answers.set(status, answer);
    };
    for (const error of route.throws) {
      add(statusOf(error), error.name);
    }
    if (route.inputClass !== undefined) {
      add(422, 'invalid input');
    }
    return Object.fromEntries(
      [...answers.values()]
        .sort((a, b) => a.status - b.status)
        .map((a) => [
          String(a.status),
          {
            description: a.names.join(', '),
            content: { 'application/json': { schema: { $ref: `${REF_PREFIX}${ERROR_SCHEMA}` } } },
          },
        ]),
    );
  }
}

/** The status an error class answers with: its `$status`, 500 without one. */
function statusOf(error: ErrorClass): number {
  const status = (error as { readonly defParams?: Readonly<Record<string, unknown>> }).defParams?.[
    '$status'
  ];
  return typeof status === 'number' ? status : 500;
}

/** The item type of `HttpList<T>`, sent as `{ items, pagination }`. */
function listItemOf(node: TypeNode): TypeNode | undefined {
  return node.kind === 'ref' && node.name === classNode(HttpList).name ? node.args[0] : undefined;
}

/** A file of a multipart form, or a list of them. */
function uploadSchema(node: TypeNode): JsonSchema {
  const file = { type: 'string', contentEncoding: 'binary' };
  return node.kind === 'array' ? { type: 'array', items: file } : file;
}

/**
 * Serves every OpenAPI document that has a path through the attached HTTP server, below its
 * context path; the document is built at the first request. Add it to the container next to
 * `HttpServerHost`.
 */
@Injectable()
export class OpenApiHost {
  /**
   * Adds the routes of the documents before the server starts.
   * @throws {DeveloperError} `leyyo.doc.no-server` when a document has a path and there is no
   * HTTP server.
   */
  @OnBootstrap()
  serve(): void {
    const docs = provider
      .list()
      .filter((p): p is OpenApiProvider => p instanceof OpenApiProvider && p.path !== undefined);
    if (docs.length === 0) {
      return;
    }
    const server = provider.find(HttpServerProvider);
    if (server === undefined) {
      throw setupError(
        'leyyo.doc.no-server',
        'An API document has a path but there is no HTTP server; attach one, or leave the path out',
        { docs: docs.map((d) => d.label) },
      );
    }
    for (const doc of docs) {
      let built: Readonly<Record<string, unknown>> | undefined;
      server.addRoute({
        method: 'GET',
        path: joinPath(server.contextPath, doc.path ?? ''),
        handle: () => {
          built ??= doc.document();
          return Promise.resolve({ status: 200, headers: {}, body: built });
        },
      });
    }
  }
}

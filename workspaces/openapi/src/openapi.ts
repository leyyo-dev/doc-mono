import {
  classNode,
  classOfNode,
  contractNames,
  Container,
  container as globalContainer,
  containerOf,
  Injectable,
  OnReady,
  provider,
  registry,
  setupError,
  type AnyClass,
  type ProviderFactory,
  type TypeNode,
  type HandlerContext,
} from '@leyyo/core';
import {
  ApiDocProvider,
  apiDocServing,
  ApiDocSetup,
  docOf,
  JSON_SCHEMA_DIALECT,
  SampleBuilder,
  SchemaBuilder,
  type SampleBuilderOptions,
  type ApiDocSetupOptions,
  type FieldSchema,
  type JsonSchema,
} from '@leyyo/doc';
import {
  HttpList,
  inputShapes,
  joinPath,
  mediaVersion,
  routesOf,
  UnacceptableVersionError,
  UnsupportedVersionError,
  type ErrorClass,
  type HttpRoute,
  type HttpSource,
} from '@leyyo/common-http';
import {
  Controller,
  HttpServerHost,
  HttpServerProvider,
  type ControllerOptions,
  HTTP_REQUEST,
  type HttpRequest,
} from '@leyyo/server';

/** Puts the HTTP request into the context of a call, as for a controller's route. */
const withHttpRequest = (ctx: HandlerContext, request: HttpRequest): void => {
  ctx.setLocal(HTTP_REQUEST, request);
};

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
  /**
   * The `example` of every parameter, request body and JSON answer (`SampleBuilder`): on by
   * default; `false` leaves them out, `{ seed }` gives other values.
   */
  readonly samples?: boolean | SampleBuilderOptions;
}

/** The sample builders of one document: of the requests and of the answers. */
interface Samplers {
  readonly input: SampleBuilder;
  readonly output: SampleBuilder;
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

/** Where the document is served by default, below the context path (`.doc({ path })`). */
export const OPENAPI_DEFAULT_PATH = '/infra/openapi.json';

/**
 * The OpenAPI version the document follows.
 * @see OpenAPI 3.1
 */
export const OPENAPI_VERSION = '3.1.0';

/** Name of the schema of error answers in `components.schemas`. */
export const ERROR_SCHEMA = 'leyyo.http.Error';

const REF_PREFIX = '#/components/schemas/';

/** The suffix of the definition of an answer that differs from the request's (`OrderDto.Response`). */
export const RESPONSE_SUFFIX = '.Response';

/** Replaces the `$ref`s of a schema (deeply) by the names `rename` gives; others stay. */
function renameRefs(value: unknown, rename: (name: string) => string): unknown {
  if (Array.isArray(value)) {
    return value.map((v) => renameRefs(v, rename));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) =>
      key === '$ref' && typeof v === 'string' && v.startsWith(REF_PREFIX)
        ? [key, REF_PREFIX + rename(v.slice(REF_PREFIX.length))]
        : [key, renameRefs(v, rename)],
    ),
  );
}

/** The definition names a schema refers to. */
function refsOf(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((v) => refsOf(v, into));
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, v] of Object.entries(value)) {
      if (key === '$ref' && typeof v === 'string' && v.startsWith(REF_PREFIX)) {
        into.add(v.slice(REF_PREFIX.length));
      } else {
        refsOf(v, into);
      }
    }
  }
  return into;
}

/**
 * The definitions of the requests and the answers as one set: an answer's definition
 * (`X.Response`) that is the same as the request's (`X`), down to the classes it holds, is
 * dropped for it; one with no request definition takes the plain name. What stays apart is what a
 * pipe of a side or a default made differ.
 * @returns The definitions and how the `$ref`s of the answers are renamed.
 */
function unifyDefs(
  input: Readonly<Record<string, JsonSchema>>,
  output: Readonly<Record<string, JsonSchema>>,
): { readonly defs: Record<string, JsonSchema>; readonly rename: (name: string) => string } {
  const base = (name: string): string =>
    name.endsWith(RESPONSE_SUFFIX) ? name.slice(0, -RESPONSE_SUFFIX.length) : name;
  const plain = (schema: JsonSchema): string => JSON.stringify(renameRefs(schema, base));
  const same = new Set(
    Object.keys(output).filter((o) => {
      const request = input[base(o)];
      return request !== undefined && plain(output[o] ?? {}) === JSON.stringify(request);
    }),
  );
  // The same only when every answer definition it holds is the same too.
  let isChanged = true;
  while (isChanged) {
    isChanged = false;
    for (const o of same) {
      if ([...refsOf(output[o])].some((r) => r in output && !same.has(r))) {
        same.delete(o);
        isChanged = true;
      }
    }
  }
  const rename = (name: string): string =>
    name in output && (same.has(name) || !(base(name) in input)) ? base(name) : name;
  const defs: Record<string, JsonSchema> = { ...input };
  for (const [name, schema] of Object.entries(output)) {
    if (!same.has(name)) {
      defs[rename(name)] = renameRefs(schema, rename) as JsonSchema;
    }
  }
  return { defs, rename };
}

/** `{ example }` of a schema, or nothing without a sampler or a value. */
function exampleOf(
  sampler: SampleBuilder | undefined,
  schema: JsonSchema,
  place: string,
): { readonly example?: unknown } {
  const example = sampler?.of(schema, place);
  return example === undefined ? {} : { example };
}

/** The fields of one error of an answer: its name, message and params (`ErrorItem`). */
const ERROR_ITEM_FIELDS: Record<string, JsonSchema> = {
  name: {
    type: 'string',
    description: 'The FQN of the error, or its class name without one; tells errors apart.',
  },
  message: { type: 'string', description: "In the caller's language." },
  params: { type: 'object' },
};

/** One error of an answer (`ErrorItem` of `@leyyo/core`). */
const ERROR_ITEM: JsonSchema = {
  type: 'object',
  properties: ERROR_ITEM_FIELDS,
  required: ['name', 'message', 'params'],
};

/** The body of an error answer, as the server writes it (`ErrorResponse` of `@leyyo/core`). */
const ERROR_BODY: JsonSchema = {
  type: 'object',
  properties: {
    ...ERROR_ITEM_FIELDS,
    items: {
      type: 'array',
      description: 'The errors of a multiple error, one level.',
      items: ERROR_ITEM,
    },
    status: {
      type: 'integer',
      minimum: 400,
      maximum: 599,
      description: 'The status of the answer, as the HTTP status gives it.',
    },
    time: { type: 'integer', description: 'When the answer was made, UTC epoch milliseconds.' },
    correlation: { type: 'string', description: 'The correlation id of the call.' },
    services: {
      type: 'array',
      description: 'The services the error went through: the first threw it, the last answered.',
      items: { type: 'string' },
    },
  },
  required: ['name', 'message', 'params', 'time'],
};

/** An error answer of one status: the errors that give it. */
interface ErrorAnswer {
  readonly status: number;
  readonly names: string[];
}

/**
 * The OpenAPI 3.1 document of the HTTP routes: every controller's routes with their parameters,
 * bodies, answers and errors, the DTOs as JSON Schema and what the doc decorators add.
 * `OpenApiProvider.create().attach()`; `OpenApiHost` serves it below the context path at
 * `/infra/openapi.json` (`OPENAPI_DEFAULT_PATH`), another `.doc({ path })`, or not with
 * `path: false`. There is no library behind it; `native` is
 * `undefined`.
 * @see OpenAPI 3.1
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
    super('openapi', name, options.doc, OPENAPI_DEFAULT_PATH);
    this._options = options.openapi ?? {};
  }

  /**
   * Builds the document of the controllers, their paths below the context path of the attached
   * HTTP server. `controllers` is a list of classes, or a container whose `@Controller` classes
   * are taken; the global container by default. `OpenApiHost` gives the container of the
   * application it runs in, so an application with its own `classes` documents only its own.
   */
  document(
    controllers: readonly AnyClass[] | Container = globalContainer,
  ): Readonly<Record<string, unknown>> {
    // One name per type in the document, for the requests and the answers alike.
    const names = contractNames.scope('OpenAPI');
    const builder = new SchemaBuilder({ refPrefix: REF_PREFIX, names });
    // Answers have builders of their own: pipes of the answer and defaults make them differ.
    const answers = new SchemaBuilder({
      refPrefix: REF_PREFIX,
      names,
      direction: 'output',
      nameSuffix: RESPONSE_SUFFIX,
    });
    const given = this._options.samples ?? true;
    const sampleOptions = given === true ? {} : given;
    const samplers =
      sampleOptions === false
        ? undefined
        : {
            input: new SampleBuilder(builder, sampleOptions),
            output: new SampleBuilder(answers, sampleOptions),
          };
    const contextPath = provider.find(HttpServerProvider)?.contextPath ?? '';
    const paths: Record<string, Record<string, unknown>> = {};
    // The versions of one method and path are one operation (OpenAPI has one per method).
    const versions = new Map<string, VersionedOperation[]>();
    const classes =
      controllers instanceof Container
        ? controllers.classesBy(registry.get(Controller))
        : controllers;
    for (const cls of classes) {
      const [host] = registry.decoratorsOf(cls, { def: registry.get(Controller) });
      const given = (host?.options as ControllerOptions | undefined)?.path ?? '';
      const read = typeof given === 'function' ? given() : given;
      const basePath = read === '' || read.startsWith('/') ? read : `/${read}`;
      for (const route of routesOf(cls, basePath)) {
        const path = joinPath(contextPath, route.path).replaceAll(/:([^/]+)/g, '{$1}');
        const method = route.method.toLowerCase();
        const operation = this._operation(cls, route, builder, answers, samplers);
        const key = `${method} ${path}`;
        versions.set(key, [...(versions.get(key) ?? []), { version: route.version, operation }]);
        paths[path] = { ...paths[path], [method]: operation };
      }
    }
    for (const [key, operations] of versions) {
      const [method = '', path = ''] = key.split(' ', 2);
      if (operations.length > 1 || operations.some((o) => o.version !== 1)) {
        paths[path] = { ...paths[path], [method]: mergeVersions(operations) };
      }
    }
    const o = this._options;
    const { defs, rename } = unifyDefs(builder.defs, answers.defs);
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
      paths: renameRefs(paths, rename),
      components: {
        schemas: {
          ...defs,
          [ERROR_SCHEMA]: ERROR_BODY,
        },
        ...(o.securitySchemes === undefined ? {} : { securitySchemes: o.securitySchemes }),
      },
    };
  }

  private _operation(
    cls: AnyClass,
    route: HttpRoute,
    builder: SchemaBuilder,
    answers: SchemaBuilder,
    samplers: Samplers | undefined,
  ): JsonSchema {
    const operationId = `${cls.name}.${route.member}`;
    const classDoc = docOf(cls);
    const doc = docOf(cls, route.member);
    const tags = [...new Set([...classDoc.tags, ...doc.tags])];
    const inputClass = inputClassOf(route);
    const input = inputClass === undefined ? [] : this._inputOf(route, inputClass, builder);
    // An object `@Example` of the input class gives the values of the fields it names.
    const given = (inputClass === undefined ? [] : docOf(inputClass).examples).find(
      (e): e is Record<string, unknown> => typeof e === 'object' && e !== null,
    );
    const parameters = input
      .filter((i) => i.source === 'path' || i.source === 'query' || i.source === 'header')
      .map((i) => ({
        name: i.key,
        in: i.source,
        required: i.source === 'path' || i.field.isRequired,
        schema: i.field.schema,
        ...(given !== undefined && i.field.name in given
          ? { example: given[i.field.name] }
          : exampleOf(samplers?.input, i.field.schema, `${operationId}.${i.key}`)),
      }));
    const body = input.filter((i) => i.source === 'body' || i.source === 'upload');
    return {
      operationId,
      ...(doc.summary === undefined ? {} : { summary: doc.summary }),
      ...(doc.description === undefined ? {} : { description: doc.description }),
      ...(tags.length === 0 ? {} : { tags }),
      ...(doc.deprecated === undefined && classDoc.deprecated === undefined
        ? {}
        : { deprecated: true }),
      ...(parameters.length === 0 ? {} : { parameters }),
      ...(body.length === 0
        ? {}
        : {
            requestBody: this._body(
              body,
              samplers?.input,
              `${operationId}.body`,
              given,
              route.version,
            ),
          }),
      responses: {
        ...this._success(route, answers, samplers?.output, `${operationId}.response`),
        ...this._errors(route, inputClass !== undefined),
      },
    };
  }

  /**
   * Every field of the input with its source, as the server reads it (`inputShapes`): the fields
   * of a DTO class from their own sources, those of an interface by the path and the method.
   */
  private _inputOf(
    route: HttpRoute,
    cls: AnyClass,
    builder: SchemaBuilder,
  ): readonly { readonly field: FieldSchema; readonly source: HttpSource; readonly key: string }[] {
    const sources = new Map(inputShapes.of(route).sources.map((s) => [s.field, s]));
    const args = route.input?.kind === 'ref' ? route.input.args : [];
    // Both list the fields of the class; the builder adds their schemas.
    return builder.fields(cls, args).flatMap((field) => {
      const source = sources.get(field.name);
      return source === undefined ? [] : [{ field, source: source.source, key: source.key }];
    });
  }

  private _body(
    fields: readonly { readonly field: FieldSchema; readonly source: HttpSource }[],
    sampler: SampleBuilder | undefined,
    place: string,
    given: Readonly<Record<string, unknown>> | undefined,
    version: number,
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
    // The body fields the class example names lie over the sample.
    const own = Object.entries(given ?? {}).filter(([name]) => name in schema.properties);
    const sample = exampleOf(sampler, schema, place).example;
    const example =
      own.length === 0 || typeof sample !== 'object' || sample === null
        ? sample
        : { ...sample, ...Object.fromEntries(own) };
    return {
      required: required.length > 0,
      content: hasUpload
        ? { 'multipart/form-data': { schema } }
        : {
            [mediaVersion.of('application/json', version)]: {
              schema,
              ...(example === undefined ? {} : { example }),
            },
          },
    };
  }

  private _success(
    route: HttpRoute,
    builder: SchemaBuilder,
    sampler: SampleBuilder | undefined,
    place: string,
  ): JsonSchema {
    const output = hasBody(route.output) ? route.output : undefined;
    const status =
      route.status ?? (output === undefined ? 204 : route.method === 'POST' ? 201 : 200);
    if (output === undefined) {
      return { [String(status)]: { description: 'Done' } };
    }
    // HttpList is a DTO like any other: `{ items, pagination }`.
    const schema = builder.of(output);
    const stream = route.eventStream;
    if (stream !== undefined) {
      // OpenAPI 3.1 has no item schema of a stream: the schema is of one event's data.
      const parts = [
        stream.id === undefined ? undefined : `the id of each is its ${stream.id}`,
        stream.event === undefined ? undefined : `named ${stream.event}`,
      ].filter((p) => p !== undefined);
      return {
        [String(status)]: {
          description: `Server-sent events, the data of each as the schema${parts.length === 0 ? '' : `; ${parts.join(', ')}`}`,
          content: { [mediaVersion.of('text/event-stream', route.version)]: { schema } },
        },
      };
    }
    return {
      [String(status)]: {
        description: isList(output) ? 'A page of records' : successText(status),
        content: {
          [mediaVersion.of('application/json', route.version)]: {
            schema,
            ...exampleOf(sampler, schema, place),
          },
        },
      },
    };
  }

  /** The declared errors by status, and 422 for an invalid input. */
  private _errors(route: HttpRoute, hasInput: boolean): JsonSchema {
    const answers = new Map<number, ErrorAnswer>();
    const add = (status: number, name: string): void => {
      const answer = answers.get(status) ?? { status, names: [] };
      if (!answer.names.includes(name)) {
        answer.names.push(name);
      }
      answers.set(status, answer);
    };
    for (const error of route.throws) {
      // The wire names it by its FQN; a class without one is warned about.
      contractNames.nameOf(error);
      add(statusOf(error), error.name);
    }
    if (hasInput) {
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

/**
 * The class the input of a route is validated with: its DTO class, else the class core makes for
 * an interface of `types.json` (a shape, `classOfNode`), as the server's pipeline finds it; the
 * server reads the fields of both through `inputShapes` (doc-122).
 */
function inputClassOf(route: HttpRoute): AnyClass | undefined {
  if (route.inputClass !== undefined) {
    return route.inputClass;
  }
  const node = route.input;
  return node?.kind === 'ref' ? classOfNode(node) : undefined;
}

/** One version of an operation. */
interface VersionedOperation {
  readonly version: number;
  readonly operation: JsonSchema;
}

/** An error answer of the versions: the standard error body, its names in the description. */
function versionError(given: unknown, name: string): JsonSchema {
  const description = (given as { readonly description?: unknown } | undefined)?.description;
  return {
    description: typeof description === 'string' ? `${description}, ${name}` : name,
    content: { 'application/json': { schema: { $ref: `${REF_PREFIX}${ERROR_SCHEMA}` } } },
  };
}

/**
 * The versions of one method and path as one operation (`@Version`): the latest version's, with
 * the media types of every version in its request body and answers (`application/json` for
 * version 1, `application/json; version=2`, ...), the parameters of every version, 406 (and 415
 * with a body) for a version the route lacks, and `x-leyyo-versions` with the operation of each.
 */
function mergeVersions(operations: readonly VersionedOperation[]): JsonSchema {
  const sorted = [...operations].sort((a, b) => a.version - b.version);
  const latest = sorted.at(-1)?.operation ?? {};
  type Part = Readonly<Record<string, unknown>>;
  const partOf = (value: unknown): Part =>
    typeof value === 'object' && value !== null ? (value as Part) : {};
  const parameters = new Map<string, unknown>();
  for (const { operation } of sorted.toReversed()) {
    for (const parameter of (operation['parameters'] as readonly Part[] | undefined) ?? []) {
      const key = `${String(parameter['in'])} ${String(parameter['name'])}`;
      if (!parameters.has(key)) {
        parameters.set(key, parameter);
      }
    }
  }
  const bodies = sorted.flatMap(({ operation }) =>
    operation['requestBody'] === undefined ? [] : [partOf(operation['requestBody'])],
  );
  const responses: Record<string, Part> = {};
  for (const { operation } of sorted) {
    for (const [status, answer] of Object.entries(partOf(operation['responses']))) {
      const known = responses[status];
      const part = partOf(answer);
      responses[status] = {
        ...known,
        ...part,
        ...(known?.['content'] === undefined && part['content'] === undefined
          ? {}
          : { content: { ...partOf(known?.['content']), ...partOf(part['content']) } }),
      };
    }
  }
  responses['406'] = versionError(responses['406'], UnacceptableVersionError.name);
  if (bodies.length > 0) {
    responses['415'] = versionError(responses['415'], UnsupportedVersionError.name);
  }
  return {
    ...latest,
    ...(parameters.size === 0 ? {} : { parameters: [...parameters.values()] }),
    ...(bodies.length === 0
      ? {}
      : {
          requestBody: {
            required: bodies.some((b) => b['required'] === true),
            content: Object.assign({}, ...bodies.map((b) => partOf(b['content']))) as Part,
          },
        }),
    responses,
    'x-leyyo-versions': sorted.map(({ version, operation }) => ({
      version,
      operationId: operation['operationId'],
      ...(operation['deprecated'] === true ? { deprecated: true } : {}),
    })),
  };
}

/** The status an error class answers with: its `$status`, 500 without one. */
function statusOf(error: ErrorClass): number {
  const status = (error as { readonly defParams?: Readonly<Record<string, unknown>> }).defParams?.[
    '$status'
  ];
  return typeof status === 'number' ? status : 500;
}

/** Whether a type is `HttpList<T>`, a page of records. */
/**
 * The reason phrases of the success statuses that carry a body; 'Done' is kept for an answer
 * without one.
 * @see RFC 9110 15.3
 */
const SUCCESS_TEXTS: Readonly<Record<number, string>> = {
  200: 'OK',
  201: 'Created',
  202: 'Accepted',
  203: 'Non-Authoritative Information',
  206: 'Partial Content',
  207: 'Multi-Status',
};

/** The description of a success answer with a body: the reason phrase of its status. */
function successText(status: number): string {
  return SUCCESS_TEXTS[status] ?? 'OK';
}

/**
 * Whether an output type carries a body: not missing and not `@Output('undefined')` (or a recorded
 * `void`), which a handler that answers nothing declares since a handler without an output type
 * is refused.
 */
function hasBody(node: TypeNode | undefined): node is TypeNode {
  return !(node === undefined || (node.kind === 'ref' && NO_BODY.has(node.name)));
}

/** The output types of a handler that answers nothing. */
const NO_BODY: ReadonlySet<string> = new Set(['undefined', 'void']);

function isList(node: TypeNode): boolean {
  return node.kind === 'ref' && node.name === classNode(HttpList).name;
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
   * Adds the routes of the documents when the application gets ready: after the bootstrap
   * hooks, which attach the server and the documents, and before `HttpServerHost` listens.
   * Nothing when `apiDocServing.isServed()` is off (`API_DOC_IS_SERVED`; outside a developer
   * machine and `development` by default). Every request runs the application's `http`
   * middleware first, as a controller's route does.
   * @throws {DeveloperError} `leyyo.doc.no-server` when a document has a path and there is no
   * HTTP server.
   */
  @OnReady({ before: [HttpServerHost] })
  serve(): void {
    if (!apiDocServing.isServed()) {
      return;
    }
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
        {
          docs: docs.map((d) => d.label),
          hint: 'A document with a path is served as a GET route of the HTTP server; without a server it cannot be served.',
          fix: "Attach an HTTP server at startup (e.g. NodeHttpProvider.create().http({ port: 8040 }).attach() of @leyyo/server-node), or leave the path out: .doc({ title: 'orders' }).",
        },
      );
    }
    // The controllers of the application this host runs in, not every class of the process.
    const container = containerOf(this);
    for (const doc of docs) {
      server.addRoute(
        apiDocServing.document(
          joinPath(server.contextPath, doc.path ?? ''),
          () => doc.document(container),
          withHttpRequest,
        ),
      );
    }
  }
}

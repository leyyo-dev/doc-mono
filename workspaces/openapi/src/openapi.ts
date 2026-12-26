import {
  classNode,
  classOfNode,
  contractNames,
  Container,
  container as globalContainer,
  containerOf,
  deprecations,
  Injectable,
  OnReady,
  OnShutdown,
  pipeline,
  provider,
  registry,
  ValidationError,
  setupError,
  type AnyClass,
  type ContractNameScope,
  type ProviderFactory,
  type TypeNode,
  type HandlerContext,
  securityDocs,
} from '@leyyo/core';
import {
  apiDocAttachWatch,
  ApiDocProvider,
  apiDocServing,
  ApiDocSetup,
  docOf,
  JSON_SCHEMA_DIALECT,
  SampleBuilder,
  SchemaBuilder,
  LEYYO_KEYWORD,
  leyyoKeyword,
  type SampleBuilderOptions,
  type ApiDocPreparation,
  type ApiDocSetupOptions,
  type FieldSchema,
  type JsonSchema,
} from '@leyyo/doc';
import {
  HttpList,
  httpListFilter,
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
  answerLinks,
  Controller,
  HttpServerHost,
  HttpServerProvider,
  type ControllerOptions,
  HTTP_REQUEST,
  httpServer,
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
  /**
   * Security Requirement Objects of the secured operations, e.g. `[{ bearer: [] }]`: written to
   * each operation, never to the document. Without it each operation gets the schemes its
   * `@Authenticate` accepts, as the security of the application describes them (`securityDocs` of
   * `@leyyo/core`: `@leyyo/security`), and without `securitySchemes` those schemes are written. An operation `@Public` opens (a decorator tagged
   * `opens-security`) gets `[]`, or `[{}, ...security]` when the application still reads an optional
   * caller there (an app middleware tagged `reads-caller`: `@ReadCaller` of `@leyyo/security`).
   */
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

/**
 * Name of the schema of error answers in `components.schemas`: the body every error shares; each
 * error class has a schema of its own on it, named as the wire names it (its FQN).
 */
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
  /** How the description names them: the class names (`invalid input` for the input's errors). */
  readonly names: string[];
  readonly classes: ErrorClass[];
}

/** The definitions of the error classes of one document, one each, named as the wire names it. */
class ErrorSchemas {
  readonly defs: Record<string, JsonSchema> = {};

  constructor(private readonly _names: ContractNameScope) {}

  /**
   * The `$ref` of an error class: its FQN, else its class name with the warning
   * `leyyo.core.fqn.missing` (`contractNames.nameOf`), the name the error body carries.
   * @throws {DeveloperError} `leyyo.core.contract.name-clash` when another type has the name.
   */
  refOf(error: ErrorClass): string {
    const name = contractNames.nameOf(error);
    this._names.claim(name, { key: contractNames.keyOfClass(error), label: name });
    this.defs[name] ??= {
      allOf: [
        { $ref: `${REF_PREFIX}${ERROR_SCHEMA}` },
        { type: 'object', properties: { name: { const: name } } },
      ],
    };
    return `${REF_PREFIX}${name}`;
  }

  /**
   * The JSON content of an error answer: the error's schema, or `oneOf` them told apart by `name`
   * when several errors give the status.
   */
  contentOf(refs: readonly string[]): JsonSchema {
    const unique = [...new Set(refs)];
    const [first] = unique;
    const schema =
      unique.length === 1 && first !== undefined
        ? { $ref: first }
        : {
            oneOf: unique.map(($ref) => ({ $ref })),
            discriminator: {
              propertyName: 'name',
              mapping: Object.fromEntries(unique.map((r) => [r.slice(REF_PREFIX.length), r])),
            },
          };
    return { 'application/json': { schema } };
  }
}

/** The `$ref`s of the error schemas an answer's JSON content holds (`ErrorSchemas.contentOf`). */
function errorRefsOf(answer: unknown): string[] {
  const content = (answer as { readonly content?: Record<string, unknown> } | undefined)?.content;
  const schema = (content?.['application/json'] as { readonly schema?: JsonSchema } | undefined)
    ?.schema;
  if (schema === undefined) {
    return [];
  }
  const ref = schema['$ref'];
  if (typeof ref === 'string') {
    return [ref];
  }
  const oneOf = schema['oneOf'];
  return Array.isArray(oneOf)
    ? oneOf.flatMap((o: unknown) => {
        const r = (o as { readonly $ref?: unknown }).$ref;
        return typeof r === 'string' ? [r] : [];
      })
    : [];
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
   * Loads the lazy controllers (`@Lazy() @Controller`, `httpServer.loadLazy`), so `document()` of
   * a container describes them too. One that fails to load is left out (logged by `loadLazy`) and
   * the document is partial.
   */
  override async prepare(): Promise<ApiDocPreparation> {
    const { failed } = await httpServer.loadLazy();
    return { isPartial: failed.length > 0 };
  }

  /**
   * The controllers the document describes: those of the container, then the lazy ones the server
   * mounted from their records and loaded since (the server mounts every record, and the class of
   * a lazy one is no class the container was given).
   */
  private _controllersOf(container: Container): AnyClass[] {
    const lazy = httpServer.controllerRoutes
      .filter((r) => r.fqn !== undefined)
      .flatMap((r) => (r.owner === undefined ? [] : [r.owner]));
    return [...new Set([...container.classesBy(registry.get(Controller)), ...lazy])];
  }

  /**
   * Builds the document of the controllers, their paths below the context path of the attached
   * HTTP server. `controllers` is a list of classes, or a container whose `@Controller` classes
   * are taken, with the lazy ones the server mounted from their records and loaded since
   * (`prepare`); the global container by default. `OpenApiHost` gives the container of the
   * application it runs in, so an application with its own `classes` documents only its own.
   */
  document(
    controllers: readonly AnyClass[] | Container = globalContainer,
  ): Readonly<Record<string, unknown>> {
    // One name per type in the document, for the requests and the answers alike.
    const names = contractNames.scope('OpenAPI');
    // One name per state machine too, written once under components (x-leyyo.stateMachines).
    const machineNames = contractNames.scope('OpenAPI state machines');
    const errors = new ErrorSchemas(names);
    const builder = new SchemaBuilder({ refPrefix: REF_PREFIX, names, machineNames });
    // Answers have builders of their own: pipes of the answer and defaults make them differ.
    const answers = new SchemaBuilder({
      refPrefix: REF_PREFIX,
      names,
      machineNames,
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
      controllers instanceof Container ? this._controllersOf(controllers) : controllers;
    for (const cls of classes) {
      const [host] = registry.decoratorsOf(cls, { def: registry.get(Controller) });
      const given = (host?.options as ControllerOptions | undefined)?.path ?? '';
      const read = typeof given === 'function' ? given() : given;
      const basePath = read === '' || read.startsWith('/') ? read : `/${read}`;
      for (const route of routesOf(cls, basePath)) {
        const path = joinPath(contextPath, route.path).replaceAll(/:([^/]+)/g, '{$1}');
        const method = route.method.toLowerCase();
        // A clash of a type the route names says the route (nvl-1025).
        const operation = builder.at(`${route.method} ${path} (${cls.name}.${route.member})`, () =>
          this._operation(cls, route, builder, answers, samplers, errors),
        );
        const key = `${method} ${path}`;
        versions.set(key, [...(versions.get(key) ?? []), { version: route.version, operation }]);
        paths[path] = { ...paths[path], [method]: operation };
      }
    }
    for (const [key, operations] of versions) {
      const [method = '', path = ''] = key.split(' ', 2);
      if (operations.length > 1 || operations.some((o) => o.version !== 1)) {
        paths[path] = { ...paths[path], [method]: mergeVersions(operations, errors) };
      }
    }
    const o = this._options;
    const { defs, rename } = unifyDefs(builder.defs, answers.defs);
    // One machine per name across both sides (machineNames), so merging them loses nothing.
    const machines = { ...builder.machines, ...answers.machines };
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
      ...(o.tags === undefined ? {} : { tags: o.tags }),
      ...(o.externalDocs === undefined ? {} : { externalDocs: o.externalDocs }),
      paths: renameRefs(paths, rename),
      components: {
        schemas: {
          ...defs,
          [ERROR_SCHEMA]: ERROR_BODY,
          ...errors.defs,
        },
        ...this._securitySchemes(),
        ...(Object.keys(machines).length === 0
          ? {}
          : { [LEYYO_KEYWORD]: { stateMachines: machines } }),
      },
    };
  }

  private _operation(
    cls: AnyClass,
    route: HttpRoute,
    builder: SchemaBuilder,
    answers: SchemaBuilder,
    samplers: Samplers | undefined,
    errors: ErrorSchemas,
  ): JsonSchema {
    const operationId = `${cls.name}.${route.member}`;
    const classDoc = docOf(cls);
    const doc = docOf(cls, route.member);
    const tags = [...new Set([...classDoc.tags, ...doc.tags])];
    const inputClass = inputClassOf(route);
    const input = inputClass === undefined ? [] : this._inputOf(route, inputClass, builder);
    // An object `@Example` of the input class gives the values of the fields it names; a filter
    // request of `httpListFilter.requestOf` without one gives a body its route takes (nvl-1031).
    const given =
      (inputClass === undefined ? [] : docOf(inputClass).examples).find(
        (e): e is Record<string, unknown> => typeof e === 'object' && e !== null,
      ) ?? httpListFilter.exampleOf(inputClass);
    // An input typed by an expression (`intersectionType(generic('Partial', Dto), toNode(IdDto))`)
    // is one value: the body or the query as it is, the path parameters added by name (doc-173).
    const value =
      inputClass === undefined &&
      route.input !== undefined &&
      inputShapes.of(route).kind === 'value'
        ? builder.of(route.input)
        : undefined;
    const valueSource = value === undefined ? undefined : inputShapes.defaultSourceOf(route.method);
    const valueParameters =
      value === undefined
        ? []
        : [
            ...route.params.map((name) => ({
              name,
              in: 'path',
              ...describedBy(route, name),
              required: true,
              schema: { type: 'string' },
            })),
            // An object in the query: each field a parameter of its own (`style: form`).
            ...(valueSource === 'query'
              ? [{ name: 'query', in: 'query', style: 'form', explode: true, schema: value }]
              : []),
          ];
    const parameters = [
      ...valueParameters,
      ...input
        .filter((i) => i.source === 'path' || i.source === 'query' || i.source === 'header')
        .map((i) => ({
          name: i.key,
          in: i.source,
          ...describedBy(route, i.field.name),
          required: i.source === 'path' || i.field.isRequired,
          schema: i.field.schema,
          ...(given !== undefined && i.field.name in given
            ? { example: given[i.field.name] }
            : exampleOf(samplers?.input, i.field.schema, `${operationId}.${i.key}`)),
        })),
    ];
    const body = input.filter((i) => i.source === 'body' || i.source === 'upload');
    const bodySchema =
      valueSource === 'body' && value !== undefined
        ? { schema: value, rules: {} }
        : this._wholeBody(route, inputClass, input, builder);
    // `@Deprecated` of core on the method, else on the class, as the server sends its headers.
    const deprecation = deprecations.of(cls, route.member) ?? deprecations.of(cls);
    const responses = {
      ...this._success(route, answers, samplers?.output, `${operationId}.response`),
      ...this._errors(route, inputClass !== undefined || value !== undefined, errors),
    };
    // The doc decorators of the application win over what the code that made the route says.
    const summary = doc.summary ?? route.doc?.summary;
    const description = doc.description ?? route.doc?.description;
    const operation: JsonSchema = {
      operationId,
      ...(summary === undefined ? {} : { summary }),
      ...(description === undefined ? {} : { description }),
      ...(tags.length === 0 ? {} : { tags }),
      ...(doc.deprecated === undefined &&
      classDoc.deprecated === undefined &&
      deprecation === undefined
        ? {}
        : { deprecated: true }),
      ...this._securityOf(cls, route.member),
      ...(parameters.length === 0 ? {} : { parameters }),
      ...(body.length === 0 && bodySchema?.schema === undefined
        ? {}
        : {
            requestBody: this._body(
              body,
              bodySchema,
              samplers?.input,
              `${operationId}.body`,
              given,
              route.version,
              route.doc?.bodyMediaTypes,
            ),
          }),
      responses:
        deprecation === undefined
          ? responses
          : withDeprecationHeaders(responses, deprecations.toHeaders(deprecation)),
    };
    return leyyoKeyword.add(operation, route.doc?.leyyo ?? {});
  }

  /**
   * `components.securitySchemes`: those of the options, else the schemes the security of the
   * application describes (`securityDocs` of `@leyyo/core`, security-6); none without either.
   */
  private _securitySchemes(): {
    readonly securitySchemes?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  } {
    const given = this._options.securitySchemes ?? securityDocs.source?.schemes();
    return given === undefined || Object.keys(given).length === 0 ? {} : { securitySchemes: given };
  }

  /**
   * The requirements of a handler from the security of the application, without
   * `OpenApiOptions.security`: one per described scheme its `@Authenticate` accepts (any of them);
   * `undefined` when none runs on it or none of its schemes is described.
   */
  private _acceptedOf(
    cls: AnyClass,
    member: string,
  ): readonly Readonly<Record<string, readonly string[]>>[] | undefined {
    const source = securityDocs.source;
    const names = source?.schemesOf(cls, member);
    if (source === undefined || names === undefined) {
      return undefined;
    }
    const described = this._options.securitySchemes ?? source.schemes();
    const accepted = names.filter((n) => described[n] !== undefined).map((n) => ({ [n]: [] }));
    return accepted.length === 0 ? undefined : accepted;
  }

  /**
   * The `security` of an operation: the document's requirements, `[]` for one `@Public` opens, or
   * `[{}, ...security]` there when the application reads an optional caller (`OpenApiOptions.security`);
   * nothing without requirements.
   */
  private _securityOf(
    cls: AnyClass,
    member: string,
  ): { readonly security?: readonly Readonly<Record<string, readonly string[]>>[] } {
    const security = this._options.security ?? this._acceptedOf(cls, member);
    if (security === undefined) {
      return {};
    }
    if (!isOpen(cls, member)) {
      return { security };
    }
    const readsCaller = pipeline.middleware.some(
      (m) => m.def.tags.includes('reads-caller') && (m.def.contexts ?? []).includes('http'),
    );
    return { security: readsCaller ? [{}, ...security] : [] };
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

  /**
   * The body of a route as the component of its input class (`$ref`), when the whole class is
   * the body (doc-132): every field comes from the body under its own name, none is an upload,
   * and the class takes no type arguments. A body made of some of the fields (the rest in the
   * path, the query or the headers) is written in place.
   */
  private _wholeBody(
    route: HttpRoute,
    inputClass: AnyClass | undefined,
    input: readonly {
      readonly field: FieldSchema;
      readonly source: HttpSource;
      readonly key: string;
    }[],
    builder: SchemaBuilder,
  ): { readonly schema?: JsonSchema; readonly rules: JsonSchema } | undefined {
    if (inputClass === undefined) {
      return undefined;
    }
    const isWhole =
      (route.input?.kind !== 'ref' || route.input.args.length === 0) &&
      input.length === builder.fields(inputClass).length &&
      input.every((i) => i.source === 'body' && i.key === i.field.name);
    return isWhole
      ? { schema: builder.of(inputClass), rules: {} }
      : { rules: builder.classRules(inputClass) };
  }

  private _body(
    fields: readonly { readonly field: FieldSchema; readonly source: HttpSource }[],
    whole: { readonly schema?: JsonSchema; readonly rules: JsonSchema } | undefined,
    sampler: SampleBuilder | undefined,
    place: string,
    given: Readonly<Record<string, unknown>> | undefined,
    version: number,
    mediaTypes: readonly string[] = ['application/json'],
  ): JsonSchema {
    const hasUpload = fields.some((f) => f.source === 'upload');
    const required = fields.filter((f) => f.field.isRequired).map((f) => f.field.name);
    const properties = Object.fromEntries(
      fields.map((f) => [
        f.field.name,
        f.source === 'upload' ? uploadSchema(f.field.node) : f.field.schema,
      ]),
    );
    // The class rules of the input class hold on a body written in place too (doc-8).
    const schema: JsonSchema = whole?.schema ?? {
      type: 'object',
      properties,
      ...(required.length === 0 ? {} : { required }),
      ...whole?.rules,
    };
    // The body fields the class example names lie over the sample.
    const own = Object.entries(given ?? {}).filter(([name]) => name in properties);
    const sample = exampleOf(sampler, schema, place).example;
    const example =
      own.length === 0 || typeof sample !== 'object' || sample === null
        ? sample
        : { ...sample, ...Object.fromEntries(own) };
    return {
      // A value input (no fields of a class) is the body itself.
      required: required.length > 0 || (fields.length === 0 && whole?.schema !== undefined),
      content: hasUpload
        ? { 'multipart/form-data': { schema } }
        : Object.fromEntries(
            // Each media type of `@RouteDoc`'s `bodyMediaTypes` takes the same schema, in order.
            mediaTypes.map((type) => [
              mediaVersion.of(type, version),
              { schema, ...(example === undefined ? {} : { example }) },
            ]),
          ),
    };
  }

  /**
   * The answers of a route that succeeds: none (204), one body, or server-sent events for an
   * `@EventStream` route.
   * @see HTML Living Standard (Server-Sent Events)
   */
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

  /** The declared errors by status, and 422 (`ValidationError`) for an invalid input. */
  private _errors(route: HttpRoute, hasInput: boolean, errors: ErrorSchemas): JsonSchema {
    const answers = new Map<number, ErrorAnswer>();
    const add = (status: number, name: string, error: ErrorClass): void => {
      const answer = answers.get(status) ?? { status, names: [], classes: [] };
      if (!answer.names.includes(name)) {
        answer.names.push(name);
      }
      if (!answer.classes.includes(error)) {
        answer.classes.push(error);
      }
      answers.set(status, answer);
    };
    for (const error of route.throws) {
      add(statusOf(error), error.name, error);
    }
    if (hasInput) {
      add(422, 'invalid input', ValidationError);
    }
    return Object.fromEntries(
      [...answers.values()]
        .sort((a, b) => a.status - b.status)
        .map((a) => [
          String(a.status),
          {
            description: a.names.join(', '),
            content: errors.contentOf(a.classes.map((c) => errors.refOf(c))),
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

/**
 * What each deprecation header of a route says (`deprecations.toHeaders` of core).
 * @see RFC 9745 2
 * @see RFC 8594 3
 * @see RFC 8288 3
 */
const DEPRECATION_HEADER_TEXTS: Readonly<Record<string, string>> = {
  Deprecation: 'The operation is deprecated since this time (RFC 9745)',
  Sunset: 'The operation stops working at this time (RFC 8594)',
  Link: 'What replaces the operation, rel="successor-version" (RFC 8288)',
};

/**
 * Every answer of a deprecated operation with the headers the server sends with it, errors
 * included (`Deprecation`, `Sunset`, `Link`), each with the value it has as its example; the
 * answers as they are when the deprecation has no days and sends none.
 */
function withDeprecationHeaders(
  responses: JsonSchema,
  headers: Readonly<Record<string, string>>,
): JsonSchema {
  const entries = Object.entries(headers);
  if (entries.length === 0) {
    return responses;
  }
  const described = Object.fromEntries(
    entries.map(([name, value]) => [
      name,
      {
        description: DEPRECATION_HEADER_TEXTS[name] ?? name,
        schema: { type: 'string' },
        example: value,
      },
    ]),
  );
  return Object.fromEntries(
    Object.entries(responses).map(([status, answer]) => {
      const part = answer as Readonly<Record<string, unknown>>;
      const own = part['headers'] as Readonly<Record<string, unknown>> | undefined;
      return [status, { ...part, headers: { ...own, ...described } }];
    }),
  );
}

/** One version of an operation. */
interface VersionedOperation {
  readonly version: number;
  readonly operation: JsonSchema;
}

/**
 * An error answer of the versions: the errors the operation gives with the status and the
 * version's error, their names in the description.
 */
function versionError(given: unknown, error: ErrorClass, errors: ErrorSchemas): JsonSchema {
  const description = (given as { readonly description?: unknown } | undefined)?.description;
  return {
    description: typeof description === 'string' ? `${description}, ${error.name}` : error.name,
    content: errors.contentOf([...errorRefsOf(given), errors.refOf(error)]),
  };
}

/**
 * Whether `@Public` (a decorator tagged `opens-security`) opens the route and no security
 * middleware is left in its chain, as the handler compiler of core drops them: on the method it
 * drops the app's and the class's, on the class the app's; what is written below it still applies.
 */
function isOpen(cls: AnyClass, member: string): boolean {
  const opens = registry.decoratorsOf(cls, { tags: ['opens-security'] });
  const isMethodOpen = opens.some((e) => e.member === member);
  if (!isMethodOpen && !opens.some((e) => e.member === undefined)) {
    return false;
  }
  return !registry
    .decoratorsOf(cls, { tags: ['security'], category: 'middleware' })
    .some(
      (e) =>
        !e.def.tags.includes('opens-security') &&
        (e.member === member || (!isMethodOpen && e.member === undefined)),
    );
}

/**
 * The deprecation headers (`DEPRECATION_HEADER_TEXTS`) of an answer the versions share, merged:
 * a header every version with this answer sends with one value stays as it is; one that only
 * some send, or with other values, says which in its description (`; sent by version 1 only`)
 * and gives each version's value in `examples` (`version-1`, ...). An OpenAPI answer has its
 * headers per status, never per media type, so this is how it tells the versions apart.
 * @param sent The value each version sends, by header name; `versions` the versions with this answer.
 */
function versionedDeprecationHeaders(
  sent: ReadonlyMap<string, ReadonlyMap<number, unknown>>,
  versions: readonly number[],
): Readonly<Record<string, unknown>> {
  const named = (list: readonly number[]): string =>
    list.length === 1
      ? `version ${String(list[0])}`
      : `versions ${list.slice(0, -1).join(', ')} and ${String(list.at(-1))}`;
  return Object.fromEntries(
    [...sent].map(([name, byVersion]): [string, unknown] => {
      const senders = versions.filter((v) => byVersion.has(v));
      const values = senders.map((v) => byVersion.get(v));
      const text = DEPRECATION_HEADER_TEXTS[name] ?? name;
      if (senders.length === versions.length && new Set(values).size === 1) {
        return [name, { description: text, schema: { type: 'string' }, example: values[0] }];
      }
      const only = senders.length === versions.length ? '' : ' only';
      return [
        name,
        {
          description: `${text}; sent by ${named(senders)}${only}`,
          schema: { type: 'string' },
          examples: Object.fromEntries(
            senders.map((v) => [
              `version-${String(v)}`,
              { summary: `Version ${String(v)}`, value: byVersion.get(v) },
            ]),
          ),
        },
      ];
    }),
  );
}

/**
 * The versions of one method and path as one operation (`@Version`): the latest version's, with
 * the media types of every version in its request body and answers (`application/json` for
 * version 1, `application/json; version=2`, ...), the parameters of every version, 406 (and 415
 * with a body) for a version the route lacks, and `x-leyyo.versions` with the operation of each.
 *
 * When only some versions are deprecated, the operation is not: it is `deprecated: true` only
 * when every version is. `x-leyyo.versions` marks the deprecated ones and the description names
 * them; the deprecation headers of an answer say which versions send them
 * (`versionedDeprecationHeaders`), so a client of a current version never expects them.
 */
function mergeVersions(
  operations: readonly VersionedOperation[],
  errors: ErrorSchemas,
): JsonSchema {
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
  // The versions with each answer, and the deprecation headers each of them sends there.
  const answering = new Map<string, number[]>();
  const sent = new Map<string, Map<string, Map<number, unknown>>>();
  for (const { version, operation } of sorted) {
    for (const [status, answer] of Object.entries(partOf(operation['responses']))) {
      const known = responses[status];
      const part = partOf(answer);
      answering.set(status, [...(answering.get(status) ?? []), version]);
      const headers: Record<string, unknown> = {
        ...partOf(known?.['headers']),
        ...partOf(part['headers']),
      };
      for (const [name, header] of Object.entries(partOf(part['headers']))) {
        if (name in DEPRECATION_HEADER_TEXTS) {
          const byName = sent.get(status) ?? new Map<string, Map<number, unknown>>();
          sent.set(status, byName);
          byName.set(
            name,
            (byName.get(name) ?? new Map<number, unknown>()).set(
              version,
              partOf(header)['example'],
            ),
          );
        }
      }
      // The errors of a status in several versions: every one of them.
      const refs = [...errorRefsOf(known), ...errorRefsOf(part)];
      responses[status] = {
        ...known,
        ...part,
        ...(Object.keys(headers).length === 0 ? {} : { headers }),
        ...(known?.['content'] === undefined && part['content'] === undefined
          ? {}
          : {
              content: {
                ...partOf(known?.['content']),
                ...partOf(part['content']),
                ...(refs.length === 0 ? {} : errors.contentOf(refs)),
              },
            }),
      };
    }
  }
  for (const [status, byName] of sent) {
    responses[status] = {
      ...responses[status],
      headers: {
        ...partOf(responses[status]?.['headers']),
        ...versionedDeprecationHeaders(byName, answering.get(status) ?? []),
      },
    };
  }
  const deprecated = sorted.filter(({ operation }) => operation['deprecated'] === true);
  const isDeprecated = deprecated.length === sorted.length;
  const note =
    deprecated.length === 0 || isDeprecated
      ? undefined
      : `Deprecated: ${deprecated.map(({ version }) => `version ${String(version)}`).join(', ')}.`;
  const given = latest['description'];
  responses['406'] = versionError(responses['406'], UnacceptableVersionError, errors);
  if (bodies.length > 0) {
    responses['415'] = versionError(responses['415'], UnsupportedVersionError, errors);
  }
  // The operation stands for every version: deprecated only when all of them are.
  const rest: Record<string, unknown> = { ...latest };
  delete rest['deprecated'];
  return {
    ...rest,
    ...(note === undefined
      ? {}
      : { description: typeof given === 'string' ? `${given}\n\n${note}` : note }),
    ...(isDeprecated ? { deprecated: true } : {}),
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
    // What the latest version writes to `x-leyyo` (a `@RouteDoc`) stays next to the versions.
    [LEYYO_KEYWORD]: {
      ...leyyoKeyword.of(latest),
      versions: sorted.map(({ version, operation }) => ({
        version,
        operationId: operation['operationId'],
        ...(operation['deprecated'] === true ? { deprecated: true } : {}),
      })),
    },
  };
}

/**
 * The description of a parameter that `@RouteDoc` of `@leyyo/common-http` gives, by the name of
 * its field (entity-815); nothing without one.
 */
function describedBy(route: HttpRoute, field: string): { readonly description?: string } {
  const text = route.doc?.params?.[field];
  return text === undefined ? {} : { description: text };
}

/** The status an error class answers with: its `$status`, 500 without one. */
function statusOf(error: ErrorClass): number {
  const status = (error as { readonly defParams?: Readonly<Record<string, unknown>> }).defParams?.[
    '$status'
  ];
  return typeof status === 'number' ? status : 500;
}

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

/** Whether a type is `HttpList<T>`, a page of records. */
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
 * context path; the document is built at the first request, after every lazy controller
 * (`@Lazy() @Controller`) is loaded (`httpServer.loadLazy`). One that fails to load is left out
 * and logged; that document is not kept, so the next request loads and builds again. Add it to
 * the container next to `HttpServerHost`.
 */
@Injectable()
export class OpenApiHost {
  /**
   * Refuses an OpenAPI document with a path attached after `serve` added the routes: it would
   * never be served (record-39). One with `path: false` is only built and is fine at any time.
   * @throws {DeveloperError} `leyyo.doc.late-document`, to the caller of that `attach()`.
   */
  private readonly _refuseLate = (doc: ApiDocProvider): void => {
    if (doc instanceof OpenApiProvider && doc.path !== undefined) {
      throw apiDocAttachWatch.late(doc, 'OpenApiHost');
    }
  };

  /**
   * Adds the routes of the documents when the application gets ready: after the bootstrap
   * hooks, which attach the server and the documents, and before `HttpServerHost` listens. Each
   * served document is linked from every answer of the controllers' routes:
   * `Link: </orders-api/infra/openapi.json>; rel="service-desc"; type="application/json"`
   * (`answerLinks` of `@leyyo/server`).
   * Nothing when `apiDocServing.isServed()` is off (`API_DOC_IS_SERVED`; outside a developer
   * machine and `development` by default). Every request runs the application's `http`
   * middleware first, as a controller's route does.
   * @throws {DeveloperError} `leyyo.doc.no-server` when a document has a path and there is no
   * HTTP server.
   * @see RFC 8631 4.1
   * @see RFC 8288 3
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
      // From here to the shutdown a document with a path cannot be served any more (record-39).
      apiDocAttachWatch.watch(this._refuseLate);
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
      const path = joinPath(server.contextPath, doc.path ?? '');
      // Every answer of the API names its description (RFC 8631), so a client finds it anywhere.
      answerLinks.add({ href: path, rel: 'service-desc', type: doc.mediaType });
      server.addRoute(
        apiDocServing.document(
          path,
          async () => {
            // A lazy controller's class exists once it is loaded; one that fails is left out
            // (logged by loadLazy) and the next request tries again.
            const { isPartial } = await doc.prepare();
            return { document: doc.document(container), isPartial };
          },
          withHttpRequest,
        ),
      );
    }
    apiDocAttachWatch.watch(this._refuseLate);
  }

  /** Ends the refusal of late documents with the application. */
  @OnShutdown()
  stop(): void {
    apiDocAttachWatch.unwatch(this._refuseLate);
  }
}

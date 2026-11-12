import {
  Injectable,
  messagingPolicyTool,
  OnBootstrap,
  provider,
  registry,
  setupError,
  systemInfo,
  type AnyClass,
  type DecoratorEntry,
  type MessagingTarget,
  type ProviderFactory,
  type TypeInput,
} from '@leyyo/core';
import {
  ApiDocProvider,
  ApiDocSetup,
  docOf,
  SchemaBuilder,
  type ApiDocSetupOptions,
  type JsonSchema,
} from '@leyyo/doc';
import { joinPath } from '@leyyo/common-http';
import { HttpServerProvider } from '@leyyo/server';

/**
 * Options of `.asyncapi(...)`: parts of the AsyncAPI document written as they are. Leyyo writes
 * `asyncapi`, `info.title`, `info.version`, `info.description`, `channels`, `operations` and
 * `components`.
 */
export interface AsyncApiOptions {
  /** More of the Info Object: `contact`, `license`, `tags`, `externalDocs`. */
  readonly info?: Readonly<Record<string, unknown>>;
  /**
   * The Server Objects by name, with the protocol of the broker:
   * `{ kafka: { host: 'kafka:9092', protocol: 'kafka' } }`.
   */
  readonly servers?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** The content type of the payloads; `application/json` by default. */
  readonly defaultContentType?: string;
}

/** Options an AsyncAPI document setup collects. */
export interface AsyncApiSetupOptions extends ApiDocSetupOptions {
  readonly asyncapi?: AsyncApiOptions;
}

/** The setup of `AsyncApiProvider`. */
export class AsyncApiSetup extends ApiDocSetup<AsyncApiProvider, AsyncApiSetupOptions> {
  /** The parts of the AsyncAPI document Leyyo does not write itself. */
  asyncapi(options: AsyncApiOptions): this {
    return this.set('asyncapi', options);
  }
}

/** The AsyncAPI version the document follows. */
export const ASYNCAPI_VERSION = '3.0.0';

/** Where the document is served by default, below the context path (`.doc({ path })`). */
export const ASYNCAPI_DEFAULT_PATH = '/infra/asyncapi.json';

const SCHEMAS = '#/components/schemas/';

/** The decorators of leyyo/broker-mono, read by their FQNs: the package is not a dependency. */
const BROKER = {
  listener: 'leyyo.broker.Listener',
  onEvent: 'leyyo.broker.OnEvent',
  producer: 'leyyo.broker.Producer',
  publish: 'leyyo.broker.Publish',
};

/** The headers the broker writes on every message (`RESERVED_HEADERS` of `@leyyo/broker`). */
const HEADERS: JsonSchema = {
  type: 'object',
  properties: {
    'correlation-id': { type: 'string', description: 'The correlation id of the call.' },
    'data-version': { type: 'string', description: "The version of the payload's shape." },
    'content-type': { type: 'string' },
  },
};

/** One message a topic carries: its payload type and the version of its shape. */
interface MessageSpec {
  readonly topic: string;
  readonly dataVersion: number;
  readonly type: TypeInput | undefined;
}

/** What `@Listener` takes, as far as the document needs it. */
interface ListenerOptions {
  readonly purpose?: string;
  readonly isBroadcast?: boolean;
}

/** Whether a topic belongs in the document: not a dead letter topic, not one of Leyyo's own. */
function isShown(topic: string): boolean {
  return !topic.endsWith('.dlq') && !topic.startsWith('leyyo.');
}

/** The name of a message: the topic, with its version past the first (`orders.order-created.v2`). */
function messageName(topic: string, dataVersion: number): string {
  return dataVersion === 1 ? topic : `${topic}.v${String(dataVersion)}`;
}

/**
 * The AsyncAPI 3.0 document of the event contracts: a channel per topic, a `send` operation for
 * every `@Publish` method of a `@Producer`, a `receive` operation for every topic an `@OnEvent`
 * method of a `@Listener` handles (its consumer group `<service>.<purpose>` in `x-leyyo-group`),
 * and a message per topic and `dataVersion`, the `@Input` DTO as its payload. Dead letter topics
 * (`<topic>.dlq`) and Leyyo's own (`leyyo.*`) are left out. The decorators are read by their
 * FQNs, so leyyo/broker-mono is not a dependency. `AsyncApiProvider.create().attach()` is served
 * by `AsyncApiHost` at `/infra/asyncapi.json` (`ASYNCAPI_DEFAULT_PATH`); `native` is `undefined`.
 */
export class AsyncApiProvider extends ApiDocProvider<undefined> {
  readonly native = undefined;
  readonly mediaType = 'application/json';
  private readonly _options: AsyncApiOptions;

  /** The setup of an AsyncAPI document: `.asyncapi(...)`, `.doc(...)`, `.attach()`. */
  static create(name?: string): AsyncApiSetup {
    const factory: ProviderFactory<AsyncApiProvider, AsyncApiSetupOptions> = (o, n) =>
      new AsyncApiProvider(n, o);
    return new AsyncApiSetup(name, factory);
  }

  protected constructor(name: string | undefined, options: Readonly<AsyncApiSetupOptions>) {
    super('asyncapi', name, options.doc, ASYNCAPI_DEFAULT_PATH);
    this._options = options.asyncapi ?? {};
  }

  /**
   * Builds the document of the producers and listeners (every class with `@Producer` or
   * `@Listener`, or `classes`).
   */
  document(classes?: readonly AnyClass[]): Readonly<Record<string, unknown>> {
    const builder = new SchemaBuilder({ refPrefix: SCHEMAS });
    const messages = new Map<string, MessageSpec>();
    const operations: Record<string, JsonSchema> = {};
    const message = (topic: string, dataVersion: number, type: TypeInput | undefined): string => {
      const name = messageName(topic, dataVersion);
      if (!messages.has(name) || messages.get(name)?.type === undefined) {
        messages.set(name, { topic, dataVersion, type });
      }
      return name;
    };
    const service = systemInfo.serviceName ?? 'service';
    for (const cls of classes ?? this._classes()) {
      const entries = registry.decoratorsOf(cls);
      const listener = entries.find((e) => e.def.fqn === BROKER.listener);
      for (const entry of entries) {
        if (entry.member === undefined) {
          continue;
        }
        const type = this._inputOf(cls, entry.member);
        const doc = docOf(cls, entry.member);
        const about = {
          ...(doc.summary === undefined ? {} : { summary: doc.summary }),
          ...(doc.description === undefined ? {} : { description: doc.description }),
          ...(doc.deprecated === undefined ? {} : { deprecated: true }),
        };
        if (entry.def.fqn === BROKER.publish) {
          const spec = entry.options as { topic: MessagingTarget; dataVersion?: number };
          const topic = messagingPolicyTool.nameOf(spec.topic);
          if (!isShown(topic)) {
            continue;
          }
          const name = message(topic, spec.dataVersion ?? 1, type);
          operations[`${cls.name}.${entry.member}`] = {
            action: 'send',
            channel: { $ref: `#/channels/${topic}` },
            messages: [{ $ref: `#/channels/${topic}/messages/${name}` }],
            ...about,
          };
        } else if (entry.def.fqn === BROKER.onEvent && listener !== undefined) {
          const topics = (entry.options as readonly MessagingTarget[])
            .map((t) => messagingPolicyTool.nameOf(t))
            .filter(isShown);
          const group = this._groupOf(cls, listener, service);
          for (const topic of topics) {
            // A listener reads every version of its topic; it is described by the first.
            const name = message(topic, 1, type);
            const id =
              topics.length === 1
                ? `${cls.name}.${entry.member}`
                : `${cls.name}.${entry.member}.${topic}`;
            operations[id] = {
              action: 'receive',
              channel: { $ref: `#/channels/${topic}` },
              messages: [{ $ref: `#/channels/${topic}/messages/${name}` }],
              'x-leyyo-group': group,
              ...about,
            };
          }
        }
      }
    }
    const channels: Record<string, { address: string; messages: Record<string, unknown> }> = {};
    const componentMessages: Record<string, JsonSchema> = {};
    for (const [name, spec] of [...messages.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const channel = (channels[spec.topic] ??= { address: spec.topic, messages: {} });
      channel.messages[name] = { $ref: `#/components/messages/${name}` };
      componentMessages[name] = {
        name,
        headers: HEADERS,
        payload: spec.type === undefined ? {} : builder.of(spec.type),
        'x-leyyo-data-version': spec.dataVersion,
      };
    }
    const o = this._options;
    return {
      asyncapi: ASYNCAPI_VERSION,
      info: {
        ...o.info,
        title: this.title,
        version: this.version,
        ...(this.description === undefined ? {} : { description: this.description }),
      },
      defaultContentType: o.defaultContentType ?? 'application/json',
      ...(o.servers === undefined ? {} : { servers: o.servers }),
      channels: Object.fromEntries(Object.entries(channels).sort(([a], [b]) => a.localeCompare(b))),
      operations,
      components: {
        messages: componentMessages,
        schemas: builder.defs,
      },
    };
  }

  /** Every class with `@Producer` or `@Listener`, in the order they were defined. */
  private _classes(): AnyClass[] {
    const out: AnyClass[] = [];
    for (const fqn of [BROKER.producer, BROKER.listener]) {
      const def = registry.find(fqn);
      if (def !== undefined) {
        out.push(...registry.classesBy(def).filter((c) => !out.includes(c)));
      }
    }
    return out;
  }

  /** The type of `@Input` of a member, `undefined` without one. */
  private _inputOf(cls: AnyClass, member: string): TypeInput | undefined {
    const input = registry.find('leyyo.core.Input');
    if (input === undefined) {
      return undefined;
    }
    const [entry] = registry.decoratorsOf(cls, { def: input, member });
    return (entry?.options as { readonly type?: TypeInput } | undefined)?.type;
  }

  /**
   * The consumer group of a listener, as the broker names it: `<service>.<purpose>`, the purpose
   * the class name in kebab-case without `Listener`; a broadcast group adds the instance.
   */
  private _groupOf(cls: AnyClass, listener: DecoratorEntry, service: string): string {
    const options = (listener.options ?? {}) as ListenerOptions;
    // As the broker derives it (`_purposeOf` of its listeners).
    const purpose =
      options.purpose ??
      cls.name
        .replace(/Listener$/, '')
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .toLowerCase();
    return `${service}.${purpose}${options.isBroadcast === true ? '.<instance>' : ''}`;
  }
}

/**
 * Serves every AsyncAPI document that has a path through the attached HTTP server, below its
 * context path; the document is built at the first request. Add it to the container next to
 * `HttpServerHost`.
 */
@Injectable()
export class AsyncApiHost {
  /**
   * Adds the routes of the documents before the server starts.
   * @throws {DeveloperError} `leyyo.doc.no-server` when a document has a path and there is no
   * HTTP server.
   */
  @OnBootstrap()
  serve(): void {
    const docs = provider
      .list()
      .filter((p): p is AsyncApiProvider => p instanceof AsyncApiProvider && p.path !== undefined);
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
          fix: 'Attach an HTTP server at startup (e.g. NodeHttpProvider.create().http({ port: 8040 }).attach() of @leyyo/server-node), or give path: false to only build it.',
        },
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

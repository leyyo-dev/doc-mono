import {
  Container,
  container as globalContainer,
  containerOf,
  contractNames,
  Injectable,
  messagingPolicyTool,
  OnReady,
  OnShutdown,
  provider,
  lazyRecords,
  registry,
  setupError,
  systemInfo,
  type AnyClass,
  type DecoratorEntry,
  type MessagingTarget,
  type ProviderFactory,
  type TypeInput,
  type HandlerContext,
} from '@leyyo/core';
import {
  apiDocAttachWatch,
  ApiDocProvider,
  apiDocServing,
  ApiDocSetup,
  docOf,
  SampleBuilder,
  SchemaBuilder,
  LEYYO_KEYWORD,
  type ApiDocPreparation,
  type ApiDocSetupOptions,
  type SampleBuilderOptions,
  type JsonSchema,
} from '@leyyo/doc';
import { joinPath } from '@leyyo/common-http';
import { HttpServerHost, HttpServerProvider, HTTP_REQUEST, type HttpRequest } from '@leyyo/server';
import type { AsyncApiArea } from './asyncapi-area.ts';

/** Puts the HTTP request into the context of a call, as for a controller's route. */
const withHttpRequest = (ctx: HandlerContext, request: HttpRequest): void => {
  ctx.setLocal(HTTP_REQUEST, request);
};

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
  /**
   * The protocol of each area, for the bindings of its operations: `{ broker: 'kafka', mqtt:
   * 'mqtt' }`. The document cannot tell the driver of a connection; without a protocol an area is
   * written without bindings (its group stays in `x-leyyo.group`). Kafka gets the `groupId` of a
   * reader, MQTT the `qos` and `retain` of a topic; the WebSocket channel gets the `ws` binding
   * when its provider is `ws`.
   */
  readonly protocols?: Readonly<Partial<Record<Exclude<AsyncApiArea, 'ws'>, string>>>;
  /**
   * How the broker and the MQTT connections write their messages as CloudEvents 1.0, as their
   * `cloudEvents` option (`@leyyo/broker`, `@leyyo/mqtt`): `binary` adds the attributes to the
   * headers, with the prefix of the binding of `protocols.broker` on the broker (`ce_` on Kafka,
   * `cloudEvents:` on AMQP, `ce-` elsewhere) and none on MQTT (user properties); `structured`
   * writes the payload as the event (`application/cloudevents+json`, the data in `data`). Without
   * it the messages are Leyyo's own.
   */
  readonly cloudEvents?: 'binary' | 'structured';
  /**
   * The service the consumer groups start with (`<service>.<purpose>`); `systemInfo.serviceName`
   * by default. The CLI entry gives the project's, since it runs as a process of its own.
   */
  readonly service?: string;
  /**
   * An example of every message, its headers and payload (`SampleBuilder`): on by default;
   * `false` leaves them out, `{ seed }` gives other values.
   */
  readonly samples?: boolean | SampleBuilderOptions;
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

/**
 * The AsyncAPI version the document follows.
 * @see AsyncAPI 3.0
 */
export const ASYNCAPI_VERSION = '3.0.0';

/** Where the document is served by default, below the context path (`.doc({ path })`). */
export const ASYNCAPI_DEFAULT_PATH = '/infra/asyncapi.json';

const SCHEMAS = '#/components/schemas/';

/** The versions of the bindings the document writes. */
const BINDING_VERSIONS = { kafka: '0.5.0', mqtt: '0.2.0', ws: '0.1.0' } as const;

/** The headers the messaging areas write on every message. */
const HEADERS: JsonSchema = {
  type: 'object',
  properties: {
    'correlation-id': { type: 'string', description: 'The correlation id of the call.' },
    'data-version': { type: 'string', description: "The version of the payload's shape." },
    'content-type': { type: 'string' },
  },
};

/** The content type of a CloudEvent in structured mode. */
const STRUCTURED_TYPE = 'application/cloudevents+json';

/**
 * The attributes of a CloudEvent as `@leyyo/broker` writes them; `dataversion` is an extension
 * attribute with the version of the data's shape.
 * @see CloudEvents 1.0
 */
const CE_ATTRIBUTES: Readonly<Record<string, JsonSchema>> = {
  specversion: { type: 'string', const: '1.0' },
  id: { type: 'string', description: 'The event id of the outbox, else a UUID.' },
  source: { type: 'string', description: 'The service, `/{service}`.' },
  type: { type: 'string', description: 'The FQN of the event, else the topic.' },
  time: { type: 'string', format: 'date-time' },
  datacontenttype: { type: 'string', const: 'application/json' },
  dataversion: { type: 'string', description: "The version of the data's shape." },
};

/** What a sending endpoint names: its target and the version of its payload. */
interface SendSpec {
  readonly target: MessagingTarget;
  readonly dataVersion: number | undefined;
  readonly qos?: number | undefined;
  readonly retain?: boolean;
}

/** What a reading endpoint names: its targets, and the group of its consumer when it has one. */
interface ReceiveSpec {
  readonly targets: readonly MessagingTarget[];
  readonly qos?: number | undefined;
  readonly group?: string;
}

/**
 * A messaging area as the document reads it: the FQNs of its decorators (read from the registry,
 * so the packages are no dependencies) and how their options name the targets.
 */
interface AreaSpec {
  readonly area: Exclude<AsyncApiArea, 'ws'>;
  readonly sender: string;
  readonly send: string;
  readonly sendOf: (options: unknown) => SendSpec;
  readonly receiver: string;
  readonly receive: string;
  /** The kind of the records of the area's lazy readers (`lazyRecords.of(kind)`). */
  readonly lazyKind: string;
  /** The targets of a reading endpoint, with the group of its class (`host`) in the service. */
  readonly receiveOf: (
    options: unknown,
    host: AnyClass,
    hostOptions: unknown,
    service: string,
  ) => ReceiveSpec;
}

type Options = Readonly<Record<string, unknown>>;
const optionsOf = (value: unknown): Options => (value ?? {}) as Options;
const numberOf = (value: unknown): number | undefined =>
  typeof value === 'number' ? value : undefined;

/** The purpose of a listener as the broker derives it (`_purposeOf` of its listeners). */
const purposeOf = (cls: AnyClass): string =>
  cls.name
    .replace(/Listener$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();

/** The areas of leyyo/broker-mono, queue-mono, pubsub-mono and mqtt-mono. */
const AREAS: readonly AreaSpec[] = [
  {
    area: 'broker',
    sender: 'leyyo.broker.Producer',
    send: 'leyyo.broker.Publish',
    sendOf: (o) => {
      const v = optionsOf(o);
      return { target: v['topic'] as MessagingTarget, dataVersion: numberOf(v['dataVersion']) };
    },
    receiver: 'leyyo.broker.Listener',
    lazyKind: 'listener',
    receive: 'leyyo.broker.OnEvent',
    receiveOf: (o, host, hostOptions, service) => {
      const h = optionsOf(hostOptions);
      const purpose = typeof h['purpose'] === 'string' ? h['purpose'] : purposeOf(host);
      const instance = h['isBroadcast'] === true ? '.<instance>' : '';
      return {
        targets: o as readonly MessagingTarget[],
        group: `${service}.${purpose}${instance}`,
      };
    },
  },
  {
    area: 'queue',
    sender: 'leyyo.queue.Dispatcher',
    send: 'leyyo.queue.Enqueue',
    sendOf: (o) => {
      const v = optionsOf(o);
      return { target: v['queue'] as MessagingTarget, dataVersion: numberOf(v['dataVersion']) };
    },
    receiver: 'leyyo.queue.Worker',
    lazyKind: 'worker',
    receive: 'leyyo.queue.OnJob',
    // The workers of a queue share its jobs: no group of their own.
    receiveOf: (o) => ({ targets: [optionsOf(o)['queue'] as MessagingTarget] }),
  },
  {
    area: 'pubsub',
    sender: 'leyyo.pubsub.Publisher',
    send: 'leyyo.pubsub.Emit',
    sendOf: (o) => {
      const v = optionsOf(o);
      return { target: v['channel'] as MessagingTarget, dataVersion: numberOf(v['dataVersion']) };
    },
    receiver: 'leyyo.pubsub.Subscriber',
    lazyKind: 'subscriber',
    receive: 'leyyo.pubsub.OnChannel',
    // Every subscriber hears every message of a channel: no group.
    receiveOf: (o) => ({ targets: o as readonly MessagingTarget[] }),
  },
  {
    area: 'mqtt',
    sender: 'leyyo.mqtt.MqttPublisher',
    send: 'leyyo.mqtt.PublishTopic',
    sendOf: (o) => {
      const v = optionsOf(o);
      return {
        target: v['topic'] as MessagingTarget,
        dataVersion: numberOf(v['dataVersion']),
        qos: numberOf(v['qos']),
        ...(typeof v['retain'] === 'boolean' ? { retain: v['retain'] } : {}),
      };
    },
    receiver: 'leyyo.mqtt.MqttSubscriber',
    lazyKind: 'mqtt-subscriber',
    receive: 'leyyo.mqtt.OnTopic',
    // A shared subscription (`group`) splits the messages among its members.
    receiveOf: (o) => {
      const v = optionsOf(o);
      return {
        targets: v['filters'] as readonly MessagingTarget[],
        qos: numberOf(v['qos']),
        ...(typeof v['group'] === 'string' ? { group: v['group'] } : {}),
      };
    },
  },
];

/** The decorators of leyyo/websocket-mono. */
const WS = {
  controller: 'leyyo.websocket.WsController',
  message: 'leyyo.websocket.OnMessage',
  authenticate: 'leyyo.websocket.OnAuthenticate',
  api: 'leyyo.websocket.WsApi',
};

/**
 * The `auth` message of the WebSocket server: the credential headers as texts, answered `true`
 * when every `@OnAuthenticate` handler passed.
 */
const AUTH: { readonly payload: JsonSchema; readonly reply: JsonSchema } = {
  payload: {
    type: 'object',
    required: ['authorization'],
    properties: { authorization: { type: 'string', description: 'Bearer <token>' } },
    additionalProperties: { type: 'string' },
  },
  reply: { type: 'boolean', const: true },
};

/**
 * A message of a plug's catalog (`WsPlugMessageSpec` of `@leyyo/websocket`), read by its shape so
 * the package is no dependency.
 */
interface PlugMessage {
  readonly type: string;
  readonly summary?: string;
  readonly payload: JsonSchema;
  readonly reply?: JsonSchema;
  readonly isTopic?: boolean;
  readonly details?: Readonly<Record<string, unknown>>;
}

/** A plug of the `ws` provider with its catalog (`WsPlug`, `WsPlugCatalog`), read by its shape. */
interface PlugView {
  readonly name: string;
  readonly catalog: {
    readonly takes: readonly PlugMessage[];
    readonly sends: readonly PlugMessage[];
  };
}

/** The plugs of the `ws` provider that describe their messages (`catalog`). */
function plugsOf(ws: { readonly plugs?: unknown } | undefined): PlugView[] {
  const plugs = Array.isArray(ws?.plugs) ? (ws.plugs as unknown[]) : [];
  return plugs.filter((p): p is PlugView => {
    const catalog = (p as { readonly catalog?: unknown } | null)?.catalog as
      { readonly takes?: unknown; readonly sends?: unknown } | undefined;
    return (
      typeof (p as { readonly name?: unknown }).name === 'string' &&
      Array.isArray(catalog?.takes) &&
      Array.isArray(catalog.sends)
    );
  });
}

/** Whether a target belongs in the document: not a dead letter target, not one of Leyyo's own. */
function isShown(target: string): boolean {
  return !target.endsWith('.dlq') && !target.startsWith('leyyo.');
}

/**
 * A key of the document from a target: letters, digits, `.`, `-` and `_` only (MQTT's `/`, `+`,
 * `#` and `{x}` become `_`).
 */
function keyOf(target: string): string {
  return target.replaceAll(/[^A-Za-z0-9._-]/g, '_');
}

/** The `{name}` parameters of an address: `devices/{deviceId}/telemetry` → `deviceId`. */
function parametersOf(address: string): string[] {
  return [...address.matchAll(/\{([A-Za-z0-9_.-]+)\}/g)].map((m) => m[1] ?? '');
}

/** A channel of the document, collected while the endpoints are read. */
interface ChannelDraft {
  readonly address: string;
  readonly messages: Record<string, unknown>;
  readonly bindings?: JsonSchema;
  readonly extra?: JsonSchema;
}

/**
 * A message of the document: its payload type (or the JSON Schema a plug gives) and the version of
 * its shape.
 */
interface MessageDraft {
  readonly dataVersion: number;
  readonly type: TypeInput | undefined;
  readonly schema?: JsonSchema;
  readonly hasHeaders: boolean;
  /** How the message is written as a CloudEvent, for the messages of the broker. */
  readonly cloudEvents?: { readonly mode: 'binary' | 'structured'; readonly prefix: string };
}

/**
 * The AsyncAPI 3.0 document of the event contracts of the messaging areas and the WebSocket
 * server:
 * - leyyo/broker-mono (`@Producer` / `@Publish`, `@Listener` / `@OnEvent`), queue-mono
 *   (`@Dispatcher` / `@Enqueue`, `@Worker` / `@OnJob`), pubsub-mono (`@Publisher` / `@Emit`,
 *   `@Subscriber` / `@OnChannel`) and mqtt-mono (`@MqttPublisher` / `@PublishTopic`,
 *   `@MqttSubscriber` / `@OnTopic`): a channel per target, a `send` operation per sending method,
 *   a `receive` operation per target a reading method handles (its group in `x-leyyo.group` when
 *   it has one), a message per target and `dataVersion` with the `@Input` DTO as its payload.
 *   Broker channels are named by their topic, the others by area and target
 *   (`queue.emails.send-welcome`, `mqtt.devices__deviceId__telemetry`); dead letter targets and
 *   Leyyo's own (`leyyo.*`) are left out.
 * - leyyo/websocket-mono: the path of the `ws` provider is a channel (`ws`), every `@OnMessage`
 *   type a `receive` operation with its `@Input` DTO, and a `reply` with its `@Output` DTO; the
 *   messages a controller's contract (`@WsApi`) sends unasked (`sends`) a `send` operation each,
 *   with the type of its data.
 *   Socket.IO is written the same way: its events are the message types. Rooms are joined in code
 *   (`ctx.get(WS_CONNECTION).join(...)`) and messages sent out (`toRoom`) are not declared, so
 *   neither is in the document.
 *
 * The decorators are read from the registry by their FQNs, so none of those packages is a
 * dependency. `AsyncApiProvider.create().attach()` is served by `AsyncApiHost` at
 * `/infra/asyncapi.json` (`ASYNCAPI_DEFAULT_PATH`); `native` is `undefined`.
 */
export class AsyncApiProvider extends ApiDocProvider<undefined> {
  readonly native = undefined;
  readonly mediaType = 'application/json';
  private readonly _options: AsyncApiOptions;
  /** The lazy readers loaded by the last `prepare`, documented next to those of the container. */
  private _lazy: readonly AnyClass[] = [];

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
   * Loads the lazy readers of the areas (`@Lazy()` listeners, workers, subscribers;
   * `lazyRecords.load`), so `document()` of a container describes them too (doc-146). One that
   * fails to load is left out (logged) and the document is partial.
   */
  override async prepare(): Promise<ApiDocPreparation> {
    const { classes, failed } = await lazyRecords.load(AREAS.map((a) => a.lazyKind));
    this._lazy = classes;
    return { isPartial: failed.length > 0 };
  }

  /**
   * Builds the document of the classes of every area. `classes` is a list of classes, or a
   * container whose classes with one of the areas' host decorators are taken; the global container
   * by default. `AsyncApiHost` gives the container of the application it runs in, so an
   * application with its own `classes` documents only its own.
   */
  document(
    classes: readonly AnyClass[] | Container = globalContainer,
  ): Readonly<Record<string, unknown>> {
    // A message goes both ways (sent by one side, read by the other): every field stays.
    const builder = new SchemaBuilder({
      refPrefix: SCHEMAS,
      keepOtherSide: true,
      // The AsyncAPI Schema Object's `discriminator` is not OpenAPI's; `oneOf` and `const` say it.
      hasDiscriminator: false,
      names: contractNames.scope('AsyncAPI'),
    });
    const channels = new Map<string, ChannelDraft>();
    const messages = new Map<string, MessageDraft>();
    const operations: Record<string, JsonSchema> = {};
    const all = classes instanceof Container ? this._classes(classes) : classes;
    const message = (
      channelId: string,
      name: string,
      draft: MessageDraft,
    ): { readonly $ref: string } => {
      const known = messages.get(name);
      if (known?.type === undefined && known?.schema === undefined) {
        messages.set(name, draft);
      }
      const channel = channels.get(channelId);
      if (channel !== undefined) {
        channel.messages[name] = { $ref: `#/components/messages/${name}` };
      }
      return { $ref: `#/channels/${channelId}/messages/${name}` };
    };
    for (const spec of AREAS) {
      this._area(spec, all, channels, operations, message);
    }
    this._ws(all, channels, operations, message);
    const o = this._options;
    const contentType = o.defaultContentType ?? 'application/json';
    const given = o.samples ?? true;
    const sampler =
      given === false ? undefined : new SampleBuilder(builder, given === true ? {} : given);
    const componentMessages: Record<string, JsonSchema> = {};
    for (const [name, draft] of [...messages.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const payload = draft.schema ?? (draft.type === undefined ? {} : builder.of(draft.type));
      const example =
        sampler === undefined
          ? undefined
          : this._example(sampler, name, draft, payload, contentType);
      const ce = draft.cloudEvents;
      componentMessages[name] = {
        name,
        ...(draft.hasHeaders ? { headers: this._headersOf(ce) } : {}),
        ...(ce?.mode === 'structured' ? { contentType: STRUCTURED_TYPE } : {}),
        payload: ce?.mode === 'structured' ? this._eventOf(payload) : payload,
        ...(example === undefined ? {} : { examples: [example] }),
        [LEYYO_KEYWORD]: {
          dataVersion: draft.dataVersion,
          ...(ce === undefined ? {} : { cloudEvents: ce.mode }),
        },
      };
    }
    return {
      asyncapi: ASYNCAPI_VERSION,
      info: {
        ...o.info,
        title: this.title,
        version: this.version,
        ...(this.description === undefined ? {} : { description: this.description }),
      },
      defaultContentType: contentType,
      ...(o.servers === undefined ? {} : { servers: o.servers }),
      channels: Object.fromEntries(
        [...channels.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([id, c]) => [id, this._channel(c)]),
      ),
      operations,
      components: {
        messages: componentMessages,
        schemas: builder.defs,
        ...(Object.keys(builder.machines).length === 0
          ? {}
          : { [LEYYO_KEYWORD]: { stateMachines: builder.machines } }),
      },
    };
  }

  /** The prefix of the CloudEvents attributes as headers, by the binding of the protocol. */
  private _cloudEventsPrefix(protocol: string | undefined): string {
    if (protocol === 'kafka') {
      return 'ce_';
    }
    return protocol === 'amqp' || protocol === 'amqp1' ? 'cloudEvents:' : 'ce-';
  }

  /** The headers of a message: Leyyo's, and the attributes of a binary CloudEvent. */
  private _headersOf(ce: MessageDraft['cloudEvents']): JsonSchema {
    if (ce?.mode !== 'binary') {
      return HEADERS;
    }
    const properties = { ...(HEADERS['properties'] as Record<string, JsonSchema>) };
    for (const [name, schema] of Object.entries(CE_ATTRIBUTES)) {
      if (name !== 'datacontenttype') {
        properties[`${ce.prefix}${name}`] = schema;
      }
    }
    return { ...HEADERS, properties };
  }

  /** The payload of a structured CloudEvent: its attributes, and the data in `data`. */
  private _eventOf(payload: JsonSchema): JsonSchema {
    return {
      type: 'object',
      required: ['specversion', 'id', 'source', 'type'],
      properties: { ...CE_ATTRIBUTES, data: payload },
    };
  }

  /**
   * The Message Example Object of a message: the headers the areas write and a sample of the
   * payload, seeded with the message name, so the same in every build; none when it has neither
   * (AsyncAPI needs one of them).
   */
  private _example(
    sampler: SampleBuilder,
    name: string,
    draft: MessageDraft,
    payload: JsonSchema,
    contentType: string,
  ): JsonSchema | undefined {
    const value =
      draft.type === undefined && draft.schema === undefined
        ? undefined
        : sampler.of(payload, name);
    if (value === undefined && !draft.hasHeaders) {
      return undefined;
    }
    return {
      name: 'sample',
      ...(draft.hasHeaders
        ? {
            headers: {
              'correlation-id': sampler.of(
                { type: 'string', format: 'uuid' },
                `${name}.correlation-id`,
              ),
              'data-version': String(draft.dataVersion),
              'content-type': contentType,
            },
          }
        : {}),
      ...(value === undefined ? {} : { payload: value }),
    };
  }

  /** The operations, channels and messages of one messaging area. */
  private _area(
    spec: AreaSpec,
    classes: readonly AnyClass[],
    channels: Map<string, ChannelDraft>,
    operations: Record<string, JsonSchema>,
    message: (channelId: string, name: string, draft: MessageDraft) => { readonly $ref: string },
  ): void {
    const protocol = this._options.protocols?.[spec.area];
    const mode =
      spec.area === 'broker' || spec.area === 'mqtt' ? this._options.cloudEvents : undefined;
    // The MQTT binding names the user properties without a prefix.
    const prefix = spec.area === 'mqtt' ? '' : this._cloudEventsPrefix(protocol);
    const ce = mode === undefined ? {} : { cloudEvents: { mode, prefix } };
    const channelOf = (target: string): string => {
      const id = spec.area === 'broker' ? keyOf(target) : `${spec.area}.${keyOf(target)}`;
      if (!channels.has(id)) {
        channels.set(id, { address: target, messages: {} });
      }
      return id;
    };
    for (const cls of classes) {
      const entries = registry.decoratorsOf(cls);
      const host = (fqn: string): DecoratorEntry | undefined =>
        entries.find((e) => e.member === undefined && e.def.fqn === fqn);
      const sender = host(spec.sender);
      const receiver = host(spec.receiver);
      for (const entry of entries) {
        if (entry.member === undefined) {
          continue;
        }
        const type = this._ioOf(cls, entry.member, 'leyyo.core.Input');
        const about = this._about(cls, entry.member);
        if (entry.def.fqn === spec.send && sender !== undefined) {
          const send = spec.sendOf(entry.options);
          const target = messagingPolicyTool.nameOf(send.target);
          if (!isShown(target)) {
            continue;
          }
          const id = channelOf(target);
          const version = send.dataVersion ?? 1;
          const name = version === 1 ? id : `${id}.v${String(version)}`;
          const bindings =
            protocol === 'mqtt' && (send.qos !== undefined || send.retain !== undefined)
              ? {
                  mqtt: {
                    ...(send.qos === undefined ? {} : { qos: send.qos }),
                    ...(send.retain === undefined ? {} : { retain: send.retain }),
                    bindingVersion: BINDING_VERSIONS.mqtt,
                  },
                }
              : undefined;
          operations[`${cls.name}.${entry.member}`] = {
            action: 'send',
            channel: { $ref: `#/channels/${id}` },
            messages: [message(id, name, { dataVersion: version, type, hasHeaders: true, ...ce })],
            ...(bindings === undefined ? {} : { bindings }),
            ...about,
          };
        } else if (entry.def.fqn === spec.receive && receiver !== undefined) {
          const receive = spec.receiveOf(
            entry.options,
            cls,
            receiver.options,
            this._options.service ?? systemInfo.serviceName ?? 'service',
          );
          const targets = receive.targets.map((t) => messagingPolicyTool.nameOf(t)).filter(isShown);
          for (const target of targets) {
            const id = channelOf(target);
            const bindings = this._receiveBindings(protocol, receive);
            const opId =
              targets.length === 1
                ? `${cls.name}.${entry.member}`
                : `${cls.name}.${entry.member}.${id}`;
            operations[opId] = {
              action: 'receive',
              channel: { $ref: `#/channels/${id}` },
              // A reader takes every version of its target; it is described by the first.
              messages: [message(id, id, { dataVersion: 1, type, hasHeaders: true, ...ce })],
              ...(receive.group === undefined ? {} : { [LEYYO_KEYWORD]: { group: receive.group } }),
              ...(bindings === undefined ? {} : { bindings }),
              ...about,
            };
          }
        }
      }
    }
  }

  /** The bindings of a reading operation: Kafka's `groupId`, MQTT's `qos`. */
  private _receiveBindings(
    protocol: string | undefined,
    receive: ReceiveSpec,
  ): JsonSchema | undefined {
    if (protocol === 'kafka' && receive.group !== undefined) {
      return {
        kafka: {
          groupId: { type: 'string', enum: [receive.group] },
          bindingVersion: BINDING_VERSIONS.kafka,
        },
      };
    }
    if (protocol === 'mqtt' && receive.qos !== undefined) {
      return { mqtt: { qos: receive.qos, bindingVersion: BINDING_VERSIONS.mqtt } };
    }
    return undefined;
  }

  /** The channel, the operations and the messages of the WebSocket server. */
  private _ws(
    classes: readonly AnyClass[],
    channels: Map<string, ChannelDraft>,
    operations: Record<string, JsonSchema>,
    message: (channelId: string, name: string, draft: MessageDraft) => { readonly $ref: string },
  ): void {
    const controllers = classes.filter((cls) =>
      registry.decoratorsOf(cls).some((e) => e.member === undefined && e.def.fqn === WS.controller),
    );
    const ws = provider.list().find((p) => p.area === 'ws') as
      { readonly path?: unknown; readonly library?: unknown; readonly plugs?: unknown } | undefined;
    const plugs = plugsOf(ws);
    if (controllers.length === 0 && plugs.length === 0) {
      return;
    }
    const contextPath = provider.find(HttpServerProvider)?.contextPath ?? '';
    const address = joinPath(contextPath, typeof ws?.path === 'string' ? ws.path : '/ws');
    const library = typeof ws?.library === 'string' ? ws.library : undefined;
    channels.set('ws', {
      address,
      messages: {},
      ...(library === 'ws' ? { bindings: { ws: { bindingVersion: BINDING_VERSIONS.ws } } } : {}),
      ...(library === undefined ? {} : { extra: { [LEYYO_KEYWORD]: { library } } }),
    });
    for (const cls of controllers) {
      for (const entry of registry.decoratorsOf(cls)) {
        if (entry.member === undefined || entry.def.fqn !== WS.message) {
          continue;
        }
        const messageType = String(entry.options);
        const input = this._ioOf(cls, entry.member, 'leyyo.core.Input');
        const output = this._ioOf(cls, entry.member, 'leyyo.core.Output');
        const name = `ws.${keyOf(messageType)}`;
        operations[`${cls.name}.${entry.member}`] = {
          action: 'receive',
          channel: { $ref: '#/channels/ws' },
          messages: [message('ws', name, { dataVersion: 1, type: input, hasHeaders: false })],
          ...(output === undefined
            ? {}
            : {
                reply: {
                  channel: { $ref: '#/channels/ws' },
                  messages: [
                    message('ws', `${name}.reply`, {
                      dataVersion: 1,
                      type: output,
                      hasHeaders: false,
                    }),
                  ],
                },
              }),
          [LEYYO_KEYWORD]: { messageType },
          ...this._about(cls, entry.member),
        };
      }
    }
    this._sends(controllers, operations, message);
    this._auth(controllers, operations, message);
    for (const plug of plugs) {
      this._plug(plug, operations, message);
    }
  }

  /**
   * The messages the WebSocket server sends unasked, as the contracts (`@WsApi`) of its
   * controllers declare them (`sends`: type to the type of its data): a `send` operation each,
   * named `<controller>.<type>`, every type once.
   */
  private _sends(
    controllers: readonly AnyClass[],
    operations: Record<string, JsonSchema>,
    message: (channelId: string, name: string, draft: MessageDraft) => { readonly $ref: string },
  ): void {
    const seen = new Set<string>();
    for (const cls of controllers) {
      const api = registry
        .decoratorsOf(cls)
        .find((e) => e.member === undefined && e.def.fqn === WS.api);
      const sends = optionsOf(optionsOf(api?.options)['sends']);
      for (const [type, data] of Object.entries(sends)) {
        if (seen.has(type) || !isShown(type)) {
          continue;
        }
        seen.add(type);
        operations[`${cls.name}.${type}`] = {
          action: 'send',
          channel: { $ref: '#/channels/ws' },
          messages: [
            message('ws', `ws.${keyOf(type)}`, {
              dataVersion: 1,
              type: data as TypeInput,
              hasHeaders: false,
            }),
          ],
          [LEYYO_KEYWORD]: { messageType: type },
        };
      }
    }
  }

  /**
   * The `auth` message of the WebSocket server, when a controller has an `@OnAuthenticate`
   * handler: without one the server takes no `auth` message.
   */
  private _auth(
    controllers: readonly AnyClass[],
    operations: Record<string, JsonSchema>,
    message: (channelId: string, name: string, draft: MessageDraft) => { readonly $ref: string },
  ): void {
    const handlers = controllers.flatMap((cls) =>
      registry
        .decoratorsOf(cls)
        .filter((e) => e.member !== undefined && e.def.fqn === WS.authenticate)
        .map((e) => `${cls.name}.${e.member ?? ''}`),
    );
    if (handlers.length === 0) {
      return;
    }
    const draft = { dataVersion: 1, type: undefined, hasHeaders: false };
    operations['ws.auth'] = {
      action: 'receive',
      channel: { $ref: '#/channels/ws' },
      summary:
        "Authenticates the connection: the credentials replace those of the connection's request",
      messages: [message('ws', 'ws.auth', { ...draft, schema: AUTH.payload })],
      reply: {
        channel: { $ref: '#/channels/ws' },
        messages: [message('ws', 'ws.auth.reply', { ...draft, schema: AUTH.reply })],
      },
      [LEYYO_KEYWORD]: { messageType: 'auth', handlers },
    };
  }

  /**
   * The messages of a plug of the WebSocket server, from its catalog: a `receive` per type it
   * takes (with a `reply` when it answers), a `send` per topic and notice it sends; operations
   * named `<plug>.<type>`, the facts of `details` as properties of `x-leyyo` by their names.
   */
  private _plug(
    plug: PlugView,
    operations: Record<string, JsonSchema>,
    message: (channelId: string, name: string, draft: MessageDraft) => { readonly $ref: string },
  ): void {
    const draft = { dataVersion: 1, type: undefined, hasHeaders: false };
    const extra = (m: PlugMessage): JsonSchema => ({
      // The facts of the catalog first, so they never hide the plug's own properties.
      [LEYYO_KEYWORD]: {
        ...m.details,
        messageType: m.type,
        plug: plug.name,
        ...(m.isTopic === true ? { topic: true } : {}),
      },
      ...(m.summary === undefined ? {} : { summary: m.summary }),
    });
    for (const m of plug.catalog.takes) {
      const name = `ws.${keyOf(m.type)}`;
      operations[`${plug.name}.${m.type}`] = {
        action: 'receive',
        channel: { $ref: '#/channels/ws' },
        messages: [message('ws', name, { ...draft, schema: m.payload })],
        ...(m.reply === undefined
          ? {}
          : {
              reply: {
                channel: { $ref: '#/channels/ws' },
                messages: [message('ws', `${name}.reply`, { ...draft, schema: m.reply })],
              },
            }),
        ...extra(m),
      };
    }
    for (const m of plug.catalog.sends.filter((s) => isShown(s.type))) {
      operations[`${plug.name}.${m.type}`] = {
        action: 'send',
        channel: { $ref: '#/channels/ws' },
        messages: [message('ws', `ws.${keyOf(m.type)}`, { ...draft, schema: m.payload })],
        ...extra(m),
      };
    }
  }

  /** A channel as the document writes it: its parameters and bindings with it. */
  private _channel(c: ChannelDraft): JsonSchema {
    const parameters = parametersOf(c.address);
    return {
      address: c.address,
      messages: Object.fromEntries(
        Object.entries(c.messages).sort(([a], [b]) => a.localeCompare(b)),
      ),
      ...(parameters.length === 0
        ? {}
        : { parameters: Object.fromEntries(parameters.map((p) => [p, {}])) }),
      ...(c.bindings === undefined ? {} : { bindings: c.bindings }),
      ...c.extra,
    };
  }

  /** The summary, description and deprecation of a member. */
  private _about(cls: AnyClass, member: string): JsonSchema {
    const doc = docOf(cls, member);
    return {
      ...(doc.summary === undefined ? {} : { summary: doc.summary }),
      ...(doc.description === undefined ? {} : { description: doc.description }),
      ...(doc.deprecated === undefined ? {} : { deprecated: true }),
    };
  }

  /**
   * The classes of `container` with a host decorator of an area, in the order they were defined,
   * then the lazy readers `prepare` loaded (a lazy class is no class the container was given).
   */
  private _classes(container: Container): AnyClass[] {
    const out: AnyClass[] = [];
    const fqns = [...AREAS.flatMap((a) => [a.sender, a.receiver]), WS.controller];
    for (const fqn of fqns) {
      const def = registry.find(fqn);
      if (def !== undefined) {
        out.push(...container.classesBy(def).filter((c) => !out.includes(c)));
      }
    }
    out.push(...this._lazy.filter((c) => !out.includes(c)));
    return out;
  }

  /** The type of `@Input` or `@Output` of a member, `undefined` without one. */
  private _ioOf(cls: AnyClass, member: string, fqn: string): TypeInput | undefined {
    const def = registry.find(fqn);
    if (def === undefined) {
      return undefined;
    }
    const [entry] = registry.decoratorsOf(cls, { def, member });
    return (entry?.options as { readonly type?: TypeInput } | undefined)?.type;
  }
}

/**
 * Serves every AsyncAPI document that has a path through the attached HTTP server, below its
 * context path; the document is built at the first request, of the classes of the application the
 * host runs in (those of its container) and the lazy readers, loaded first (`prepare`). Add it to the container next to
 * `HttpServerHost`.
 */
@Injectable()
export class AsyncApiHost {
  /**
   * Refuses an AsyncAPI document with a path attached after `serve` added the routes: it would
   * never be served (record-39). One with `path: false` is only built and is fine at any time.
   * @throws {DeveloperError} `leyyo.doc.late-document`, to the caller of that `attach()`.
   */
  private readonly _refuseLate = (doc: ApiDocProvider): void => {
    if (doc instanceof AsyncApiProvider && doc.path !== undefined) {
      throw apiDocAttachWatch.late(doc, 'AsyncApiHost');
    }
  };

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
      .filter((p): p is AsyncApiProvider => p instanceof AsyncApiProvider && p.path !== undefined);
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
          fix: 'Attach an HTTP server at startup (e.g. NodeHttpProvider.create().http({ port: 8040 }).attach() of @leyyo/server-node), or give path: false to only build it.',
        },
      );
    }
    // The classes of the application this host runs in, not every class of the process.
    const container = containerOf(this);
    for (const doc of docs) {
      server.addRoute(
        apiDocServing.document(
          joinPath(server.contextPath, doc.path ?? ''),
          async () => {
            // A lazy reader exists once it is loaded; one that fails is left out (logged) and
            // the next request tries again.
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

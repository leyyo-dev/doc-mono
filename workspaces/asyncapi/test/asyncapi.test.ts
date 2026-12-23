import { afterEach, describe, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import { Parser } from '@asyncapi/parser';
import type { DeveloperError } from '@leyyo/core';
import {
  defineValidator,
  Field,
  Fqn,
  Input,
  Lazy,
  lazyRecords,
  Output,
  packageGuard,
  provider,
  registry,
  type DecoratorDef,
} from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import { apiDocAttachWatch, Description, LEYYO_KEYWORD, leyyoKeyword, Summary } from '@leyyo/doc';
import { Listener, OnEvent, Producer, Publish, published } from '@leyyo/broker';
import { Dispatcher, Enqueue, enqueued, OnJob, Worker } from '@leyyo/queue';
import { Emit, emitted, OnChannel, Publisher, Subscriber } from '@leyyo/pubsub';
import { MqttPublisher, MqttSubscriber, OnTopic, PublishTopic, publishedTopic } from '@leyyo/mqtt';
import { OnAuthenticate, OnMessage, WsController } from '@leyyo/websocket';
import {
  ASYNCAPI_DEFAULT_PATH,
  ASYNCAPI_VERSION,
  AsyncApiHost,
  AsyncApiProvider,
} from '@leyyo/doc-asyncapi';
import { httpServer, HttpServerHost, MemoryHttpProvider } from '@leyyo/server';
import { startLifecycle } from '../../../test/support.ts';

@Fqn('com.test.asyncapi.OrderCreated')
class OrderCreatedDto {
  @Field('leyyo.core.PlainText')
  orderId!: string;
  @Description('The total of the order')
  @Field('number')
  total!: number;
}

@Fqn('com.test.asyncapi.OrderCreatedV2')
class OrderCreatedV2Dto {
  @Field('leyyo.core.PlainText')
  orderId!: string;
  @Field('leyyo.core.PlainText')
  currency!: string;
}

@Producer()
class OrderProducer {
  @Publish('orders.order-created')
  @Summary('An order was created')
  @Input(OrderCreatedDto)
  created(data: OrderCreatedDto): Promise<void> {
    return published(data);
  }

  @Publish('orders.order-created', { dataVersion: 2 })
  @Input(OrderCreatedV2Dto)
  createdV2(data: OrderCreatedV2Dto): Promise<void> {
    return published(data);
  }
}

const received: OrderCreatedDto[] = [];

@Listener()
class OrderBillingListener {
  @OnEvent('orders.order-created')
  @Input(OrderCreatedDto)
  created(data: OrderCreatedDto): Promise<void> {
    received.push(data);
    return Promise.resolve();
  }

  @OnEvent('orders.order-cancelled', 'orders.order-created.dlq', 'leyyo.sql.opened')
  other(): Promise<void> {
    return Promise.resolve();
  }
}

@Listener({ purpose: 'clear-cache', isBroadcast: true })
class CacheListener {
  @OnEvent('orders.order-created')
  clear(): Promise<void> {
    return Promise.resolve();
  }
}

@Fqn('com.test.asyncapi.Welcome')
class WelcomeDto {
  @Field('leyyo.core.PlainText')
  email!: string;
}

@Dispatcher()
class MailDispatcher {
  @Enqueue('emails.send-welcome')
  @Input(WelcomeDto)
  sendWelcome(data: WelcomeDto): Promise<string> {
    return enqueued(data);
  }
}

@Worker()
class MailWorker {
  @OnJob('emails.send-welcome')
  @Input(WelcomeDto)
  send(data: WelcomeDto): Promise<void> {
    received.push(data as unknown as OrderCreatedDto);
    return Promise.resolve();
  }
}

@Publisher()
class PricePublisher {
  @Emit('prices.price-changed')
  changed(data: { sku: string }): Promise<void> {
    return emitted(data);
  }
}

@Subscriber()
class PriceSubscriber {
  @OnChannel('prices.price-changed')
  changed(): Promise<void> {
    return Promise.resolve();
  }
}

@MqttPublisher()
class CommandPublisher {
  @PublishTopic('devices/{deviceId}/commands', { qos: 1, retain: true })
  command(data: { action: string }): Promise<void> {
    return publishedTopic(data);
  }
}

@MqttSubscriber()
class TelemetrySubscriber {
  @OnTopic('devices/+/telemetry', { qos: 1, group: 'telemetry' })
  telemetry(): Promise<void> {
    return Promise.resolve();
  }
}

@Fqn('com.test.asyncapi.CreateOrder')
class CreateOrderDto {
  @Field('leyyo.core.PlainText')
  title!: string;
}

@WsController()
class OrderSocket {
  @OnMessage('orders.create')
  @Input(CreateOrderDto)
  @Output(OrderCreatedDto)
  create(input: CreateOrderDto): Promise<OrderCreatedDto> {
    return Promise.resolve(
      Object.assign(new OrderCreatedDto(), { orderId: input.title, total: 0 }),
    );
  }
}

@Fqn('com.test.asyncapi.OrderChanged')
class OrderChangedDto {
  @Field('leyyo.core.PlainText')
  orderId!: string;
}

/**
 * `@WsApi` of `@leyyo/websocket` (2.0.21 and later); a stand-in of the same FQN while an older one
 * is installed. The document reads it by its FQN only.
 */
const wsApiDef = (registry.find('leyyo.websocket.WsApi') ??
  registry.define({
    fqn: 'leyyo.websocket.WsApi',
    targets: ['class'],
    contexts: ['ws'],
  })) as DecoratorDef<{ readonly sends?: Readonly<Record<string, unknown>> }>;

@wsApiDef.decorate({ sends: { 'orders.changed': OrderChangedDto, 'leyyo.own': 'string' } })
class OrderEventsApi {}

@WsController()
class OrderEventsSocket extends OrderEventsApi {}

@WsController()
class LiveSocket {
  @OnAuthenticate()
  authenticated(): void {
    return undefined;
  }
}

/** A `ws` provider with a plug that describes its messages, as `wsLive(...)` of Live does. */
const liveWs = {
  area: 'ws',
  path: '/ws',
  library: 'ws',
  plugs: [
    {
      name: 'live',
      catalog: {
        takes: [
          {
            type: 'subscribe',
            summary: 'Subscribes to topics',
            payload: {
              type: 'object',
              required: ['topics'],
              properties: {
                topics: { type: 'array', items: { type: 'string', enum: ['user.record-updated'] } },
              },
            },
            reply: { type: 'object', properties: { topics: { type: 'array' } } },
          },
        ],
        sends: [
          {
            type: 'user.record-updated',
            payload: {
              type: 'object',
              required: ['id', 'revision'],
              properties: { id: { type: 'string' }, revision: { type: 'integer' } },
            },
            isTopic: true,
            details: {
              permission: { action: 'list', resource: 'app.User' },
              isolation: ['tenant'],
            },
          },
          {
            type: 'resync',
            payload: { type: 'object', properties: { topic: { type: 'string' } } },
          },
        ],
      },
    },
    { name: 'silent' },
  ],
};

const others = [
  MailDispatcher,
  MailWorker,
  PricePublisher,
  PriceSubscriber,
  CommandPublisher,
  TelemetrySubscriber,
  OrderSocket,
  OrderEventsSocket,
];

type Doc = Record<string, Record<string, Record<string, unknown>>>;

const classes = [OrderProducer, OrderBillingListener, CacheListener];

afterEach(() => {
  apiDocAttachWatch.$testReset();
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
  vi.restoreAllMocks();
});

describe('document', () => {
  test('[doc-t27] channels, operations and messages of the producers and listeners', () => {
    const doc = AsyncApiProvider.create()
      .doc({ title: 'orders', version: '1.2.3' })
      .asyncapi({ servers: { kafka: { host: 'kafka:9092', protocol: 'kafka' } } })
      .attach()
      .document(classes) as Doc;
    testMatch.like(doc, {
      asyncapi: ASYNCAPI_VERSION,
      info: { title: 'orders', version: '1.2.3' },
      defaultContentType: 'application/json',
      servers: { kafka: { protocol: 'kafka' } },
    });
    // Dead letter topics and Leyyo's own are left out.
    testMatch.same(Object.keys(doc['channels'] ?? {}), [
      'orders.order-cancelled',
      'orders.order-created',
    ]);
    testMatch.same(doc['channels']?.['orders.order-created'], {
      address: 'orders.order-created',
      messages: {
        'orders.order-created': { $ref: '#/components/messages/orders.order-created' },
        'orders.order-created.v2': { $ref: '#/components/messages/orders.order-created.v2' },
      },
    });
    testMatch.same(doc['operations']?.['OrderProducer.created'], {
      action: 'send',
      channel: { $ref: '#/channels/orders.order-created' },
      messages: [{ $ref: '#/channels/orders.order-created/messages/orders.order-created' }],
      summary: 'An order was created',
    });
    testMatch.like(doc['operations']?.['OrderProducer.createdV2'], {
      messages: [{ $ref: '#/channels/orders.order-created/messages/orders.order-created.v2' }],
    });
    testMatch.like(doc['operations']?.['OrderBillingListener.created'], {
      action: 'receive',
      'x-leyyo': { group: testMatch.text(/\.order-billing$/) },
    });
    testMatch.like(doc['operations']?.['OrderBillingListener.other'], {
      channel: { $ref: '#/channels/orders.order-cancelled' },
    });
    testMatch.like(doc['operations']?.['CacheListener.clear'], {
      'x-leyyo': { group: testMatch.text(/\.clear-cache\.<instance>$/) },
    });
    testMatch.like(doc['components']?.['messages']?.['orders.order-created.v2'], {
      payload: { $ref: '#/components/schemas/com.test.asyncapi.OrderCreatedV2' },
      'x-leyyo': { dataVersion: 2 },
    });
    testMatch.like(doc['components']?.['schemas']?.['com.test.asyncapi.OrderCreated'], {
      properties: { total: { description: 'The total of the order' } },
    });
  });

  test('[doc-t28] the document is valid AsyncAPI 3.0', async () => {
    const doc = AsyncApiProvider.create().attach().document(classes);
    const { diagnostics } = await new Parser().parse(JSON.stringify(doc));
    // Warnings and hints of its style rules are fine.
    // 0 is an error (DiagnosticSeverity of @stoplight/types, a second copy of which the parser has).
    const isError = (d: { readonly severity: number }): boolean => d.severity === 0;
    testMatch.same(diagnostics.filter(isError), []);
    testMatch.same(received, []);
  });

  test('[doc-t29] without classes it reads every producer and listener of the registry', () => {
    const doc = AsyncApiProvider.create().attach().document() as Doc;
    testMatch.same(
      Object.keys(doc['operations'] ?? {}),
      testMatch.someOf(['OrderProducer.created', 'CacheListener.clear']),
    );
  });

  test('[doc-t30] every message has an example of its headers and payload; samples: false none', () => {
    const doc = AsyncApiProvider.create().attach().document(classes) as Doc;
    const message = doc['components']?.['messages']?.['orders.order-created.v2'] as {
      readonly examples: readonly Record<string, Record<string, unknown>>[];
    };
    const [example] = message.examples;
    assert.equal(example?.['headers']?.['data-version'], '2');
    assert.equal(example['headers']['content-type'], 'application/json');
    assert.match(String(example['headers']['correlation-id']), /^[0-9a-f]{8}-/);
    assert.equal(typeof example['payload'], 'object');
    // The same in every build.
    provider.$testClear('api-doc');
    testMatch.same(AsyncApiProvider.create().attach().document(classes), doc);
    provider.$testClear('api-doc');
    const plain = AsyncApiProvider.create().asyncapi({ samples: false }).attach().document(classes);
    assert.ok(!JSON.stringify(plain).includes('"examples"'));
  });
});

describe('state machines', () => {
  test('[doc-t148] a field of a machine names it; the machine is written once under components and the document stays valid AsyncAPI', async () => {
    const bikeState = {
      name: 'velo.fleet.BikeState',
      definition: {
        states: ['available', 'rented'],
        initial: 'available',
        transitions: { available: { rented: { guard: 'isCharged' } }, rented: { available: true } },
      },
    };
    // The named properties IsState of @leyyo/flow-fsm gives; doc-mono knows only them.
    const HoldsState = defineValidator<typeof bikeState>({
      fqn: 'com.test.asyncapi.machine.HoldsState',
      message: 'Must be a state of {{machine}}',
      properties: {
        'json-schema': (m) => ({
          enum: [...m.definition.states],
          'x-leyyo': { stateMachine: m.name },
        }),
        'state-machine': (m) => ({ name: m.name, definition: m.definition }),
      },
      check: (value, m) => (m.definition.states.includes(value as string) ? undefined : {}),
    });
    @Fqn('com.test.asyncapi.machine.BikeMoved')
    class BikeMovedDto {
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      from!: string;
      @HoldsState(bikeState)
      @Field('leyyo.core.PlainText')
      to!: string;
    }
    @Producer()
    class BikeProducer {
      @Publish('fleet.bike-moved')
      @Input(BikeMovedDto)
      moved(data: BikeMovedDto): Promise<void> {
        return published(data);
      }
    }
    const doc = AsyncApiProvider.create()
      .asyncapi({ samples: false })
      .attach()
      .document([BikeProducer]) as Doc;
    testMatch.like(doc['components']?.['schemas']?.['com.test.asyncapi.machine.BikeMoved'], {
      properties: {
        from: {
          enum: ['available', 'rented'],
          'x-leyyo': { stateMachine: 'velo.fleet.BikeState' },
        },
        to: { 'x-leyyo': { stateMachine: 'velo.fleet.BikeState' } },
      },
    });
    assert.deepEqual(leyyoKeyword.of(doc['components'])['stateMachines'], {
      'velo.fleet.BikeState': bikeState.definition,
    });
    assert.equal(JSON.stringify(doc).split('"transitions"').length - 1, 1);
    const { diagnostics } = await new Parser().parse(JSON.stringify(doc));
    // 0 is an error (DiagnosticSeverity of @stoplight/types).
    const isError = (d: { readonly severity: number }): boolean => d.severity === 0;
    testMatch.same(diagnostics.filter(isError), []);
    // A document without machines has no such block.
    provider.$testClear('api-doc');
    const plain = AsyncApiProvider.create().attach().document(classes) as Doc;
    assert.equal(LEYYO_KEYWORD in (plain['components'] ?? {}), false);
  });
});

describe('unions told apart by a field', () => {
  test('[doc-t167] unions told apart by a string, a boolean or a number field are oneOf without a discriminator and stay valid AsyncAPI 3.0', async () => {
    @Fqn('com.test.asyncapi.union.Card')
    class CardDto {
      @Field("'card'")
      kind = 'card' as const;
      @Field('string')
      last4!: string;
    }
    @Fqn('com.test.asyncapi.union.Cash')
    class CashDto {
      @Field("'cash'")
      kind = 'cash' as const;
    }
    @Fqn('com.test.asyncapi.union.Paid')
    class PaidDto {
      @Field('true')
      ok = true as const;
      @Field('string')
      receipt!: string;
    }
    @Fqn('com.test.asyncapi.union.Declined')
    class DeclinedDto {
      @Field('false')
      ok = false as const;
    }
    @Fqn('com.test.asyncapi.union.StepOne')
    class StepOneDto {
      @Field('1')
      step = 1 as const;
    }
    @Fqn('com.test.asyncapi.union.StepTwo')
    class StepTwoDto {
      @Field('2')
      step = 2 as const;
      @Field('string')
      note!: string;
    }
    @Fqn('com.test.asyncapi.union.PaymentDone')
    class PaymentDoneDto {
      @Field('com.test.asyncapi.union.Card | com.test.asyncapi.union.Cash')
      method!: CardDto | CashDto;

      @Field('com.test.asyncapi.union.Paid | com.test.asyncapi.union.Declined')
      result!: PaidDto | DeclinedDto;

      @Field('com.test.asyncapi.union.StepOne | com.test.asyncapi.union.StepTwo')
      progress!: StepOneDto | StepTwoDto;
    }
    @Producer()
    class PaymentProducer {
      @Publish('payments.payment-done')
      @Input(PaymentDoneDto)
      done(data: PaymentDoneDto): Promise<void> {
        return published(data);
      }
    }
    const doc = AsyncApiProvider.create().attach().document([PaymentProducer]) as Doc;
    const properties = (
      doc['components']?.['schemas']?.['com.test.asyncapi.union.PaymentDone'] as {
        readonly properties: Record<string, Record<string, unknown>>;
      }
    ).properties;
    assert.equal('discriminator' in (properties['method'] ?? {}), false);
    assert.equal('discriminator' in (properties['result'] ?? {}), false);
    assert.equal('discriminator' in (properties['progress'] ?? {}), false);
    const { diagnostics } = await new Parser().parse(JSON.stringify(doc));
    // 0 is an error (DiagnosticSeverity of @stoplight/types).
    const isError = (d: { readonly severity: number }): boolean => d.severity === 0;
    testMatch.same(diagnostics.filter(isError), []);
  });
});

describe('other areas', () => {
  const doc = (): Doc =>
    AsyncApiProvider.create()
      .asyncapi({ protocols: { broker: 'kafka', mqtt: 'mqtt' } })
      .attach()
      .document([...classes, ...others]) as Doc;

  test('[doc-t31] queues, pub/sub channels and MQTT topics are channels of their area', () => {
    const d = doc();
    testMatch.same(Object.keys(d['channels'] ?? {}).sort(), [
      'mqtt.devices___telemetry',
      'mqtt.devices__deviceId__commands',
      'orders.order-cancelled',
      'orders.order-created',
      'pubsub.prices.price-changed',
      'queue.emails.send-welcome',
      'ws',
    ]);
    testMatch.like(d['channels']?.['mqtt.devices__deviceId__commands'], {
      address: 'devices/{deviceId}/commands',
      parameters: { deviceId: {} },
    });
    testMatch.like(d['operations']?.['MailDispatcher.sendWelcome'], {
      action: 'send',
      channel: { $ref: '#/channels/queue.emails.send-welcome' },
    });
    testMatch.like(d['operations']?.['MailWorker.send'], { action: 'receive' });
    assert.ok(!('group' in leyyoKeyword.of(d['operations']?.['MailWorker.send'])));
    testMatch.like(d['operations']?.['PriceSubscriber.changed'], { action: 'receive' });
    testMatch.like(d['components']?.['messages']?.['queue.emails.send-welcome'], {
      payload: { $ref: '#/components/schemas/com.test.asyncapi.Welcome' },
    });
  });

  test('[doc-t229] CloudEvents of the broker: attributes in the headers by the binding, or the event as payload', async () => {
    const of = (cloudEvents: 'binary' | 'structured'): Doc =>
      AsyncApiProvider.named(`asyncapi-${cloudEvents}`)
        .asyncapi({ protocols: { broker: 'kafka', mqtt: 'mqtt' }, cloudEvents })
        .attach()
        .document([...classes, ...others]) as Doc;
    const binary = of('binary')['components']?.['messages'];
    testMatch.like(binary?.['orders.order-created'], {
      headers: {
        properties: { ce_specversion: { const: '1.0' }, ce_type: {}, ce_dataversion: {} },
      },
      payload: { $ref: '#/components/schemas/com.test.asyncapi.OrderCreated' },
    });
    testMatch.like(binary?.['mqtt.devices___telemetry'], {
      headers: { properties: { specversion: { const: '1.0' }, type: {} } },
    });
    // Only the broker and MQTT write CloudEvents.
    assert.ok(
      !(
        'ce_type' in
        (binary?.['queue.emails.send-welcome'] as { headers: { properties: object } }).headers
          .properties
      ),
    );
    const structured = of('structured');
    testMatch.like(structured['components']?.['messages']?.['orders.order-created'], {
      contentType: 'application/cloudevents+json',
      payload: {
        required: ['specversion', 'id', 'source', 'type'],
        properties: { data: { $ref: '#/components/schemas/com.test.asyncapi.OrderCreated' } },
      },
    });
    const { diagnostics } = await new Parser().parse(JSON.stringify(structured));
    // 0 is an error (DiagnosticSeverity of @stoplight/types).
    const isError = (d: { readonly severity: number }): boolean => d.severity === 0;
    testMatch.same(diagnostics.filter(isError), []);
  });

  test('[doc-t32] bindings follow the protocols: Kafka groups, MQTT qos and retain, ws', () => {
    const d = doc();
    testMatch.like(d['operations']?.['OrderBillingListener.created'], {
      bindings: { kafka: { groupId: { enum: [testMatch.text(/\.order-billing$/)] } } },
    });
    testMatch.like(d['operations']?.['CommandPublisher.command'], {
      bindings: { mqtt: { qos: 1, retain: true } },
    });
    testMatch.like(d['operations']?.['TelemetrySubscriber.telemetry'], {
      'x-leyyo': { group: 'telemetry' },
      bindings: { mqtt: { qos: 1 } },
    });
    // Without protocols nothing is bound.
    const plain = AsyncApiProvider.create('plain')
      .attach()
      .document([...classes, ...others]) as Doc;
    assert.ok(!('bindings' in (plain['operations']?.['OrderBillingListener.created'] ?? {})));
  });

  test('[doc-t33] the WebSocket server is a channel; a message type is a receive with its reply', () => {
    const d = doc();
    testMatch.like(d['channels']?.['ws'], { address: '/ws' });
    testMatch.like(d['operations']?.['OrderSocket.create'], {
      action: 'receive',
      channel: { $ref: '#/channels/ws' },
      messages: [{ $ref: '#/channels/ws/messages/ws.orders.create' }],
      reply: { messages: [{ $ref: '#/channels/ws/messages/ws.orders.create.reply' }] },
      'x-leyyo': { messageType: 'orders.create' },
    });
    testMatch.like(d['components']?.['messages']?.['ws.orders.create.reply'], {
      payload: { $ref: '#/components/schemas/com.test.asyncapi.OrderCreated' },
    });
    assert.ok(!('headers' in (d['components']?.['messages']?.['ws.orders.create'] as object)));
  });

  test('[doc-t121] the messages a contract (@WsApi) sends unasked are send operations with their data', () => {
    const d = doc();
    testMatch.same(d['operations']?.['OrderEventsSocket.orders.changed'], {
      action: 'send',
      channel: { $ref: '#/channels/ws' },
      messages: [{ $ref: '#/channels/ws/messages/ws.orders.changed' }],
      'x-leyyo': { messageType: 'orders.changed' },
    });
    testMatch.like(d['components']?.['messages']?.['ws.orders.changed'], {
      payload: { $ref: '#/components/schemas/com.test.asyncapi.OrderChanged' },
    });
    // Leyyo's own types are left out.
    assert.ok(!('OrderEventsSocket.leyyo.own' in (d['operations'] ?? {})));
  });

  test('[doc-t34] the document of every area is valid AsyncAPI 3.0', async () => {
    const { diagnostics } = await new Parser().parse(JSON.stringify(doc()));
    const isError = (x: { readonly severity: number }): boolean => x.severity === 0;
    testMatch.same(diagnostics.filter(isError), []);
  });

  test('[doc-t35] service names the start of the groups, instead of the one of the process', () => {
    const d = AsyncApiProvider.create('named')
      .asyncapi({ service: 'orders-service' })
      .attach()
      .document(classes) as Doc;
    testMatch.like(d['operations']?.['OrderBillingListener.created'], {
      'x-leyyo': { group: 'orders-service.order-billing' },
    });
  });
});

describe('plugs of the WebSocket server', () => {
  const live = (): Doc => {
    const list = provider.list.bind(provider);
    vi.spyOn(provider, 'list').mockImplementation(() => [
      ...list(),
      liveWs as unknown as ReturnType<typeof list>[number],
    ]);
    return AsyncApiProvider.create('live').attach().document([LiveSocket]) as Doc;
  };

  test('[doc-t118] the auth message and a plug’s catalog: a receive per type it takes, a send per topic and notice', () => {
    const d = live();
    testMatch.like(d['channels']?.['ws'], {
      address: '/ws',
      messages: {
        'ws.auth': {},
        'ws.subscribe': {},
        'ws.subscribe.reply': {},
        'ws.user.record-updated': {},
        'ws.resync': {},
      },
    });
    testMatch.like(d['operations']?.['ws.auth'], {
      action: 'receive',
      reply: { messages: [{ $ref: '#/channels/ws/messages/ws.auth.reply' }] },
      'x-leyyo': { messageType: 'auth', handlers: ['LiveSocket.authenticated'] },
    });
    testMatch.like(d['operations']?.['live.subscribe'], {
      action: 'receive',
      summary: 'Subscribes to topics',
      reply: { messages: [{ $ref: '#/channels/ws/messages/ws.subscribe.reply' }] },
      'x-leyyo': { plug: 'live' },
    });
    testMatch.like(d['operations']?.['live.user.record-updated'], {
      action: 'send',
      messages: [{ $ref: '#/channels/ws/messages/ws.user.record-updated' }],
      'x-leyyo': {
        messageType: 'user.record-updated',
        plug: 'live',
        topic: true,
        permission: { action: 'list', resource: 'app.User' },
        isolation: ['tenant'],
      },
    });
    testMatch.like(d['operations']?.['live.resync'], { action: 'send' });
    assert.ok(!('topic' in leyyoKeyword.of(d['operations']?.['live.resync'])));
    testMatch.like(d['components']?.['messages']?.['ws.user.record-updated'], {
      payload: { required: ['id', 'revision'] },
      examples: [{ payload: { id: testMatch.text(/./) } }],
    });
  });

  test('[doc-t119] the document with a plug is valid AsyncAPI 3.0; without a ws provider only auth is written', async () => {
    const { diagnostics } = await new Parser().parse(JSON.stringify(live()));
    const isError = (x: { readonly severity: number }): boolean => x.severity === 0;
    testMatch.same(diagnostics.filter(isError), []);
    vi.restoreAllMocks();
    const bare = AsyncApiProvider.create('bare').attach().document([LiveSocket]) as Doc;
    testMatch.same(Object.keys(bare['operations'] ?? {}), ['ws.auth']);
  });
});

describe('serving', () => {
  test('[doc-t36] the host serves the document at /infra/asyncapi.json', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    const doc = AsyncApiProvider.create().attach();
    assert.equal(doc.path, ASYNCAPI_DEFAULT_PATH);
    await startLifecycle([HttpServerHost, AsyncApiHost]);
    const reply = await memory.inject({ method: 'GET', path: '/orders-api/infra/asyncapi.json' });
    assert.equal(reply.status, 200);
    testMatch.like(reply.body, { asyncapi: ASYNCAPI_VERSION });
  });

  test('[doc-t163] the host documents only the classes of its application, not every class of the process', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    AsyncApiProvider.create().attach();
    await startLifecycle([HttpServerHost, AsyncApiHost, OrderProducer]);
    const reply = await memory.inject({ method: 'GET', path: '/orders-api/infra/asyncapi.json' });
    assert.equal(reply.status, 200);
    const operations = Object.keys((reply.body as Doc)['operations'] ?? {});
    assert.ok(operations.length > 0);
    assert.ok(operations.every((o) => o.startsWith('OrderProducer.')));
  });

  test('[doc-t230] the served document describes the lazy listeners, loading them first; a failed one comes on the next request', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    AsyncApiProvider.create().attach();
    let isBroken = true;
    const record = (name: string, isFlaky: boolean): void => {
      const fqn = `com.test.asyncapi.${name}`;
      const data = {};
      let cls: unknown;
      lazyRecords.register({
        fqn,
        kind: 'listener',
        file: `src/${name}.listener.ts`,
        data,
        hash: lazyRecords.hashOf('listener', data),
        load: () => {
          if (isFlaky && isBroken) {
            isBroken = false;
            return Promise.reject(new Error('the file is missing'));
          }
          if (cls === undefined) {
            @Fqn(fqn)
            @Lazy()
            @Listener()
            class LazyListener {
              @OnEvent(`orders.${name.toLowerCase()}-happened`)
              heard(): Promise<void> {
                return Promise.resolve();
              }
            }
            cls = LazyListener;
          }
          return Promise.resolve();
        },
      });
    };
    record('LazyShipping', false);
    record('LazyFlaky', true);
    await startLifecycle([HttpServerHost, AsyncApiHost]);
    const channelsOf = async (): Promise<string[]> => {
      const reply = await memory.inject({ method: 'GET', path: '/orders-api/infra/asyncapi.json' });
      assert.equal(reply.status, 200);
      return Object.keys((reply.body as Doc)['channels'] ?? {});
    };
    const first = await channelsOf();
    assert.ok(
      first.some((c) => c.includes('lazyshipping-happened')),
      first.join(),
    );
    assert.ok(!first.some((c) => c.includes('lazyflaky-happened')), first.join());
    const second = await channelsOf();
    assert.ok(
      second.some((c) => c.includes('lazyflaky-happened')),
      second.join(),
    );
  });

  test('[doc-t37] a served document needs an HTTP server; path: false needs nothing', () => {
    const host = new AsyncApiHost();
    AsyncApiProvider.create('built').doc({ path: false }).attach();
    host.serve();
    // A document with a path attached after the host served is refused (doc-t251).
    host.stop();
    AsyncApiProvider.create().attach();
    assert.equal(
      testTool.codeOf(() => {
        host.serve();
      }),
      'leyyo.doc.no-server',
    );
  });
});

describe('package', () => {
  test('[doc-t38] registers itself once per process', async () => {
    assert.equal(packageGuard.has('@leyyo/doc-asyncapi'), true);
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    const error = await testTool.rejectionOf(import('@leyyo/doc-asyncapi'));
    assert.equal((error as DeveloperError).code, 'leyyo.core.package.duplicate');
  });
});

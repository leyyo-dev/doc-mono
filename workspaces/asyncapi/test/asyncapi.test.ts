import { afterEach, describe, expect, it, vi } from 'vitest';
import { Parser } from '@asyncapi/parser';
import type { DeveloperError } from '@leyyo/core';
import {
  Container,
  Field,
  Fqn,
  Input,
  Lifecycle,
  Output,
  packageGuard,
  provider,
  Registry,
} from '@leyyo/core';
import { Description, Summary } from '@leyyo/doc';
import { Listener, OnEvent, Producer, Publish, published } from '@leyyo/broker';
import { Dispatcher, Enqueue, enqueued, OnJob, Worker } from '@leyyo/queue';
import { Emit, emitted, OnChannel, Publisher, Subscriber } from '@leyyo/pubsub';
import { MqttPublisher, MqttSubscriber, OnTopic, PublishTopic, publishedTopic } from '@leyyo/mqtt';
import { OnMessage, WsController } from '@leyyo/websocket';
import {
  ASYNCAPI_DEFAULT_PATH,
  ASYNCAPI_VERSION,
  AsyncApiHost,
  AsyncApiProvider,
} from '@leyyo/doc-asyncapi';
import { httpServer, HttpServerHost, MemoryHttpProvider } from '@leyyo/server';

@Fqn('com.test.asyncapi.OrderCreated')
class OrderCreatedDto {
  @Field('text') orderId!: string;
  @Description('The total of the order') @Field('number') total!: number;
}

@Fqn('com.test.asyncapi.OrderCreatedV2')
class OrderCreatedV2Dto {
  @Field('text') orderId!: string;
  @Field('text') currency!: string;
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
  @Field('text') email!: string;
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
  @Field('text') title!: string;
}

@WsController()
class OrderSocket {
  @OnMessage('orders.create')
  @Input(CreateOrderDto)
  @Output(OrderCreatedDto)
  create(input: CreateOrderDto): Promise<OrderCreatedDto> {
    return Promise.resolve({ orderId: input.title, total: 0 });
  }
}

const others = [
  MailDispatcher,
  MailWorker,
  PricePublisher,
  PriceSubscriber,
  CommandPublisher,
  TelemetrySubscriber,
  OrderSocket,
];

type Doc = Record<string, Record<string, Record<string, unknown>>>;

const classes = [OrderProducer, OrderBillingListener, CacheListener];

afterEach(() => {
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
});

describe('[1.1] document', () => {
  it('[1.1.1] channels, operations and messages of the producers and listeners', () => {
    const doc = AsyncApiProvider.create()
      .doc({ title: 'orders', version: '1.2.3' })
      .asyncapi({ servers: { kafka: { host: 'kafka:9092', protocol: 'kafka' } } })
      .attach()
      .document(classes) as Doc;
    expect(doc).toMatchObject({
      asyncapi: ASYNCAPI_VERSION,
      info: { title: 'orders', version: '1.2.3' },
      defaultContentType: 'application/json',
      servers: { kafka: { protocol: 'kafka' } },
    });
    // Dead letter topics and Leyyo's own are left out.
    expect(Object.keys(doc['channels'] ?? {})).toEqual([
      'orders.order-cancelled',
      'orders.order-created',
    ]);
    expect(doc['channels']?.['orders.order-created']).toEqual({
      address: 'orders.order-created',
      messages: {
        'orders.order-created': { $ref: '#/components/messages/orders.order-created' },
        'orders.order-created.v2': { $ref: '#/components/messages/orders.order-created.v2' },
      },
    });
    expect(doc['operations']?.['OrderProducer.created']).toEqual({
      action: 'send',
      channel: { $ref: '#/channels/orders.order-created' },
      messages: [{ $ref: '#/channels/orders.order-created/messages/orders.order-created' }],
      summary: 'An order was created',
    });
    expect(doc['operations']?.['OrderProducer.createdV2']).toMatchObject({
      messages: [{ $ref: '#/channels/orders.order-created/messages/orders.order-created.v2' }],
    });
    expect(doc['operations']?.['OrderBillingListener.created']).toMatchObject({
      action: 'receive',
      'x-leyyo-group': expect.stringMatching(/\.order-billing$/) as unknown,
    });
    expect(doc['operations']?.['OrderBillingListener.other']).toMatchObject({
      channel: { $ref: '#/channels/orders.order-cancelled' },
    });
    expect(doc['operations']?.['CacheListener.clear']).toMatchObject({
      'x-leyyo-group': expect.stringMatching(/\.clear-cache\.<instance>$/) as unknown,
    });
    expect(doc['components']?.['messages']?.['orders.order-created.v2']).toMatchObject({
      payload: { $ref: '#/components/schemas/com.test.asyncapi.OrderCreatedV2' },
      'x-leyyo-data-version': 2,
    });
    expect(doc['components']?.['schemas']?.['com.test.asyncapi.OrderCreated']).toMatchObject({
      properties: { total: { description: 'The total of the order' } },
    });
  });

  it('[1.1.2] the document is valid AsyncAPI 3.0', async () => {
    const doc = AsyncApiProvider.create().attach().document(classes);
    const { diagnostics } = await new Parser().parse(JSON.stringify(doc));
    // Warnings and hints of its style rules are fine.
    // 0 is an error (DiagnosticSeverity of @stoplight/types, a second copy of which the parser has).
    const isError = (d: { readonly severity: number }): boolean => d.severity === 0;
    expect(diagnostics.filter(isError)).toEqual([]);
    expect(received).toEqual([]);
  });

  it('[1.1.3] without classes it reads every producer and listener of the registry', () => {
    const doc = AsyncApiProvider.create().attach().document() as Doc;
    expect(Object.keys(doc['operations'] ?? {})).toEqual(
      expect.arrayContaining(['OrderProducer.created', 'CacheListener.clear']),
    );
  });

  it('[1.1.4] every message has an example of its headers and payload; samples: false none', () => {
    const doc = AsyncApiProvider.create().attach().document(classes) as Doc;
    const message = doc['components']?.['messages']?.['orders.order-created.v2'] as {
      readonly examples: readonly Record<string, Record<string, unknown>>[];
    };
    const [example] = message.examples;
    expect(example?.['headers']?.['data-version']).toBe('2');
    expect(example?.['headers']?.['content-type']).toBe('application/json');
    expect(String(example?.['headers']?.['correlation-id'])).toMatch(/^[0-9a-f]{8}-/);
    expect(typeof example?.['payload']).toBe('object');
    // The same in every build.
    provider.$testClear('api-doc');
    expect(AsyncApiProvider.create().attach().document(classes)).toEqual(doc);
    provider.$testClear('api-doc');
    const plain = AsyncApiProvider.create().asyncapi({ samples: false }).attach().document(classes);
    expect(JSON.stringify(plain)).not.toContain('"examples"');
  });
});

describe('[1.4] other areas', () => {
  const doc = (): Doc =>
    AsyncApiProvider.create()
      .asyncapi({ protocols: { broker: 'kafka', mqtt: 'mqtt' } })
      .attach()
      .document([...classes, ...others]) as Doc;

  it('[1.4.1] queues, pub/sub channels and MQTT topics are channels of their area', () => {
    const d = doc();
    expect(Object.keys(d['channels'] ?? {}).sort()).toEqual([
      'mqtt.devices___telemetry',
      'mqtt.devices__deviceId__commands',
      'orders.order-cancelled',
      'orders.order-created',
      'pubsub.prices.price-changed',
      'queue.emails.send-welcome',
      'ws',
    ]);
    expect(d['channels']?.['mqtt.devices__deviceId__commands']).toMatchObject({
      address: 'devices/{deviceId}/commands',
      parameters: { deviceId: {} },
    });
    expect(d['operations']?.['MailDispatcher.sendWelcome']).toMatchObject({
      action: 'send',
      channel: { $ref: '#/channels/queue.emails.send-welcome' },
    });
    expect(d['operations']?.['MailWorker.send']).toMatchObject({ action: 'receive' });
    expect(d['operations']?.['MailWorker.send']).not.toHaveProperty('x-leyyo-group');
    expect(d['operations']?.['PriceSubscriber.changed']).toMatchObject({ action: 'receive' });
    expect(d['components']?.['messages']?.['queue.emails.send-welcome']).toMatchObject({
      payload: { $ref: '#/components/schemas/com.test.asyncapi.Welcome' },
    });
  });

  it('[1.4.2] bindings follow the protocols: Kafka groups, MQTT qos and retain, ws', () => {
    const d = doc();
    expect(d['operations']?.['OrderBillingListener.created']).toMatchObject({
      bindings: { kafka: { groupId: { enum: [expect.stringMatching(/\.order-billing$/)] } } },
    });
    expect(d['operations']?.['CommandPublisher.command']).toMatchObject({
      bindings: { mqtt: { qos: 1, retain: true } },
    });
    expect(d['operations']?.['TelemetrySubscriber.telemetry']).toMatchObject({
      'x-leyyo-group': 'telemetry',
      bindings: { mqtt: { qos: 1 } },
    });
    // Without protocols nothing is bound.
    const plain = AsyncApiProvider.create('plain')
      .attach()
      .document([...classes, ...others]) as Doc;
    expect(plain['operations']?.['OrderBillingListener.created']).not.toHaveProperty('bindings');
  });

  it('[1.4.3] the WebSocket server is a channel; a message type is a receive with its reply', () => {
    const d = doc();
    expect(d['channels']?.['ws']).toMatchObject({ address: '/ws' });
    expect(d['operations']?.['OrderSocket.create']).toMatchObject({
      action: 'receive',
      channel: { $ref: '#/channels/ws' },
      messages: [{ $ref: '#/channels/ws/messages/ws.orders.create' }],
      reply: { messages: [{ $ref: '#/channels/ws/messages/ws.orders.create.reply' }] },
      'x-leyyo-message-type': 'orders.create',
    });
    expect(d['components']?.['messages']?.['ws.orders.create.reply']).toMatchObject({
      payload: { $ref: '#/components/schemas/com.test.asyncapi.OrderCreated' },
    });
    expect(d['components']?.['messages']?.['ws.orders.create']).not.toHaveProperty('headers');
  });

  it('[1.4.4] the document of every area is valid AsyncAPI 3.0', async () => {
    const { diagnostics } = await new Parser().parse(JSON.stringify(doc()));
    const isError = (x: { readonly severity: number }): boolean => x.severity === 0;
    expect(diagnostics.filter(isError)).toEqual([]);
  });

  it('[1.4.5] service names the start of the groups, instead of the one of the process', () => {
    const d = AsyncApiProvider.create('named')
      .asyncapi({ service: 'orders-service' })
      .attach()
      .document(classes) as Doc;
    expect(d['operations']?.['OrderBillingListener.created']).toMatchObject({
      'x-leyyo-group': 'orders-service.order-billing',
    });
  });
});

describe('[1.2] serving', () => {
  it('[1.2.1] the host serves the document at /infra/asyncapi.json', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    const doc = AsyncApiProvider.create().attach();
    expect(doc.path).toBe(ASYNCAPI_DEFAULT_PATH);
    const lifecycle = new Lifecycle({
      container: new Container({ classes: [HttpServerHost, AsyncApiHost] }),
      registry: new Registry(),
    });
    await lifecycle.start();
    try {
      const reply = await memory.inject({ method: 'GET', path: '/orders-api/infra/asyncapi.json' });
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ asyncapi: ASYNCAPI_VERSION });
    } finally {
      await lifecycle.stop();
    }
  });

  it('[1.2.2] a served document needs an HTTP server; path: false needs nothing', () => {
    const host = new AsyncApiHost();
    AsyncApiProvider.create('built').doc({ path: false }).attach();
    host.serve();
    AsyncApiProvider.create().attach();
    let error: unknown;
    try {
      host.serve();
    } catch (e) {
      error = e;
    }
    expect((error as DeveloperError).code).toBe('leyyo.doc.no-server');
  });
});

describe('[1.3] package', () => {
  it('[1.3.1] registers itself once per process', async () => {
    expect(packageGuard.has('@leyyo/doc-asyncapi')).toBe(true);
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    const error = await import('@leyyo/doc-asyncapi').then(
      () => undefined,
      (e: unknown) => e,
    );
    expect((error as DeveloperError).code).toBe('leyyo.core.package.duplicate');
  });
});

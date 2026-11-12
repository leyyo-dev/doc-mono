import { afterEach, describe, expect, it, vi } from 'vitest';
import { Parser } from '@asyncapi/parser';
import type { DeveloperError } from '@leyyo/core';
import {
  Container,
  Field,
  Fqn,
  Input,
  Lifecycle,
  packageGuard,
  provider,
  Registry,
} from '@leyyo/core';
import { Description, Summary } from '@leyyo/doc';
import { Listener, OnEvent, Producer, Publish, published } from '@leyyo/broker';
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

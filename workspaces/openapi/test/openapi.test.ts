import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BaseError,
  Container,
  definePipe,
  DeveloperError,
  ErrorDef,
  Field,
  Fqn,
  Input,
  Lifecycle,
  Output,
  packageGuard,
  provider,
  Registry,
} from '@leyyo/core';
import { Deprecated, Description, Example, Summary, Tag } from '@leyyo/doc';
import {
  ERROR_SCHEMA,
  OPENAPI_DEFAULT_PATH,
  OPENAPI_VERSION,
  OpenApiHost,
  OpenApiProvider,
  RESPONSE_SUFFIX,
} from '@leyyo/doc-openapi';
import {
  contract,
  Delete,
  EventStream,
  Get,
  Header,
  HttpApi,
  HttpList,
  PageQuery,
  Path,
  Post,
  Status,
  Throws,
  Upload,
  Version,
  type HttpFile,
} from '@leyyo/common-http';
import { Controller, httpServer, HttpServerHost, MemoryHttpProvider } from '@leyyo/server';

@ErrorDef({ fqn: 'com.test.openapi.OrderLockedError', status: 409, message: 'Order is locked' })
class OrderLockedError extends BaseError {}

@ErrorDef({ fqn: 'com.test.openapi.OrderGoneError', status: 409, message: 'Order is gone' })
class OrderGoneError extends BaseError {}

@Fqn('com.test.openapi.Order')
class OrderDto {
  @Field('integer') id!: number;
  @Description('What the order is about') @Field('text') title!: string;
}

class OrderIdDto {
  @Path() @Field('integer') orderId!: number;
}

class NewOrderDto {
  @Field('text') title!: string;
  @Field('text | undefined') note?: string;
  @Header('Accept-Language') @Field('text | undefined') language?: string;
}

class OrderQuery extends PageQuery {
  @Field('text | undefined') title?: string;
}

class AvatarDto {
  @Path() @Field('integer') orderId!: number;
  @Field('text') caption!: string;
  @Upload({ types: ['image/png'] }) @Field('leyyo.http.HttpFile') image!: HttpFile;
}

@HttpApi('/orders')
@Tag('orders')
class OrderApi {
  @Get('/:orderId')
  @Summary('One order')
  @Input(OrderIdDto)
  @Output(OrderDto)
  @Throws(OrderLockedError, OrderGoneError)
  one(input: OrderIdDto): Promise<OrderDto> {
    return contract(input);
  }

  @Get()
  @Input(OrderQuery)
  @Output(HttpList.type(OrderDto))
  list(input: OrderQuery): Promise<HttpList<OrderDto>> {
    return contract(input);
  }

  @Post()
  @Tag('writes')
  @Input(NewOrderDto)
  @Output(OrderDto)
  create(input: NewOrderDto): Promise<OrderDto> {
    return contract(input);
  }

  @Delete('/:orderId')
  @Deprecated('use archive')
  @Input(OrderIdDto)
  remove(input: OrderIdDto): Promise<void> {
    return contract(input);
  }

  @Post('/:orderId/avatar')
  @Status(202)
  @Input(AvatarDto)
  avatar(input: AvatarDto): Promise<void> {
    return contract(input);
  }
}

@Controller()
class OrderController extends OrderApi {
  override one(input: OrderIdDto): Promise<OrderDto> {
    return Promise.resolve(Object.assign(new OrderDto(), { id: input.orderId, title: 'x' }));
  }
}

@Controller({ path: '/health' })
class HealthController {
  @Get()
  @Output('text')
  ping(): string {
    return 'ok';
  }
}

type Doc = Record<string, Record<string, Record<string, Record<string, unknown>>>>;

function document(): Doc {
  return OpenApiProvider.create()
    .doc({ title: 'Orders', version: '1.2.3', description: 'The orders' })
    .openapi({
      info: { contact: { name: 'Team' } },
      servers: [{ url: 'https://api.example.com' }],
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
      security: [{ bearer: [] }],
      tags: [{ name: 'orders', description: 'Orders of the caller' }],
      externalDocs: { url: 'https://example.com' },
    })
    .attach()
    .document([OrderController, HealthController]) as Doc;
}

afterEach(() => {
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
});

describe('[1.1] document', () => {
  it('[1.1.1] the document has the info of .doc(...) and the parts of .openapi(...)', () => {
    const doc = document();
    expect(doc).toMatchObject({
      openapi: OPENAPI_VERSION,
      info: {
        title: 'Orders',
        version: '1.2.3',
        description: 'The orders',
        contact: { name: 'Team' },
      },
      servers: [{ url: 'https://api.example.com' }],
      security: [{ bearer: [] }],
      tags: [{ name: 'orders' }],
      externalDocs: { url: 'https://example.com' },
      components: { securitySchemes: { bearer: { type: 'http' } } },
    });
    expect(Object.keys(doc['paths'] ?? {})).toEqual([
      '/orders/{orderId}',
      '/orders',
      '/orders/{orderId}/avatar',
      '/health',
    ]);
  });

  it('[1.1.2] parameters come from the path, the query and the headers; DTOs are references', () => {
    const paths = document()['paths'] ?? {};
    expect(paths['/orders/{orderId}']?.['get']).toMatchObject({
      operationId: 'OrderController.one',
      summary: 'One order',
      tags: ['orders'],
      parameters: [{ name: 'orderId', in: 'path', required: true }],
      responses: {
        200: {
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/com.test.openapi.Order' } },
          },
        },
        409: { description: 'OrderLockedError, OrderGoneError' },
        422: { description: 'invalid input' },
      },
    });
    const list = paths['/orders']?.['get'] ?? {};
    expect(
      (list['parameters'] as { name: string; in: string }[]).map((p) => [p.name, p.in]),
    ).toEqual([
      ['limit', 'query'],
      ['offset', 'query'],
      ['title', 'query'],
    ]);
  });

  it('[1.1.3] a list answers with items and pagination, without paging headers', () => {
    const doc = document();
    const answer = (
      doc['paths']?.['/orders']?.['get']?.['responses'] as Record<string, Record<string, unknown>>
    )['200'];
    const list = (answer?.['content'] as Record<string, Record<string, unknown>>)[
      'application/json'
    ]?.['example'];
    expect(Object.keys(list as object)).toEqual(['items', 'pagination']);
    expect(answer).toMatchObject({
      description: 'A page of records',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/leyyo.http.HttpList_com.test.openapi.Order' },
        },
      },
    });
    const schemas = doc['components']?.['schemas'] ?? {};
    expect(schemas['leyyo.http.HttpList_com.test.openapi.Order']).toMatchObject({
      type: 'object',
      properties: {
        items: { type: 'array', items: { $ref: '#/components/schemas/com.test.openapi.Order' } },
        pagination: { $ref: '#/components/schemas/leyyo.http.HttpPagination' },
      },
      required: ['items', 'pagination'],
    });
    expect(schemas['leyyo.http.HttpPagination']).toMatchObject({
      properties: { limit: {}, offset: {}, total: {}, more: {} },
    });
  });

  it('[1.1.4] the body holds the body fields; uploads make it a multipart form', () => {
    const paths = document()['paths'] ?? {};
    expect(paths['/orders']?.['post']).toMatchObject({
      tags: ['orders', 'writes'],
      parameters: [{ name: 'accept-language', in: 'header', required: false }],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: { type: 'object', properties: { title: {}, note: {} }, required: ['title'] },
          },
        },
      },
      responses: { 201: {} },
    });
    expect(paths['/orders/{orderId}/avatar']?.['post']).toMatchObject({
      requestBody: {
        content: {
          'multipart/form-data': {
            schema: {
              properties: { caption: {}, image: { type: 'string', contentEncoding: 'binary' } },
              required: ['caption', 'image'],
            },
          },
        },
      },
      responses: { 202: { description: 'Done' } },
    });
  });

  it('[1.1.5] deprecated routes, answers without a body and the error schema', () => {
    const doc = document();
    expect(doc['paths']?.['/orders/{orderId}']?.['delete']).toMatchObject({
      deprecated: true,
      responses: { 204: { description: 'Done' } },
    });
    expect(doc['paths']?.['/health']?.['get']).toEqual({
      operationId: 'HealthController.ping',
      responses: {
        200: {
          description: 'Done',
          content: {
            'application/json': {
              schema: { type: 'string', minLength: 1 },
              example: '1s9oiinm1y61175nn',
            },
          },
        },
      },
    });
    expect(doc['components']?.['schemas']?.[ERROR_SCHEMA]).toMatchObject({
      required: ['name', 'message', 'params', 'time'],
    });
    expect(doc['components']?.['schemas']?.['com.test.openapi.Order']).toMatchObject({
      properties: { title: { description: 'What the order is about' } },
    });
  });

  it('[1.1.6] paths are below the context path of the HTTP server', () => {
    MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    const doc = OpenApiProvider.create().attach().document([HealthController]) as Doc;
    expect(Object.keys(doc['paths'] ?? {})).toEqual(['/orders-api/health']);
  });

  it('[1.1.8] an event stream route answers text/event-stream with the schema of one event', () => {
    @HttpApi('/feeds')
    class FeedApi {
      @Get('/orders')
      @EventStream({ id: 'id', event: 'order-changed' })
      @Output(OrderDto)
      orders(): AsyncIterable<OrderDto> {
        return contract();
      }
    }
    @Controller()
    class FeedController extends FeedApi {}
    const doc = OpenApiProvider.create().attach().document([FeedController]) as Doc;
    const get = doc['paths']?.['/feeds/orders']?.['get'];
    const ok = get?.['responses'] as Record<
      string,
      { description: string; content: Record<string, unknown> }
    >;
    expect(Object.keys(ok['200']?.content ?? {})).toEqual(['text/event-stream']);
    expect(ok['200']?.description).toContain('order-changed');
  });

  it('[1.1.7] a class whose answer differs from its request gets a definition of its own', () => {
    const Fallback = definePipe<string>({
      fqn: 'com.test.openapi.Fallback',
      mode: 'beforeCast',
      transform: (value, fallback) => value ?? fallback,
      properties: {
        'json-schema': (fallback, ctx) =>
          ctx.direction === 'input' ? { default: fallback } : undefined,
      },
    });
    @Fqn('com.test.openapi.Note')
    class NoteDto {
      @Field('text') text!: string;
      @Field('text') @Fallback('en') language!: string;
    }
    @Fqn('com.test.openapi.Label')
    class LabelDto {
      @Field('text') name!: string;
    }
    @Fqn('com.test.openapi.Wrap')
    class WrapDto {
      @Field(NoteDto) note!: NoteDto;
      @Field(LabelDto) label!: LabelDto;
    }
    @HttpApi('/notes')
    class NoteApi {
      @Post()
      @Input(WrapDto)
      @Output(WrapDto)
      save(input: WrapDto): Promise<WrapDto> {
        return contract(input);
      }
    }
    @Controller()
    class NoteController extends NoteApi {}
    const doc = OpenApiProvider.create().attach().document([NoteController]) as Doc;
    const schemas = doc['components']?.['schemas'] ?? {};
    const ref = (name: string): { $ref: string } => ({ $ref: `#/components/schemas/${name}` });
    const note = 'com.test.openapi.Note';
    // The default makes the field optional in the request and always there in the answer.
    expect(schemas[note]).toMatchObject({ required: ['text'] });
    expect(schemas[note + RESPONSE_SUFFIX]).toMatchObject({ required: ['text', 'language'] });
    // The same on both sides: one definition; an answer only (the body of a request is written
    // inline): the plain name.
    expect(Object.keys(schemas).sort()).toEqual(
      [
        'com.test.openapi.Label',
        note,
        note + RESPONSE_SUFFIX,
        'com.test.openapi.Wrap',
        ERROR_SCHEMA,
      ].sort(),
    );
    expect(schemas['com.test.openapi.Wrap']?.['properties']).toEqual({
      note: ref(note + RESPONSE_SUFFIX),
      label: ref('com.test.openapi.Label'),
    });
    const post = doc['paths']?.['/notes']?.['post'] as Record<string, Record<string, unknown>>;
    expect(post['responses']?.['201']).toMatchObject({
      content: { 'application/json': { schema: ref('com.test.openapi.Wrap') } },
    });
    expect(post['requestBody']).toMatchObject({
      content: { 'application/json': { schema: { properties: { note: ref(note) } } } },
    });
  });

  it('[1.1.9] parameters, bodies and answers carry a sample; .openapi({ samples: false }) none', () => {
    const paths = document()['paths'] ?? {};
    const one = paths['/orders/{orderId}']?.['get'] ?? {};
    const [orderId] = one['parameters'] as Record<string, unknown>[];
    expect(Number.isInteger(orderId?.['example'])).toBe(true);
    const exampleOf = (part: unknown): Record<string, unknown> =>
      (part as { content: Record<string, { example: Record<string, unknown> }> }).content[
        'application/json'
      ]?.example ?? {};
    const order = exampleOf((one['responses'] as Record<string, unknown>)['200']);
    expect([typeof order['id'], typeof order['title']]).toEqual(['number', 'string']);
    const body = exampleOf(paths['/orders']?.['post']?.['requestBody']);
    expect([typeof body['title'], typeof body['note']]).toEqual(['string', 'string']);
    // The same in every build.
    provider.$testClear('api-doc');
    expect(document()['paths']).toEqual(paths);
    provider.$testClear('api-doc');
    const avatar = paths['/orders/{orderId}/avatar']?.['post'] ?? {};
    expect(JSON.stringify(avatar['requestBody'])).not.toContain('example');
    const plain = OpenApiProvider.create()
      .openapi({ samples: false })
      .attach()
      .document([OrderController]);
    expect(JSON.stringify(plain)).not.toContain('"example"');
  });

  it('[1.1.10] an object example of the input class gives its parameters and body fields', () => {
    @Example({ token: 'k-1', title: 'Spring sale', unknown: 1 })
    class SaleDto {
      @Header('Sale-Token') @Field('text') token!: string;
      @Field('text') title!: string;
      @Field('integer') count!: number;
    }
    @HttpApi('/sales')
    class SaleApi {
      @Post()
      @Input(SaleDto)
      create(input: SaleDto): Promise<void> {
        return contract(input);
      }
    }
    @Controller()
    class SaleController extends SaleApi {}
    const doc = OpenApiProvider.create().attach().document([SaleController]) as Doc;
    const post = doc['paths']?.['/sales']?.['post'] ?? {};
    const [token] = post['parameters'] as Record<string, unknown>[];
    expect(token?.['example']).toBe('k-1');
    const body = (
      post['requestBody'] as { content: Record<string, { example: Record<string, unknown> }> }
    ).content['application/json']?.example;
    expect(body?.['title']).toBe('Spring sale');
    expect(typeof body?.['count']).toBe('number');
    expect(body).not.toHaveProperty('unknown');
    expect(body).not.toHaveProperty('token');
  });

  it('[1.1.11] the versions of one method and path are one operation, a media type per version', () => {
    class TicketV2Dto {
      @Field('integer') id!: number;
      @Field('text') name!: string;
    }
    class NewTicketDto {
      @Field('text') title!: string;
    }
    class TicketQuery {
      @Field('text | undefined') kind?: string;
    }
    @HttpApi('/tickets')
    class TicketApi {
      @Post()
      @Input(NewTicketDto)
      @Output(OrderDto)
      create(input: NewTicketDto): Promise<OrderDto> {
        return contract(input);
      }

      @Post()
      @Version(2)
      @Input(NewTicketDto)
      @Output(TicketV2Dto)
      @Deprecated()
      createV2(input: NewTicketDto): Promise<TicketV2Dto> {
        return contract(input);
      }

      @Get()
      @Version(2)
      @Input(TicketQuery)
      @Output(TicketV2Dto)
      list(input: TicketQuery): Promise<TicketV2Dto> {
        return contract(input);
      }

      @Get('/one')
      @Output(OrderDto)
      one(): Promise<OrderDto> {
        return contract();
      }
    }
    @Controller()
    class TicketController extends TicketApi {}
    const doc = OpenApiProvider.create().attach().document([TicketController]) as Doc;
    type Operation = Record<string, unknown> & {
      requestBody?: { content: Record<string, unknown> };
      responses: Record<string, { description: string; content?: Record<string, unknown> }>;
    };
    const post = doc['paths']?.['/tickets']?.['post'] as Operation;
    expect(Object.keys(post.requestBody?.content ?? {})).toEqual([
      'application/json',
      'application/json; version=2',
    ]);
    expect(Object.keys(post.responses['201']?.content ?? {})).toEqual([
      'application/json',
      'application/json; version=2',
    ]);
    expect(post.responses['406']?.description).toBe('UnacceptableVersionError');
    expect(post.responses['415']?.description).toBe('UnsupportedVersionError');
    expect(post['operationId']).toBe('TicketController.createV2');
    expect(post['x-leyyo-versions']).toEqual([
      { version: 1, operationId: 'TicketController.create' },
      { version: 2, operationId: 'TicketController.createV2', deprecated: true },
    ]);
    // A route of version 2 alone still names it; a client without a version gets 406.
    const list = doc['paths']?.['/tickets']?.['get'] as Operation;
    expect(Object.keys(list.responses['200']?.content ?? {})).toEqual([
      'application/json; version=2',
    ]);
    expect(list.responses['406']).toBeDefined();
    expect(list.responses['415']).toBeUndefined();
    // A route of version 1 alone is as before versioning.
    const one = doc['paths']?.['/tickets/one']?.['get'] as Operation;
    expect(Object.keys(one.responses['200']?.content ?? {})).toEqual(['application/json']);
    expect(one).not.toHaveProperty('x-leyyo-versions');
    expect(one.responses['406']).toBeUndefined();
  });
});

describe('[1.2] serving', () => {
  it('[1.2.1] the host serves a document with a path through the HTTP server', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    OpenApiProvider.create().doc({ path: '/openapi.json' }).attach();
    const lifecycle = new Lifecycle({
      container: new Container({ classes: [HttpServerHost, OpenApiHost] }),
      registry: new Registry(),
    });
    await lifecycle.start();
    const reply = await memory.inject({ method: 'GET', path: '/orders-api/openapi.json' });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      openapi: OPENAPI_VERSION,
      paths: { '/orders-api/health': {} },
    });
    expect(await memory.inject({ method: 'GET', path: '/orders-api/openapi.json' })).toEqual(reply);
    await lifecycle.stop();
  });

  it('[1.2.2] a document with a path needs an HTTP server; one with path: false needs nothing', () => {
    const host = new OpenApiHost();
    OpenApiProvider.create('plain').doc({ path: false }).attach();
    host.serve();
    OpenApiProvider.create().doc({ path: '/openapi.json' }).attach();
    let error: unknown;
    try {
      host.serve();
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(DeveloperError);
    expect((error as DeveloperError).code).toBe('leyyo.doc.no-server');
  });

  it('[1.2.3] without a path the document is served at /infra/openapi.json', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    const doc = OpenApiProvider.create().attach();
    expect(doc.path).toBe(OPENAPI_DEFAULT_PATH);
    const lifecycle = new Lifecycle({
      container: new Container({ classes: [HttpServerHost, OpenApiHost] }),
      registry: new Registry(),
    });
    await lifecycle.start();
    const reply = await memory.inject({ method: 'GET', path: '/orders-api/infra/openapi.json' });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ openapi: OPENAPI_VERSION });
    await lifecycle.stop();
  });
});

describe('[1.3] package', () => {
  it('[1.3.1] sets its key on globalThis under the shared symbol', () => {
    expect((globalThis as Record<symbol, unknown>)[Symbol.for('@leyyo/doc-openapi/registry')]).toBe(
      true,
    );
    expect(packageGuard.has('@leyyo/doc-openapi')).toBe(true);
  });

  it('[1.3.2] importing it again throws the duplicate error with its name', async () => {
    vi.resetModules();
    for (const name of ['@leyyo/core', '@leyyo/common-http', '@leyyo/server', '@leyyo/doc']) {
      packageGuard.$testReset(name);
    }
    const error = await import('@leyyo/doc-openapi').then(
      () => undefined,
      (e: unknown) => e,
    );
    expect((error as DeveloperError).code).toBe('leyyo.core.package.duplicate');
    expect((error as DeveloperError).params['packageName']).toBe('@leyyo/doc-openapi');
  });
});

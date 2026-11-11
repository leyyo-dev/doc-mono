import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BaseError,
  Container,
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
import { Deprecated, Description, Summary, Tag } from '@leyyo/doc';
import { ERROR_SCHEMA, OPENAPI_VERSION, OpenApiHost, OpenApiProvider } from '@leyyo/doc-openapi';
import {
  contract,
  Delete,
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
    expect(answer).toEqual({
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
          content: { 'application/json': { schema: { type: 'string', minLength: 1 } } },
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

  it('[1.2.2] a document with a path needs an HTTP server; one without a path needs nothing', () => {
    const host = new OpenApiHost();
    OpenApiProvider.create('plain').attach();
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

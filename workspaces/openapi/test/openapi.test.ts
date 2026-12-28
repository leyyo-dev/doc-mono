import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, onTestFinished, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import type { AnyClass, DeveloperError } from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import {
  BaseError,
  CALL_REQUEST,
  catalog,
  config,
  defineCheck,
  Email,
  Exclude,
  definePipe,
  ErrorDef,
  Field,
  Fqn,
  generic,
  literalType,
  Input,
  intersectionType,
  Lazy,
  lazyRecords,
  logger,
  Output,
  packageAssets,
  packageGuard,
  pipeline,
  provider,
  registry,
  UnauthorizedError,
  defineNamespace,
  Deprecated as CoreDeprecated,
  testResets,
  toNode,
  typeRecords,
  securityDocs,
} from '@leyyo/core';
import {
  apiDocAttachWatch,
  apiDocServing,
  Description,
  Example,
  leyyoKeyword,
  Summary,
  Tag,
} from '@leyyo/doc';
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
  httpListFilter,
  PageQuery,
  Patch,
  Path,
  Post,
  RouteDoc,
  Status,
  Throws,
  Upload,
  Version,
  type HttpFile,
} from '@leyyo/common-http';
import {
  answerLinks,
  Controller,
  HTTP_REQUEST,
  httpServer,
  HttpServerHost,
  MemoryHttpProvider,
} from '@leyyo/server';
import { MaxLength, RequiresAny } from '@leyyo/rule-validator';
import { startLifecycle } from '../../../test/support.ts';

/** The FQN prefix of the errors of this test file. */
const FQN = defineNamespace('com.test.openapi');

/** An application check of every HTTP call: a bearer token, read from the caller's request. */
const bearerDef = defineCheck({
  fqn: 'com.test.openapi.Bearer',
  contexts: ['http'],
  tags: ['security'],
  failure: UnauthorizedError,
});
bearerDef.setCallback(
  (ctx) =>
    ctx.find(CALL_REQUEST)?.headers['authorization'] === 'Bearer docs' &&
    ctx.find(HTTP_REQUEST) !== undefined,
);

@ErrorDef(FQN, { status: 409, message: 'Order is locked' })
class OrderLockedError extends BaseError {}

@ErrorDef(FQN, { status: 409, message: 'Order is gone' })
class OrderGoneError extends BaseError {}

@Fqn('com.test.openapi.Order')
class OrderDto {
  @Field('leyyo.core.Integer')
  id!: number;
  @Description('What the order is about')
  @Field('leyyo.core.PlainText')
  title!: string;
}

class OrderIdDto {
  @Path()
  @Field('leyyo.core.Integer')
  orderId!: number;
}

class NewOrderDto {
  @Field('leyyo.core.PlainText')
  title!: string;
  @Field('leyyo.core.PlainText | undefined')
  note?: string;
  @Header('Accept-Language')
  @Field('leyyo.core.PlainText | undefined')
  language?: string;
}

class OrderQuery extends PageQuery {
  @Field('leyyo.core.PlainText | undefined')
  title?: string;
}

class AvatarDto {
  @Path()
  @Field('leyyo.core.Integer')
  orderId!: number;
  @Field('leyyo.core.PlainText')
  caption!: string;
  @Upload({ types: ['image/png'] })
  @Field('leyyo.http.HttpFile')
  image!: HttpFile;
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
  @CoreDeprecated({ since: '2.4', removeIn: '3.0', use: 'archive' })
  @Input(OrderIdDto)
  @Output('undefined')
  remove(input: OrderIdDto): Promise<void> {
    return contract(input);
  }

  @Post('/:orderId/avatar')
  @Status(202)
  @Input(AvatarDto)
  @Output('undefined')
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
  @Output('leyyo.core.PlainText')
  ping(): string {
    return 'ok';
  }
}

/** A schema or media object of the document. */
type JsonSchemaLike = Record<string, unknown>;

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

/** The properties of the JSON body of `POST {path}` whose input is `dto`, without samples. */
function bodyPropertiesOf(path: string, dto: AnyClass): unknown {
  @HttpApi(path)
  class BodyApi {
    @Post()
    @Input(dto)
    @Output('undefined')
    create(input: unknown): Promise<void> {
      return contract(input);
    }
  }
  @Controller()
  class BodyController extends BodyApi {}
  const doc = OpenApiProvider.create()
    .openapi({ samples: false })
    .attach()
    .document([BodyController]) as Doc;
  const body = doc['paths']?.[path]?.['post']?.['requestBody'] as {
    content: Record<string, { schema: JsonSchemaLike }>;
  };
  return componentOf(doc, body.content['application/json']?.schema)?.['properties'];
}

/** The component a `$ref` names (a body made of a whole class is one, doc-132). */
function componentOf(doc: Doc, schema: JsonSchemaLike | undefined): JsonSchemaLike | undefined {
  const ref = schema?.['$ref'];
  if (typeof ref !== 'string') {
    return undefined;
  }
  const schemas = doc['components']?.['schemas'] as Record<string, JsonSchemaLike> | undefined;
  return schemas?.[ref.slice(ref.lastIndexOf('/') + 1)];
}

afterEach(() => {
  apiDocAttachWatch.$testReset();
  answerLinks.$testReset();
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
});

@Fqn('com.test.openapi.Login')
class LoginDto {
  @Field('leyyo.core.PlainText')
  user!: string;
  @Field('leyyo.core.PlainText')
  @Exclude()
  password!: string;
}

@HttpApi('/logins')
class LoginApi {
  @Post()
  @Input(LoginDto)
  @Output(LoginDto)
  create(input: LoginDto): Promise<LoginDto> {
    return contract(input);
  }
}

@Controller()
class LoginController extends LoginApi {}

describe('document', () => {
  test('[doc-t117] a write-only field is in the request body, never in the answer or its sample', () => {
    const doc = OpenApiProvider.create().attach().document([LoginController]) as Doc;
    const post = doc['paths']?.['/logins']?.['post'];
    assert.ok(post !== undefined);
    const request = (post['requestBody'] as { content: Record<string, { schema: JsonSchemaLike }> })
      .content['application/json'];
    // The whole class is the body: its component, the request side (doc-132).
    testMatch.like(componentOf(doc, request?.schema), {
      properties: { password: { writeOnly: true } },
      required: ['user', 'password'],
    });
    const answer = (
      post['responses'] as Record<string, { content: Record<string, JsonSchemaLike> }>
    )['201']?.content['application/json'];
    assert.ok(answer !== undefined);
    assert.ok(!('password' in (answer['example'] as object)));
    const schemas = doc['components']?.['schemas'] as Record<string, JsonSchemaLike>;
    const ref = String((answer['schema'] as JsonSchemaLike)['$ref']);
    const def = schemas[ref.slice(ref.lastIndexOf('/') + 1)];
    testMatch.same(def?.['required'], ['user']);
    testMatch.same(Object.keys(def?.['properties'] as object), ['user']);
  });

  test('[doc-t82] the document has the info of .doc(...) and the parts of .openapi(...)', () => {
    const doc = document();
    testMatch.like(doc, {
      openapi: OPENAPI_VERSION,
      info: {
        title: 'Orders',
        version: '1.2.3',
        description: 'The orders',
        contact: { name: 'Team' },
      },
      servers: [{ url: 'https://api.example.com' }],
      tags: [{ name: 'orders' }],
      externalDocs: { url: 'https://example.com' },
      components: { securitySchemes: { bearer: { type: 'http' } } },
    });
    // The requirements are written to each operation (doc-t133), never to the document.
    assert.ok(!('security' in doc));
    testMatch.same(Object.keys(doc['paths'] ?? {}), [
      '/orders/{orderId}',
      '/orders',
      '/orders/{orderId}/avatar',
      '/health',
    ]);
  });

  test('[doc-t83] parameters come from the path, the query and the headers; DTOs are references', () => {
    const paths = document()['paths'] ?? {};
    testMatch.like(paths['/orders/{orderId}']?.['get'], {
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
    testMatch.same(
      (list['parameters'] as { name: string; in: string }[]).map((p) => [p.name, p.in]),
      [
        ['limit', 'query'],
        ['offset', 'query'],
        ['title', 'query'],
      ],
    );
  });

  test('[doc-t253] limit and offset of a list are optional in the document, with the defaults the route uses (nvl-1031)', () => {
    const list = document()['paths']?.['/orders']?.['get'] ?? {};
    const paging = (list['parameters'] as Record<string, unknown>[])
      .filter((p) => p['name'] === 'limit' || p['name'] === 'offset')
      .map((p) => [p['name'], p['required'], (p['schema'] as Record<string, unknown>)['default']]);
    testMatch.same(paging, [
      ['limit', false, 20],
      ['offset', false, 0],
    ]);
  });

  test('[doc-t84] a list answers with items and pagination, without paging headers', () => {
    const doc = document();
    const answer = (
      doc['paths']?.['/orders']?.['get']?.['responses'] as Record<string, Record<string, unknown>>
    )['200'];
    const list = (answer?.['content'] as Record<string, Record<string, unknown>>)[
      'application/json'
    ]?.['example'];
    // `actions` is the optional list-level field of HttpList, given only when the call asks for it.
    testMatch.same(Object.keys(list as object), ['items', 'pagination', 'actions']);
    // The paging is in the body only: the answer describes no headers.
    assert.equal(answer?.['headers'], undefined);
    testMatch.like(answer, {
      description: 'A page of records',
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/leyyo.http.HttpList_com.test.openapi.Order' },
        },
      },
    });
    const schemas = doc['components']?.['schemas'] ?? {};
    testMatch.like(schemas['leyyo.http.HttpList_com.test.openapi.Order'], {
      type: 'object',
      properties: {
        items: { type: 'array', items: { $ref: '#/components/schemas/com.test.openapi.Order' } },
        pagination: { $ref: '#/components/schemas/leyyo.http.HttpPagination' },
      },
      required: ['items', 'pagination'],
    });
    testMatch.like(schemas['leyyo.http.HttpPagination'], {
      properties: { limit: {}, offset: {}, total: {}, more: {} },
    });
  });

  test('[doc-t85] the body holds the body fields; uploads make it a multipart form', () => {
    const paths = document()['paths'] ?? {};
    testMatch.like(paths['/orders']?.['post'], {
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
    testMatch.like(paths['/orders/{orderId}/avatar']?.['post'], {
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

  test('[doc-t86] deprecated routes, answers without a body and the error schema', () => {
    const doc = document();
    testMatch.like(doc['paths']?.['/orders/{orderId}']?.['delete'], {
      deprecated: true,
      responses: { 204: { description: 'Done' } },
    });
    testMatch.same(doc['paths']?.['/health']?.['get'], {
      operationId: 'HealthController.ping',
      security: [{ bearer: [] }],
      responses: {
        200: {
          description: 'OK',
          content: {
            'application/json': {
              schema: { type: 'string', minLength: 1 },
              example: '1s9oiinm1y61175nn',
            },
          },
        },
      },
    });
    testMatch.like(doc['components']?.['schemas']?.[ERROR_SCHEMA], {
      required: ['name', 'message', 'params', 'time'],
    });
    testMatch.like(doc['components']?.['schemas']?.['com.test.openapi.Order'], {
      properties: { title: { description: 'What the order is about' } },
    });
  });

  test('[doc-t231] without security options the schemes and requirements come from the security of the application', () => {
    securityDocs.use({
      schemes: () => ({
        jwt: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        'api-key': { type: 'apiKey', in: 'header', name: 'Api-Key' },
      }),
      // basic is accepted but not described: it is left out.
      schemesOf: (cls) => (cls === HealthController ? ['jwt', 'basic', 'api-key'] : undefined),
    });
    onTestFinished(() => {
      securityDocs.$testReset();
    });
    const doc = OpenApiProvider.create()
      .openapi({ samples: false })
      .attach()
      .document([OrderController, HealthController]) as Doc;
    testMatch.same(doc['components']?.['securitySchemes'], {
      jwt: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'api-key': { type: 'apiKey', in: 'header', name: 'Api-Key' },
    });
    testMatch.same(doc['paths']?.['/health']?.['get']?.['security'], [
      { jwt: [] },
      { 'api-key': [] },
    ]);
    assert.equal(doc['paths']?.['/orders']?.['get']?.['security'], undefined);
  });

  test('[doc-t87] paths are below the context path of the HTTP server', () => {
    MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    const doc = OpenApiProvider.create().attach().document([HealthController]) as Doc;
    testMatch.same(Object.keys(doc['paths'] ?? {}), ['/orders-api/health']);
  });

  test('[doc-t88] an event stream route answers text/event-stream with the schema of one event', () => {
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
    testMatch.same(Object.keys(ok['200']?.content ?? {}), ['text/event-stream']);
    assert.ok(ok['200']?.description.includes('order-changed'));
  });

  test('[doc-t89] a class whose answer differs from its request gets a definition of its own', () => {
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
      @Field('leyyo.core.PlainText')
      text!: string;
      @Field('leyyo.core.PlainText')
      @Fallback('en')
      language!: string;
    }
    @Fqn('com.test.openapi.Label')
    class LabelDto {
      @Field('leyyo.core.PlainText')
      name!: string;
    }
    @Fqn('com.test.openapi.Wrap')
    class WrapDto {
      @Field(NoteDto)
      note!: NoteDto;
      @Field(LabelDto)
      label!: LabelDto;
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
    testMatch.like(schemas[note], { required: ['text'] });
    testMatch.like(schemas[note + RESPONSE_SUFFIX], { required: ['text', 'language'] });
    // The same on both sides: one definition; else the request keeps the plain name. The body
    // is the whole class, so it is a component too (doc-132).
    const wrap = 'com.test.openapi.Wrap';
    testMatch.same(
      Object.keys(schemas).sort(),
      [
        'com.test.openapi.Label',
        note,
        note + RESPONSE_SUFFIX,
        wrap,
        wrap + RESPONSE_SUFFIX,
        ERROR_SCHEMA,
        'leyyo.core.ValidationError',
      ].sort(),
    );
    testMatch.same(schemas[wrap + RESPONSE_SUFFIX]?.['properties'], {
      note: ref(note + RESPONSE_SUFFIX),
      label: ref('com.test.openapi.Label'),
    });
    testMatch.same(schemas[wrap]?.['properties'], {
      note: ref(note),
      label: ref('com.test.openapi.Label'),
    });
    const post = doc['paths']?.['/notes']?.['post'] as Record<string, Record<string, unknown>>;
    testMatch.like(post['responses']?.['201'], {
      content: { 'application/json': { schema: ref(wrap + RESPONSE_SUFFIX) } },
    });
    testMatch.like(post['requestBody'], {
      content: { 'application/json': { schema: ref(wrap) } },
    });
  });

  test('[doc-t90] parameters, bodies and answers carry a sample; .openapi({ samples: false }) none', () => {
    const paths = document()['paths'] ?? {};
    const one = paths['/orders/{orderId}']?.['get'] ?? {};
    const [orderId] = one['parameters'] as Record<string, unknown>[];
    assert.equal(Number.isInteger(orderId?.['example']), true);
    const exampleOf = (part: unknown): Record<string, unknown> =>
      (part as { content: Record<string, { example: Record<string, unknown> }> }).content[
        'application/json'
      ]?.example ?? {};
    const order = exampleOf((one['responses'] as Record<string, unknown>)['200']);
    testMatch.same([typeof order['id'], typeof order['title']], ['number', 'string']);
    const body = exampleOf(paths['/orders']?.['post']?.['requestBody']);
    testMatch.same([typeof body['title'], typeof body['note']], ['string', 'string']);
    // The same in every build.
    provider.$testClear('api-doc');
    testMatch.same(document()['paths'], paths);
    provider.$testClear('api-doc');
    const avatar = paths['/orders/{orderId}/avatar']?.['post'] ?? {};
    assert.ok(!JSON.stringify(avatar['requestBody']).includes('example'));
    const plain = OpenApiProvider.create()
      .openapi({ samples: false })
      .attach()
      .document([OrderController]);
    assert.ok(!JSON.stringify(plain).includes('"example"'));
  });

  test('[doc-t91] an object example of the input class gives its parameters and body fields', () => {
    @Example({ token: 'k-1', title: 'Spring sale', unknown: 1 })
    class SaleDto {
      @Header('Sale-Token')
      @Field('leyyo.core.PlainText')
      token!: string;
      @Field('leyyo.core.PlainText')
      title!: string;
      @Field('leyyo.core.Integer')
      count!: number;
    }
    @HttpApi('/sales')
    class SaleApi {
      @Post()
      @Input(SaleDto)
      @Output('undefined')
      create(input: SaleDto): Promise<void> {
        return contract(input);
      }
    }
    @Controller()
    class SaleController extends SaleApi {}
    const doc = OpenApiProvider.create().attach().document([SaleController]) as Doc;
    const post = doc['paths']?.['/sales']?.['post'] ?? {};
    const [token] = post['parameters'] as Record<string, unknown>[];
    assert.equal(token?.['example'], 'k-1');
    const body = (
      post['requestBody'] as { content: Record<string, { example: Record<string, unknown> }> }
    ).content['application/json']?.example;
    assert.equal(body?.['title'], 'Spring sale');
    assert.equal(typeof body['count'], 'number');
    assert.ok(!('unknown' in body));
    assert.ok(!('token' in body));
  });

  test('[doc-t261] the body example of a filter request of httpListFilter.requestOf is one its route takes; an @Example of its own wins (nvl-1031)', () => {
    const CustomerFilter = httpListFilter.requestOf('doctest.CustomerFilter', {
      points: { type: 'number' },
      name: { type: 'text' },
    });
    @Example({ where: [{ name: 'name', op: 'eq', values: ['Ada'] }] })
    class OwnFilter extends httpListFilter.requestOf('doctest.OwnFilter', {
      name: { type: 'text' },
    }) {}
    @HttpApi('/customers')
    class CustomerApi {
      @Post('/filter')
      @Input(CustomerFilter)
      @Output('undefined')
      filter(input: InstanceType<typeof CustomerFilter>): Promise<void> {
        return contract(input);
      }
      @Post('/own')
      @Input(OwnFilter)
      @Output('undefined')
      own(input: OwnFilter): Promise<void> {
        return contract(input);
      }
    }
    @Controller()
    class CustomerController extends CustomerApi {}
    const doc = OpenApiProvider.create().attach().document([CustomerController]) as Doc;
    const bodyOf = (path: string): Record<string, unknown> | undefined =>
      (
        doc['paths']?.[path]?.['post']?.['requestBody'] as {
          content: Record<string, { example: Record<string, unknown> }>;
        }
      ).content['application/json']?.example;
    // The fields the example leaves out (the free text of `query`) are filled by the samples.
    testMatch.like(bodyOf('/customers/filter'), {
      where: [{ name: 'points', op: 'gte', values: [1] }],
      orderBy: [{ name: 'points', direction: 'asc' }],
    });
    assert.deepEqual(bodyOf('/customers/own')?.['where'], [
      { name: 'name', op: 'eq', values: ['Ada'] },
    ]);
  });

  test('[doc-t92] the versions of one method and path are one operation, a media type per version', () => {
    class TicketV2Dto {
      @Field('leyyo.core.Integer')
      id!: number;
      @Field('leyyo.core.PlainText')
      name!: string;
    }
    class NewTicketDto {
      @Field('leyyo.core.PlainText')
      title!: string;
    }
    class TicketQuery {
      @Field('leyyo.core.PlainText | undefined')
      kind?: string;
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
      @CoreDeprecated({ since: '2.4', removeIn: '3.0' })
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
    testMatch.same(Object.keys(post.requestBody?.content ?? {}), [
      'application/json',
      'application/json; version=2',
    ]);
    testMatch.same(Object.keys(post.responses['201']?.content ?? {}), [
      'application/json',
      'application/json; version=2',
    ]);
    assert.equal(post.responses['406']?.description, 'UnacceptableVersionError');
    assert.equal(post.responses['415']?.description, 'UnsupportedVersionError');
    assert.equal(post['operationId'], 'TicketController.createV2');
    testMatch.same(leyyoKeyword.of(post)['versions'], [
      { version: 1, operationId: 'TicketController.create' },
      { version: 2, operationId: 'TicketController.createV2', deprecated: true },
    ]);
    // A route of version 2 alone still names it; a client without a version gets 406.
    const list = doc['paths']?.['/tickets']?.['get'] as Operation;
    testMatch.same(Object.keys(list.responses['200']?.content ?? {}), [
      'application/json; version=2',
    ]);
    assert.notEqual(list.responses['406'], undefined);
    assert.equal(list.responses['415'], undefined);
    // A route of version 1 alone is as before versioning.
    const one = doc['paths']?.['/tickets/one']?.['get'] as Operation;
    testMatch.same(Object.keys(one.responses['200']?.content ?? {}), ['application/json']);
    assert.ok(!('versions' in leyyoKeyword.of(one)));
    assert.equal(one.responses['406'], undefined);
  });

  test('[doc-t227] a body made of part of a class is written in place with the class rules (doc-8, doc-132)', () => {
    @Fqn('com.test.openapi.ContactChange')
    @RequiresAny(['email', 'phone'])
    class ContactChangeDto {
      @Path()
      @Field('leyyo.core.PlainText')
      id!: string;
      @Field('leyyo.core.PlainText | undefined')
      email?: string;
      @Field('leyyo.core.PlainText | undefined')
      phone?: string;
    }
    @Fqn('com.test.openapi.ContactCreate')
    @RequiresAny(['email', 'phone'])
    class ContactCreateDto {
      @Field('leyyo.core.PlainText | undefined')
      email?: string;
      @Field('leyyo.core.PlainText | undefined')
      phone?: string;
    }
    @HttpApi('/contacts')
    class ContactApi {
      @Post()
      @Input(ContactCreateDto)
      @Output('undefined')
      create(input: ContactCreateDto): Promise<void> {
        return contract(input);
      }
      @Post('/:id')
      @Input(ContactChangeDto)
      @Output('undefined')
      change(input: ContactChangeDto): Promise<void> {
        return contract(input);
      }
    }
    @Controller()
    class ContactController extends ContactApi {}
    const doc = OpenApiProvider.create()
      .openapi({ samples: false })
      .attach()
      .document([ContactController]) as Doc;
    const bodyOf = (path: string): JsonSchemaLike | undefined =>
      (
        doc['paths']?.[path]?.['post']?.['requestBody'] as {
          content: Record<string, { schema: JsonSchemaLike }>;
        }
      ).content['application/json']?.schema;
    const anyOf = [{ required: ['email'] }, { required: ['phone'] }];
    // The whole class: its component, with the rule.
    testMatch.same(bodyOf('/contacts'), {
      $ref: '#/components/schemas/com.test.openapi.ContactCreate',
    });
    testMatch.like(componentOf(doc, bodyOf('/contacts')), { allOf: [{ anyOf }] });
    // The id in the path: the body in place, with the rule too.
    testMatch.like(bodyOf('/contacts/{id}'), {
      type: 'object',
      properties: { email: { type: 'string' }, phone: { type: 'string' } },
      allOf: [{ anyOf }],
    });
    testMatch.same(Object.keys(bodyOf('/contacts/{id}')?.['properties'] as object), [
      'email',
      'phone',
    ]);
  });

  test('[doc-t228] an input typed by an expression has its path parameters, its body or query and 422 (doc-173)', () => {
    @Fqn('com.test.openapi.Item')
    class ItemDto {
      @Field('leyyo.core.PlainText')
      name!: string;
      @Field('leyyo.core.Integer')
      size!: number;
    }
    @Fqn('com.test.openapi.ItemId')
    class ItemIdDto {
      @Field('leyyo.core.PlainText')
      id!: string;
    }
    @HttpApi('/items')
    class ItemApi {
      @Post('/:id')
      @Input(intersectionType(generic('Partial', ItemDto), toNode(ItemIdDto)))
      @Output('undefined')
      change(input: unknown): Promise<void> {
        return contract(input);
      }
      @Get('/search')
      @Input(generic('Partial', ItemDto))
      @Output('undefined')
      search(input: unknown): Promise<void> {
        return contract(input);
      }
    }
    @Controller()
    class ItemController extends ItemApi {}
    const doc = OpenApiProvider.create()
      .openapi({ samples: false })
      .attach()
      .document([ItemController]) as Doc;
    const change = doc['paths']?.['/items/{id}']?.['post'] ?? {};
    testMatch.like(change['parameters'], [{ name: 'id', in: 'path', required: true }]);
    const body = change['requestBody'] as { required: boolean; content: Record<string, unknown> };
    assert.equal(body.required, true);
    const schema = (body.content['application/json'] as { schema: JsonSchemaLike }).schema;
    assert.ok(Array.isArray(schema['allOf']), JSON.stringify(schema));
    assert.ok('422' in (change['responses'] as object));
    const search = doc['paths']?.['/items/search']?.['get'] ?? {};
    testMatch.like(search['parameters'], [
      { name: 'query', in: 'query', style: 'form', explode: true },
    ]);
    assert.equal(search['requestBody'], undefined);
    assert.ok('422' in (search['responses'] as object));
  });

  test('[doc-t257] a utility type in an expression is written with the fields of the class it makes', () => {
    @Fqn('com.test.openapi.Bike')
    class BikeDto {
      @Field('leyyo.core.PlainText')
      name!: string;
      @Field('leyyo.core.Integer')
      gears!: number;
    }
    @HttpApi('/bikes')
    class BikeApi {
      @Post('/:id')
      @Input(generic('Partial', BikeDto))
      @Output('undefined')
      change(input: unknown): Promise<void> {
        return contract(input);
      }
      @Post('/picked')
      @Input(generic('Required', generic('Pick', BikeDto, literalType('gears'))))
      @Output('undefined')
      pick(input: unknown): Promise<void> {
        return contract(input);
      }
    }
    @Controller()
    class BikeController extends BikeApi {}
    const doc = OpenApiProvider.create()
      .openapi({ samples: false })
      .attach()
      .document([BikeController]) as Doc;
    const schemaOf = (path: string): Record<string, unknown> => {
      const body = doc['paths']?.[path]?.['post']?.['requestBody'] as {
        content: Record<string, { schema: { $ref: string } }>;
      };
      const name = body.content['application/json']?.schema.$ref.split('/').at(-1) ?? '';
      const { schemas } = doc['components'] as unknown as {
        schemas: Record<string, Record<string, unknown>>;
      };
      return schemas[name] ?? {};
    };
    const partial = schemaOf('/bikes/{id}');
    testMatch.same(Object.keys(partial['properties'] as object), ['name', 'gears']);
    assert.equal(partial['required'], undefined);
    const picked = schemaOf('/bikes/picked');
    testMatch.same(Object.keys(picked['properties'] as object), ['gears']);
    testMatch.same(picked['required'], ['gears']);
  });

  test('[doc-t93] a format type gives its format and its canonical pipe, its validator alone the format (site validators)', () => {
    // leyyo-sample-start: doc#1
    class PersonDto {
      @Field('leyyo.core.Email')
      email!: string;
      @Field('string')
      @Email()
      emailAsSent!: string;
    }
    // leyyo-sample-end
    const properties = bodyPropertiesOf('/people', PersonDto);
    const expected =
      // leyyo-sample-start: doc#2
      `{
  "email": {
    "type": "string",
    "format": "email",
    "x-leyyo": {
      "pipes": [
        {
          "pipe": "leyyo.core.ToEmail",
          "mode": "beforeValidate"
        }
      ]
    }
  },
  "emailAsSent": {
    "type": "string",
    "format": "email"
  }
}`;
    // leyyo-sample-end
    assert.equal(JSON.stringify(properties, null, 2), expected);
  });

  test('[doc-t94] a validator of a rule package gives its keyword to the body field (site validators)', () => {
    class BikeModelDto {
      @Field('string')
      @MaxLength(200)
      name!: string;
    }
    const properties = bodyPropertiesOf('/bike-models', BikeModelDto);
    const expected =
      // leyyo-sample-start: doc#3
      `{
  "name": {
    "type": "string",
    "maxLength": 200
  }
}`;
    // leyyo-sample-end
    assert.equal(JSON.stringify(properties, null, 2), expected);
  });

  test('[doc-t95] an answer with a body is described by its status, Done only an answer without one', () => {
    const paths = document()['paths'] ?? {};
    const descriptionsOf = (path: string, method: string): Record<string, unknown> =>
      Object.fromEntries(
        Object.entries(
          (paths[path]?.[method] as { responses: Record<string, { description: string }> })
            .responses,
        )
          .filter(([status]) => status.startsWith('2'))
          .map(([status, answer]) => [status, answer.description]),
      );
    testMatch.same(descriptionsOf('/health', 'get'), { 200: 'OK' });
    testMatch.same(descriptionsOf('/orders', 'post'), { 201: 'Created' });
    testMatch.same(descriptionsOf('/orders', 'get'), { 200: 'A page of records' });
    testMatch.same(descriptionsOf('/orders/{orderId}', 'delete'), { 204: 'Done' });
  });

  test('[doc-t130] an input typed by an interface of types.json has its body, parameters and 422', () => {
    /** A refund, as a contract takes it: an interface, not a DTO class. */
    interface NewRefund {
      orderId: string;
      amount: number;
      reason?: string;
    }
    @HttpApi('/orders/:orderId/refunds')
    @Fqn('com.test.openapi.RefundApi')
    class RefundApi {
      @Post()
      create(input: NewRefund): Promise<void> {
        return contract(input);
      }
    }
    @Controller()
    class RefundController extends RefundApi {}
    // The types.json `leyyo extract` writes for the contract, as the application's.
    const dir = mkdtempSync(join(tmpdir(), 'leyyo-openapi-interface-'));
    onTestFinished(() => {
      packageAssets.$testReset();
      typeRecords.$testReset();
      rmSync(dir, { recursive: true, force: true });
    });
    mkdirSync(join(dir, 'leyyo'));
    writeFileSync(
      join(dir, 'leyyo', 'types.json'),
      JSON.stringify({
        version: 1,
        package: { name: 'app' },
        types: {
          'com.test.openapi.NewRefund': {
            fields: {
              orderId: { type: 'leyyo.core.PlainText' },
              amount: { type: 'leyyo.core.Integer' },
              reason: { type: 'leyyo.core.PlainText | undefined' },
            },
          },
        },
        handlers: {
          'com.test.openapi.RefundApi.create': {
            input: 'com.test.openapi.NewRefund',
            output: 'undefined',
          },
        },
      }),
    );
    packageAssets.useAppDir(dir);
    typeRecords.$testReset();
    const doc = OpenApiProvider.create()
      .openapi({ samples: false })
      .attach()
      .document([RefundController]) as Doc;
    const post = doc['paths']?.['/orders/{orderId}/refunds']?.['post'];
    assert.ok(post !== undefined);
    // The path names `orderId`; the other fields go to the body of a POST, as the server reads them.
    testMatch.like(post['parameters'], [{ name: 'orderId', in: 'path', required: true }]);
    const request = (post['requestBody'] as { content: Record<string, { schema: JsonSchemaLike }> })
      .content['application/json'];
    testMatch.like(request?.schema, {
      type: 'object',
      properties: { amount: { type: 'integer' }, reason: { type: 'string' } },
      required: ['amount'],
    });
    const responses = post['responses'] as Record<string, { description: string }>;
    assert.equal(responses['422']?.description, 'invalid input');
  });

  test('[doc-t133] security is written per operation: a route @Public opens has none', () => {
    // As `@Public` of `@leyyo/security`: tagged `opens-security`.
    const publicDef = registry.define({
      fqn: 'com.test.openapi.Public',
      targets: ['class', 'method'],
      tags: ['security', 'opens-security'],
    });
    const Public = publicDef.factory(() => publicDef.decorate());
    @HttpApi('/shop')
    class ShopApi {
      @Get('/open')
      @Public()
      @Output('leyyo.core.PlainText')
      open(): Promise<string> {
        return contract();
      }

      // Security written below `@Public` still applies.
      @Get('/mine')
      @Public()
      @bearerDef.decorate()
      @Output('leyyo.core.PlainText')
      mine(): Promise<string> {
        return contract();
      }

      @Get('/closed')
      @Output('leyyo.core.PlainText')
      closed(): Promise<string> {
        return contract();
      }
    }
    @Controller()
    class ShopController extends ShopApi {}
    @HttpApi('/catalog')
    @Public()
    class CatalogApi {
      @Get()
      @Output('leyyo.core.PlainText')
      list(): Promise<string> {
        return contract();
      }
    }
    @Controller()
    class CatalogController extends CatalogApi {}
    const doc = OpenApiProvider.create()
      .openapi({ samples: false, security: [{ bearer: [] }] })
      .attach()
      .document([ShopController, CatalogController]) as Doc;
    const securityOf = (path: string): unknown => doc['paths']?.[path]?.['get']?.['security'];
    testMatch.same(securityOf('/shop/open'), []);
    testMatch.same(securityOf('/shop/mine'), [{ bearer: [] }]);
    testMatch.same(securityOf('/shop/closed'), [{ bearer: [] }]);
    testMatch.same(securityOf('/catalog'), []);
    assert.ok(!('security' in doc));
    // Without requirements nothing is written.
    const plain = OpenApiProvider.create('plain')
      .openapi({ samples: false })
      .attach()
      .document([ShopController]) as Doc;
    assert.ok(!('security' in (plain['paths']?.['/shop/closed']?.['get'] ?? {})));
  });

  test('[doc-t134] a route @Public opens has an optional caller when the app reads one', () => {
    const publicDef = registry.define({
      fqn: 'com.test.openapi.OpenRoute',
      targets: ['class', 'method'],
      tags: ['security', 'opens-security'],
    });
    // As `@ReadCaller` of `@leyyo/security`: an app middleware tagged `reads-caller`.
    const readCaller = defineCheck({
      fqn: 'com.test.openapi.ReadCaller',
      contexts: ['http'],
      tags: ['reads-caller'],
      failure: UnauthorizedError,
    });
    @HttpApi('/news')
    class NewsApi {
      @Get()
      @publicDef.decorate()
      @Output('leyyo.core.PlainText')
      list(): Promise<string> {
        return contract();
      }
    }
    @Controller()
    class NewsController extends NewsApi {}
    pipeline.use(readCaller);
    onTestFinished(() => {
      pipeline.$testReset();
    });
    const doc = OpenApiProvider.create()
      .openapi({ samples: false, security: [{ bearer: [] }, { apiKey: [] }] })
      .attach()
      .document([NewsController]) as Doc;
    testMatch.same(doc['paths']?.['/news']?.['get']?.['security'], [
      {},
      { bearer: [] },
      { apiKey: [] },
    ]);
  });

  test('[doc-t135] each error class has a schema of its own, named by its FQN', () => {
    const doc = document();
    const ref = (name: string): { $ref: string } => ({ $ref: `#/components/schemas/${name}` });
    const locked = 'com.test.openapi.OrderLockedError';
    const gone = 'com.test.openapi.OrderGoneError';
    const invalid = 'leyyo.core.ValidationError';
    const responses = doc['paths']?.['/orders/{orderId}']?.['get']?.['responses'] as Record<
      string,
      { content: Record<string, unknown> }
    >;
    // Several errors of one status: one of them, told apart by `name`.
    testMatch.same(responses['409']?.content, {
      'application/json': {
        schema: {
          oneOf: [ref(locked), ref(gone)],
          discriminator: {
            propertyName: 'name',
            mapping: { [locked]: ref(locked).$ref, [gone]: ref(gone).$ref },
          },
        },
      },
    });
    testMatch.same(responses['422']?.content, { 'application/json': { schema: ref(invalid) } });
    const schemas = doc['components']?.['schemas'] ?? {};
    for (const name of [locked, gone, invalid]) {
      testMatch.same(schemas[name], {
        allOf: [ref(ERROR_SCHEMA), { type: 'object', properties: { name: { const: name } } }],
      });
    }
    // The errors of a version the route lacks have theirs too.
    @HttpApi('/receipts')
    class ReceiptApi {
      @Post()
      @Version(2)
      @Input(NewOrderDto)
      @Output('undefined')
      @Throws(OrderLockedError)
      create(input: NewOrderDto): Promise<void> {
        return contract(input);
      }
    }
    @Controller()
    class ReceiptController extends ReceiptApi {}
    const versioned = OpenApiProvider.create('versioned')
      .openapi({ samples: false })
      .attach()
      .document([ReceiptController]) as Doc;
    const post = versioned['paths']?.['/receipts']?.['post']?.['responses'] as Record<
      string,
      { content: Record<string, { schema: unknown }> }
    >;
    const schemaOf = (status: string): unknown => post[status]?.content['application/json']?.schema;
    testMatch.same(schemaOf('406'), ref('leyyo.http.UnacceptableVersionError'));
    testMatch.same(schemaOf('415'), ref('leyyo.http.UnsupportedVersionError'));
    testMatch.same(schemaOf('409'), ref(locked));
  });
});

describe('serving', () => {
  test('[doc-t96] the host serves a document with a path through the HTTP server', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    OpenApiProvider.create().doc({ path: '/openapi.json' }).attach();
    await startLifecycle([HttpServerHost, OpenApiHost, HealthController]);
    const reply = await memory.inject({ method: 'GET', path: '/orders-api/openapi.json' });
    assert.equal(reply.status, 200);
    testMatch.like(reply.body, {
      openapi: OPENAPI_VERSION,
      paths: { '/orders-api/health': {} },
    });
    testMatch.same(await memory.inject({ method: 'GET', path: '/orders-api/openapi.json' }), reply);
  });

  test('[doc-t168] every answer of the API links the served document as its service-desc', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    OpenApiProvider.create().doc({ path: '/openapi.json' }).attach();
    await startLifecycle([HttpServerHost, OpenApiHost, HealthController]);
    const reply = await memory.inject({ method: 'GET', path: '/orders-api/health' });
    assert.equal(
      reply.headers['Link'],
      '</orders-api/openapi.json>; rel="service-desc"; type="application/json"',
    );
  });

  test('[doc-t97] a document with a path needs an HTTP server; one with path: false needs nothing', () => {
    const host = new OpenApiHost();
    OpenApiProvider.create('plain').doc({ path: false }).attach();
    host.serve();
    // A document with a path attached after the host served is refused (doc-t248).
    host.stop();
    OpenApiProvider.create().doc({ path: '/openapi.json' }).attach();
    assert.equal(
      testTool.codeOf(() => {
        host.serve();
      }),
      'leyyo.doc.no-server',
    );
  });

  test('[doc-t98] without a path the document is served at /infra/openapi.json', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    const doc = OpenApiProvider.create().attach();
    assert.equal(doc.path, OPENAPI_DEFAULT_PATH);
    await startLifecycle([HttpServerHost, OpenApiHost]);
    const reply = await memory.inject({ method: 'GET', path: '/orders-api/infra/openapi.json' });
    assert.equal(reply.status, 200);
    testMatch.like(reply.body, { openapi: OPENAPI_VERSION });
  });

  test('[doc-t99] documents are served only in a stated development, on a developer machine or when API_DOC_IS_SERVED is on', () => {
    const servedWith = (keys: Record<string, unknown>): boolean => {
      config.load({ sources: [testTool.source(keys)] });
      try {
        return apiDocServing.isServed();
      } finally {
        config.$testReset();
      }
    };
    // No environment stated: production for the security checks of core.
    assert.equal(servedWith({}), false);
    assert.equal(servedWith({ DEPLOY_ENV: 'development' }), true);
    for (const env of ['production', 'staging', 'test']) {
      assert.equal(servedWith({ DEPLOY_ENV: env }), false, env);
      assert.equal(servedWith({ DEPLOY_ENV: env, IS_LOCAL: 'true' }), true, env);
      assert.equal(servedWith({ DEPLOY_ENV: env, API_DOC_IS_SERVED: 'true' }), true, env);
    }
    assert.equal(servedWith({ DEPLOY_ENV: 'development', API_DOC_IS_SERVED: 'false' }), false);
    // Off: a document with a path is not served, so it needs no HTTP server either.
    config.load({ sources: [testTool.source({ DEPLOY_ENV: 'production' })] });
    try {
      OpenApiProvider.create().doc({ path: '/openapi.json' }).attach();
      new OpenApiHost().serve();
      assert.equal(httpServer.routes.length, 0);
    } finally {
      config.$testReset();
    }
  });

  test("[doc-t100] a document runs the application's http middleware, as a controller's route", async () => {
    // Served only in a stated development (deployment.environment of core).
    config.load({ sources: [testTool.source({ DEPLOY_ENV: 'development' })] });
    onTestFinished(() => {
      config.$testReset();
    });
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    OpenApiProvider.create().attach();
    apiDocServing.$testReset();
    pipeline.use(bearerDef);
    try {
      await startLifecycle([HttpServerHost, OpenApiHost]);
      const path = '/orders-api/infra/openapi.json';
      const refused = await memory.inject({ method: 'GET', path });
      assert.equal(refused.status, 401);
      testMatch.like(refused.body, { name: 'leyyo.core.UnauthorizedError' });
      const wrong = await memory.inject({
        method: 'GET',
        path,
        headers: { authorization: 'Bearer other' },
      });
      assert.equal(wrong.status, 401);
      const reply = await memory.inject({
        method: 'GET',
        path,
        headers: { authorization: 'Bearer docs' },
      });
      assert.equal(reply.status, 200);
      testMatch.like(reply.body, { openapi: OPENAPI_VERSION });
    } finally {
      pipeline.$testReset();
      apiDocServing.$testReset();
    }
  });

  test('[doc-t101] the host documents only the controllers of its application, not of an earlier one', async () => {
    // Served only in a stated development (deployment.environment of core).
    config.load({ sources: [testTool.source({ DEPLOY_ENV: 'development' })] });
    onTestFinished(() => {
      config.$testReset();
    });
    const pathsOf = async (classes: readonly AnyClass[]): Promise<string[]> => {
      const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
      OpenApiProvider.create().attach();
      const lifecycle = await startLifecycle([HttpServerHost, OpenApiHost, ...classes]);
      const reply = await memory.inject({ method: 'GET', path: '/orders-api/infra/openapi.json' });
      await lifecycle.stop();
      httpServer.$testReset();
      provider.$testClear('http-server');
      provider.$testClear('api-doc');
      return Object.keys((reply.body as Doc)['paths'] ?? {});
    };
    testMatch.same(await pathsOf([HealthController]), ['/orders-api/health']);
    const orders = await pathsOf([OrderController]);
    assert.ok(orders.length > 0);
    assert.ok(!orders.includes('/orders-api/health'));
  });
});

describe('lazy controllers', () => {
  afterEach(async () => {
    config.$testReset();
    catalog.$testReset();
    logger.$testReset();
    await testResets.$testRun();
  });

  let sequence = 0;

  /**
   * Registers the record of a `@Lazy()` controller as `src/leyyo/gen/lazy.ts` does; its class is
   * defined when its file loads, which fails `failures` times first. Every call gives a new FQN.
   */
  const recordedController = (
    failures = 0,
  ): { readonly fqn: string; readonly base: string; loads: number } => {
    sequence++;
    const fqn = `com.test.openapi.Lazy${String(sequence)}Controller`;
    const base = `/lazy-${String(sequence)}`;
    const controller = { fqn, base, loads: 0 };
    const data = {
      options: { path: base },
      routes: [{ member: 'one', method: 'GET', path: `${base}/:orderId`, version: 1 }],
    };
    let isDefined = false;
    lazyRecords.register({
      fqn,
      kind: 'controller',
      file: `src/lazy-${String(sequence)}.controller.ts`,
      data,
      hash: lazyRecords.hashOf('controller', data),
      load: () => {
        controller.loads++;
        if (controller.loads <= failures) {
          // Stands in for a module that fails at its top level.
          return Promise.reject(new Error('the module of the controller failed'));
        }
        if (!isDefined) {
          @Fqn(fqn)
          @Lazy()
          @Controller({ path: base })
          class LazyController {
            @Get('/:orderId')
            @Input(OrderIdDto)
            @Output(OrderDto)
            one(input: OrderIdDto): OrderDto {
              return Object.assign(new OrderDto(), { id: input.orderId, title: 'lazy' });
            }
          }
          assert.ok(LazyController);
          isDefined = true;
        }
        return Promise.resolve();
      },
    });
    return controller;
  };

  /** The paths of the document the host serves now. */
  const pathsOf = async (memory: MemoryHttpProvider): Promise<string[]> => {
    const reply = await memory.inject({ method: 'GET', path: '/orders-api/infra/openapi.json' });
    assert.equal(reply.status, 200);
    return Object.keys((reply.body as Doc)['paths'] ?? {});
  };

  test('[doc-t144] the document loads every lazy controller first and describes it, once', async () => {
    config.load({ sources: [testTool.source({ DEPLOY_ENV: 'development' })] });
    const lazy = recordedController();
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    OpenApiProvider.create().attach();
    await startLifecycle([HttpServerHost, OpenApiHost, HealthController]);
    assert.equal(lazy.loads, 0);
    const paths = await Promise.all([pathsOf(memory), pathsOf(memory)]);
    testMatch.same(paths[0].sort(), ['/orders-api/health', `/orders-api${lazy.base}/{orderId}`]);
    testMatch.same(paths[1].sort(), paths[0]);
    assert.equal(lazy.loads, 1);
  });

  test('[doc-t145] a lazy controller that fails to load is left out and logged; the document answers and is built again on the next request', async () => {
    config.load({ sources: [testTool.source({ DEPLOY_ENV: 'development' })] });
    const lines = logger.$testCapture();
    const lazy = recordedController(1);
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    OpenApiProvider.create().attach();
    await startLifecycle([HttpServerHost, OpenApiHost, HealthController]);
    testMatch.same(await pathsOf(memory), ['/orders-api/health']);
    testMatch.like(
      lines.filter((l) => l.message === 'a lazy controller could not be loaded'),
      [{ error: { code: 'leyyo.http.lazy-load-failed' }, fields: { controller: lazy.fqn } }],
    );
    // The partial document was not kept: the next request loads the controller and builds again.
    const paths = await pathsOf(memory);
    testMatch.same(paths.sort(), ['/orders-api/health', `/orders-api${lazy.base}/{orderId}`]);
    assert.equal(lazy.loads, 2);
    // Whole now, so it is kept.
    testMatch.same((await pathsOf(memory)).sort(), paths);
    assert.equal(lazy.loads, 2);
  });
});

describe('package', () => {
  test('[doc-t102] sets its key on globalThis under the shared symbol', () => {
    assert.equal(
      (globalThis as Record<symbol, unknown>)[Symbol.for('@leyyo/doc-openapi/registry')],
      true,
    );
    assert.equal(packageGuard.has('@leyyo/doc-openapi'), true);
  });

  test('[doc-t103] importing it again throws the duplicate error with its name', async () => {
    vi.resetModules();
    for (const name of ['@leyyo/core', '@leyyo/common-http', '@leyyo/server', '@leyyo/doc']) {
      packageGuard.$testReset(name);
    }
    const error = await testTool.rejectionOf(import('@leyyo/doc-openapi'));
    assert.equal((error as DeveloperError).code, 'leyyo.core.package.duplicate');
    assert.equal((error as DeveloperError).params['packageName'], '@leyyo/doc-openapi');
  });
});

describe('the deprecation of core', () => {
  test('[doc-t151] a handler or controller of core`s @Deprecated is a deprecated operation; with days every answer describes Deprecation, Sunset and Link', () => {
    @HttpApi('/shipments')
    class ShipmentApi {
      @Get('/:orderId')
      @CoreDeprecated({
        since: '2.4',
        removeIn: '3.0',
        use: '/v2/shipments',
        deprecatedAt: '2026-12-01',
        sunset: '2027-06-01',
      })
      @Input(OrderIdDto)
      @Output(OrderDto)
      @Throws(OrderLockedError)
      one(input: OrderIdDto): Promise<OrderDto> {
        return contract(input);
      }

      @Get()
      @CoreDeprecated({ since: '2.4', removeIn: '3.0' })
      @Output('leyyo.core.PlainText')
      list(): Promise<string> {
        return contract();
      }

      @Get('/stats/count')
      @Output('leyyo.core.Integer')
      count(): Promise<number> {
        return contract();
      }
    }
    @Controller()
    class ShipmentController extends ShipmentApi {}

    @CoreDeprecated({ since: '2.4', removeIn: '3.0', deprecatedAt: '2026-12-01' })
    @Controller({ path: '/legacy' })
    class LegacyController {
      @Get()
      @Output('leyyo.core.PlainText')
      ping(): string {
        return 'ok';
      }
    }

    const doc = OpenApiProvider.create()
      .attach()
      .document([ShipmentController, LegacyController]) as Doc;
    type Operation = Record<string, unknown> & {
      responses: Record<string, { headers?: Record<string, Record<string, unknown>> }>;
    };
    const operationOf = (path: string): Operation => doc['paths']?.[path]?.['get'] as Operation;
    const one = operationOf('/shipments/{orderId}');
    assert.equal(one['deprecated'], true);
    testMatch.same(Object.keys(one.responses), ['200', '409', '422']);
    for (const answer of Object.values(one.responses)) {
      testMatch.same(answer.headers, {
        Deprecation: {
          description: 'The operation is deprecated since this time (RFC 9745)',
          schema: { type: 'string' },
          example: '@1796083200',
        },
        Sunset: {
          description: 'The operation stops working at this time (RFC 8594)',
          schema: { type: 'string' },
          example: 'Tue, 01 Jun 2027 00:00:00 GMT',
        },
        Link: {
          description: 'What replaces the operation, rel="successor-version" (RFC 8288)',
          schema: { type: 'string' },
          example: '</v2/shipments>; rel="successor-version"',
        },
      });
    }
    // Without days: deprecated, no header.
    const list = operationOf('/shipments');
    assert.equal(list['deprecated'], true);
    assert.equal(list.responses['200']?.headers, undefined);
    const count = operationOf('/shipments/stats/count');
    assert.equal(count['deprecated'], undefined);
    assert.equal(count.responses['200']?.headers, undefined);
    // The class's deprecation covers its routes.
    const legacy = operationOf('/legacy');
    assert.equal(legacy['deprecated'], true);
    testMatch.same(Object.keys(legacy.responses['200']?.headers ?? {}), ['Deprecation']);
  });

  test('[doc-t156] a merged versioned operation shows the deprecation of its deprecated version only', () => {
    @HttpApi('/parcels')
    class ParcelApi {
      @Get()
      @Output('leyyo.core.PlainText')
      @CoreDeprecated({
        since: '2.4',
        removeIn: '3.0',
        use: '/v2/parcels',
        deprecatedAt: '2026-12-01',
      })
      list(): Promise<string> {
        return contract();
      }

      @Get()
      @Version(2)
      @Output('leyyo.core.Integer')
      @Throws(OrderLockedError)
      listV2(): Promise<number> {
        return contract();
      }

      @Get('/all')
      @Output('leyyo.core.PlainText')
      @CoreDeprecated({ since: '2.4', removeIn: '3.0', deprecatedAt: '2026-12-01' })
      all(): Promise<string> {
        return contract();
      }

      @Get('/all')
      @Version(2)
      @Output('leyyo.core.PlainText')
      @Description('Every parcel')
      @CoreDeprecated({ since: '2.5', removeIn: '3.0', deprecatedAt: '2027-01-01' })
      allV2(): Promise<string> {
        return contract();
      }
    }
    @Controller()
    class ParcelController extends ParcelApi {}

    const doc = OpenApiProvider.create().attach().document([ParcelController]) as Doc;
    type Operation = Record<string, unknown> & {
      responses: Record<string, { headers?: Record<string, Record<string, unknown>> }>;
    };
    // Version 1 alone is deprecated: the operation is not, its description and versions say which.
    const list = doc['paths']?.['/parcels']?.['get'] as Operation;
    assert.equal(list['deprecated'], undefined);
    assert.equal(list['description'], 'Deprecated: version 1.');
    testMatch.same(leyyoKeyword.of(list)['versions'], [
      { version: 1, operationId: 'ParcelController.list', deprecated: true },
      { version: 2, operationId: 'ParcelController.listV2' },
    ]);
    // 200 is answered by both versions: the headers say only version 1 sends them.
    testMatch.same(list.responses['200']?.headers, {
      Deprecation: {
        description:
          'The operation is deprecated since this time (RFC 9745); sent by version 1 only',
        schema: { type: 'string' },
        examples: { 'version-1': { summary: 'Version 1', value: '@1796083200' } },
      },
      Link: {
        description:
          'What replaces the operation, rel="successor-version" (RFC 8288); sent by version 1 only',
        schema: { type: 'string' },
        examples: {
          'version-1': { summary: 'Version 1', value: '</v2/parcels>; rel="successor-version"' },
        },
      },
    });
    // 409 is version 2's alone, which sends none; the answers of a missing version none either.
    assert.equal(list.responses['409']?.headers, undefined);
    assert.equal(list.responses['406']?.headers, undefined);

    // Every version deprecated: the operation is, each version's value an example of its own.
    const all = doc['paths']?.['/parcels/all']?.['get'] as Operation;
    assert.equal(all['deprecated'], true);
    assert.equal(all['description'], 'Every parcel');
    testMatch.same(all.responses['200']?.headers, {
      Deprecation: {
        description:
          'The operation is deprecated since this time (RFC 9745); sent by versions 1 and 2',
        schema: { type: 'string' },
        examples: {
          'version-1': { summary: 'Version 1', value: '@1796083200' },
          'version-2': { summary: 'Version 2', value: '@1798761600' },
        },
      },
    });
  });
});

describe('route doc', () => {
  test('[doc-t220] @RouteDoc of @leyyo/common-http gives the summary, parameter texts and x-leyyo; @Summary wins, versions keep it', () => {
    @HttpApi('/trees')
    class TreeApi {
      @Get('/nodes')
      @RouteDoc({
        summary: 'One level of the tree',
        description: 'The children of a node',
        params: { title: 'An empty value asks for the nodes without one' },
        leyyo: { lookupTree: 'test.Tree' },
      })
      @Input(OrderQuery)
      @Output('leyyo.core.PlainText')
      nodes(input: OrderQuery): Promise<string> {
        return contract(input);
      }

      @Get('/named')
      @RouteDoc({ summary: 'From the code that made it' })
      @Output('leyyo.core.PlainText')
      named(): Promise<string> {
        return contract();
      }

      @Get('/kept')
      @RouteDoc({ leyyo: { lookupTree: 'test.Tree' } })
      @Output('leyyo.core.PlainText')
      kept(): Promise<string> {
        return contract();
      }

      @Get('/kept')
      @Version(2)
      @RouteDoc({ leyyo: { lookupTree: 'test.Tree' } })
      @Output('leyyo.core.PlainText')
      keptV2(): Promise<string> {
        return contract();
      }
    }
    @Controller()
    class TreeController extends TreeApi {
      @Summary('From the application')
      override named(): Promise<string> {
        return Promise.resolve('x');
      }
    }
    const doc = OpenApiProvider.create().attach().document([TreeController]) as Doc;
    const get = (path: string): Record<string, unknown> => doc['paths']?.[path]?.['get'] ?? {};
    const nodes = get('/trees/nodes');
    testMatch.like(nodes, {
      summary: 'One level of the tree',
      description: 'The children of a node',
    });
    testMatch.same(leyyoKeyword.of(nodes), { lookupTree: 'test.Tree' });
    const parameters = nodes['parameters'] as Record<string, unknown>[];
    assert.equal(
      parameters.find((p) => p['name'] === 'title')?.['description'],
      'An empty value asks for the nodes without one',
    );
    assert.equal(parameters.find((p) => p['name'] === 'limit')?.['description'], undefined);
    assert.equal(get('/trees/named')['summary'], 'From the application');
    const kept = leyyoKeyword.of(get('/trees/kept'));
    assert.equal(kept['lookupTree'], 'test.Tree');
    assert.ok(Array.isArray(kept['versions']));
  });

  test('[doc-t232] the bodyMediaTypes of @RouteDoc list the body in each media type, in order, with one schema; versioned too', () => {
    @HttpApi('/patched')
    class PatchedApi {
      @Patch('/orders')
      @RouteDoc({ bodyMediaTypes: ['application/merge-patch+json', 'application/json'] })
      @Input(NewOrderDto)
      @Output('leyyo.core.PlainText')
      change(input: NewOrderDto): Promise<string> {
        return contract(input);
      }

      @Patch('/orders')
      @Version(2)
      @RouteDoc({ bodyMediaTypes: ['application/merge-patch+json'] })
      @Input(NewOrderDto)
      @Output('leyyo.core.PlainText')
      changeV2(input: NewOrderDto): Promise<string> {
        return contract(input);
      }

      @Post('/orders')
      @Input(NewOrderDto)
      @Output('leyyo.core.PlainText')
      create(input: NewOrderDto): Promise<string> {
        return contract(input);
      }
    }
    @Controller()
    class PatchedController extends PatchedApi {}
    const doc = OpenApiProvider.create().attach().document([PatchedController]) as Doc;
    const contentOf = (method: string): Record<string, { schema?: unknown }> => {
      const body = doc['paths']?.['/patched/orders']?.[method]?.['requestBody'] as
        Record<string, unknown> | undefined;
      return (body?.['content'] ?? {}) as Record<string, { schema?: unknown }>;
    };
    const patched = contentOf('patch');
    testMatch.same(Object.keys(patched), [
      'application/merge-patch+json',
      'application/json',
      'application/merge-patch+json; version=2',
    ]);
    assert.deepEqual(
      patched['application/json']?.schema,
      patched['application/merge-patch+json']?.schema,
    );
    testMatch.same(Object.keys(contentOf('post')), ['application/json']);
  });
});

describe('a name clash', () => {
  test('[doc-t260] two classes of one name as bodies of two routes: the clash names both routes and their members (nvl-1025)', () => {
    const billing = (() => {
      class Address {
        @Field('leyyo.core.PlainText')
        street!: string;
      }
      return Address;
    })();
    const shipping = (() => {
      class Address {
        @Field('leyyo.core.PlainText')
        city!: string;
      }
      return Address;
    })();
    @HttpApi('/invoices')
    class InvoiceApi {
      @Post()
      @Input(billing)
      @Output('undefined')
      create(input: unknown): Promise<void> {
        return contract(input);
      }
    }
    @HttpApi('/parcels')
    class ParcelApi {
      @Post()
      @Input(shipping)
      @Output('undefined')
      send(input: unknown): Promise<void> {
        return contract(input);
      }
    }
    @Controller()
    class InvoiceController extends InvoiceApi {}
    @Controller()
    class ParcelController extends ParcelApi {}
    const e = testTool.errorOf(() =>
      OpenApiProvider.create()
        .openapi({ samples: false })
        .attach()
        .document([InvoiceController, ParcelController]),
    );
    testMatch.like(e, {
      code: 'leyyo.core.contract.name-clash',
      params: {
        contract: 'OpenAPI',
        name: 'Address',
        first: 'Address (a class without an FQN) (at POST /invoices (InvoiceController.create))',
        second: 'Address (a class without an FQN) (at POST /parcels (ParcelController.send))',
      },
    });
  });
});

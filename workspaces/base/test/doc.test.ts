import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import type { DeveloperError } from '@leyyo/core';
import {
  BundledAssetSource,
  config,
  contractNames,
  defineEnum,
  defineLiteral,
  definePipe,
  defineType,
  defineValidator,
  Deprecated as CoreDeprecated,
  Dto,
  Email,
  Exclude,
  Field,
  Fqn,
  generic,
  HIDDEN_ERROR_NAME,
  Host,
  hub,
  logger,
  packageAssets,
  packageGuard,
  parseInput,
  PartialType,
  Pii,
  Port,
  provider,
  Secret,
  ServerSet as CoreServerSet,
  type ProviderFactory,
  systemInfo,
  Url,
  type TypeDef,
  type ValidatorSpec,
} from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import { vitestKit } from '@leyyo/test/vitest';
import {
  ApiDocProvider,
  apiDocCli,
  apiDocServing,
  apiDocHub,
  ApiDocSetup,
  LEYYO_KEYWORD,
  leyyoKeyword,
  Description,
  docOf,
  Example,
  JSON_SCHEMA_DIALECT,
  SampleBuilder,
  SchemaBuilder,
  schemaOf,
  Summary,
  Tag,
  type ApiDocSetupOptions,
  type CliRequest,
  type JsonSchema,
} from '@leyyo/doc';
import { testKit } from '@leyyo/test';

/** The temp folders of this repository's tests (`vitestKit.useTempRoot` in `vitest.setup.ts`). */
const testTemp = testKit.tempRoot('doc-mono');

// A type and a validator that describe themselves, as leyyo/core's own will.
const ibanType: TypeDef = {
  name: 'com.test.doc.Iban',
  apply: (value) => value,
  properties: { 'json-schema': () => ({ type: 'string', pattern: '^[A-Z]{2}[0-9]{2}' }) },
};
defineType(ibanType);

const maxLengthSpec: ValidatorSpec<number> = {
  fqn: 'com.test.doc.MaxLength',
  message: 'At most {{max}} characters',
  check: (value, max) => (typeof value === 'string' && value.length > max ? { max } : undefined),
  properties: { 'json-schema': (max) => ({ maxLength: max }) },
};
const MaxLength = defineValidator<number>(maxLengthSpec);

class AddressDto {
  @Description('The city, as the post writes it')
  @Example('Istanbul')
  @Example('Ankara')
  @Field('leyyo.core.PlainText')
  city!: string;

  @Field('leyyo.core.PlainText | undefined')
  zip?: string;
}

@Fqn('com.test.doc.Customer')
@Description('Someone who orders')
class CustomerDto {
  @Field('leyyo.core.PlainText')
  @MaxLength(40)
  @Pii()
  name!: string;
  @Field('com.test.doc.Iban | undefined')
  iban?: string;
  @Field(AddressDto)
  address!: AddressDto;
  @Field('leyyo.core.PlainText')
  @Exclude()
  password!: string;
  @CoreDeprecated({ since: '2.4', removeIn: '3.0', use: 'address' })
  @Field('leyyo.core.PlainText | undefined')
  city?: string;
  @Field('com.test.doc.Customer | undefined')
  referrer?: CustomerDto;
}

@Fqn('com.test.doc.Item')
class ItemDto {
  @Field('leyyo.core.PlainText')
  name!: string;
}

@Fqn('com.test.doc.Result')
@Dto({ params: ['T'] })
class ResultDto {
  @Field('T')
  value: unknown;
}

@Fqn('com.test.doc.Pair')
@Dto({ params: ['A', 'B'] })
class PairDto {
  @Field('A')
  first: unknown;
  @Field('B')
  second: unknown;
}

@Dto({ params: ['T'] })
class PageDto<T> {
  @Field('T[]')
  items: T[] = [];
  @Field('leyyo.core.Integer')
  total = 0;
}

class Tagged {
  @Summary('Lists the orders')
  @Description('Only the caller’s orders')
  @CoreDeprecated({ since: '2.4', removeIn: '3.0' })
  @Tag('orders', 'reports')
  list(): void {
    // A member to decorate.
  }
}

describe('doc decorators', () => {
  test('[doc-t40] docOf reads what the decorators say about a member', () => {
    testMatch.same(docOf(Tagged, 'list'), {
      summary: 'Lists the orders',
      description: 'Only the caller’s orders',
      examples: [],
      deprecated: true,
      tags: ['orders', 'reports'],
    });
  });

  test('[doc-t41] docOf of a class, of fields and of something without doc', () => {
    assert.equal(docOf(CustomerDto).description, 'Someone who orders');
    testMatch.same(docOf(AddressDto, 'city').examples, ['Istanbul', 'Ankara']);
    assert.equal(docOf(CustomerDto, 'city').deprecated, true);
    testMatch.same(docOf(AddressDto, 'zip'), { examples: [], tags: [] });
  });

  test('[doc-t42] a subclass that gives examples of a field replaces the parent ones', () => {
    class TownDto extends AddressDto {
      @Example('Bodrum')
      @Field('leyyo.core.PlainText')
      override city = '';
    }
    class PlainAddressDto extends AddressDto {}
    testMatch.same(docOf(TownDto, 'city').examples, ['Bodrum']);
    testMatch.same(docOf(PlainAddressDto, 'city').examples, ['Istanbul', 'Ankara']);
  });

  test('[doc-t169] the doc decorators never change what runs: the input pipeline answers the same', () => {
    class PlainNoteDto {
      @Field('leyyo.core.PlainText')
      text!: string;
      @Field('leyyo.core.Integer | undefined')
      count?: number;
    }
    @Description('A note')
    @Tag('notes')
    class DescribedNoteDto {
      @Description('What it says')
      @Example('Hello')
      @Field('leyyo.core.PlainText')
      text!: string;
      @Example(3)
      @Field('leyyo.core.Integer | undefined')
      count?: number;
    }
    for (const input of [{ text: 'Hi', count: 2 }, { text: 'Hi' }]) {
      const described = parseInput<DescribedNoteDto>(input, DescribedNoteDto);
      const plain = parseInput<PlainNoteDto>(input, PlainNoteDto);
      testMatch.same(Object.entries(described), Object.entries(plain));
    }
    for (const input of [{ text: '' }, { text: 'Hi', count: 'many' }, {}]) {
      const code = testTool.codeOf(() => parseInput(input, PlainNoteDto));
      assert.ok(code);
      assert.equal(
        testTool.codeOf(() => parseInput(input, DescribedNoteDto)),
        code,
      );
    }
  });
});

@Fqn('com.test.doc.DeprecatedOrder')
@CoreDeprecated({ since: '2.4', removeIn: '3.0', use: 'com.test.doc.StreetOrder' })
class LegacyOrderDto {
  @Field('leyyo.core.PlainText')
  id!: string;
}

@Fqn('com.test.doc.StreetOrder')
class OrderDto {
  @Field('leyyo.core.PlainText')
  id!: string;
  @CoreDeprecated({ since: '2.4', removeIn: '3.0', use: 'address' })
  @Field('leyyo.core.PlainText | undefined')
  street?: string;
}

describe('core deprecation', () => {
  test('[doc-t161] docOf marks a class and a field deprecated by @Deprecated of @leyyo/core', () => {
    assert.equal(docOf(LegacyOrderDto).deprecated, true);
    assert.equal(docOf(OrderDto, 'street').deprecated, true);
    assert.equal(docOf(OrderDto, 'id').deprecated, undefined);
    assert.equal(docOf(OrderDto).deprecated, undefined);
  });

  test('[doc-t162] the schema of a DTO and of its field deprecated by @leyyo/core is deprecated: true', () => {
    const b = new SchemaBuilder();
    b.of(LegacyOrderDto);
    b.of(OrderDto);
    testMatch.like(b.defs['com.test.doc.DeprecatedOrder'], { type: 'object', deprecated: true });
    const order = b.defs['com.test.doc.StreetOrder'];
    assert.equal(order?.['deprecated'], undefined);
    testMatch.like(order, { properties: { street: { deprecated: true } } });
    const properties = order?.['properties'] as Record<string, JsonSchema> | undefined;
    assert.equal(properties?.['id']?.['deprecated'], undefined);
  });
});

describe('schema', () => {
  test('[doc-t43] literals, arrays, tuples, unions and intersections', () => {
    const b = new SchemaBuilder();
    testMatch.same(b.of("'draft' | 'active'"), { enum: ['draft', 'active'] });
    testMatch.same(b.of('[com.test.doc.Iban, 1]'), {
      type: 'array',
      prefixItems: [{ type: 'string', pattern: '^[A-Z]{2}[0-9]{2}' }, { const: 1 }],
      minItems: 2,
      maxItems: 2,
    });
    testMatch.same(b.of('com.test.doc.Iban[] | null'), {
      anyOf: [
        { type: 'array', items: { type: 'string', pattern: '^[A-Z]{2}[0-9]{2}' } },
        { const: null },
      ],
    });
    testMatch.same(b.of('com.test.doc.Iban | undefined'), {
      type: 'string',
      pattern: '^[A-Z]{2}[0-9]{2}',
    });
    testMatch.same(b.of('com.test.doc.Iban & unknown'), {
      allOf: [{ type: 'string', pattern: '^[A-Z]{2}[0-9]{2}' }, {}],
    });
    testMatch.same(b.of('Unbound'), {});
  });

  test('[doc-t219] a field the server sets is read-only, and a request leaves it out', () => {
    @Fqn('com.test.doc.Ticket')
    class TicketDto {
      @Field('string')
      title!: string;
      @Field('string')
      @CoreServerSet()
      code!: string;
    }
    const answers = new SchemaBuilder({ direction: 'output' });
    answers.of(TicketDto);
    testMatch.like(answers.defs['com.test.doc.Ticket'], {
      properties: { code: { type: 'string', readOnly: true } },
    });
    const requests = new SchemaBuilder({ direction: 'input' });
    requests.of(TicketDto);
    const request = requests.defs['com.test.doc.Ticket'];
    testMatch.same(Object.keys(request?.['properties'] as Record<string, unknown>), ['title']);
    testMatch.same(request?.['required'], ['title']);
  });

  test('[doc-t44] a DTO becomes a definition with its fields, limits, doc and personal data', () => {
    const schema = schemaOf(CustomerDto);
    testMatch.like(schema, {
      $schema: JSON_SCHEMA_DIALECT,
      $ref: '#/$defs/com.test.doc.Customer',
    });
    const defs = schema['$defs'] as Record<string, JsonSchema>;
    testMatch.like(defs['com.test.doc.Customer'], {
      type: 'object',
      description: 'Someone who orders',
      required: ['name', 'address', 'password'],
      properties: {
        name: { maxLength: 40, 'x-leyyo': { pii: true } },
        iban: { type: 'string', pattern: '^[A-Z]{2}[0-9]{2}' },
        password: { writeOnly: true },
        city: { deprecated: true },
        // A class that refers to itself is written once.
        referrer: { $ref: '#/$defs/com.test.doc.Customer' },
      },
    });
    // An answer never has the write-only field: not in its properties, not in `required`.
    const answers = new SchemaBuilder({ direction: 'output' });
    answers.of(CustomerDto);
    const answer = answers.defs['com.test.doc.Customer'];
    testMatch.same(answer?.['required'], ['name', 'address']);
    testMatch.same(Object.keys(answer?.['properties'] as Record<string, unknown>), [
      'name',
      'iban',
      'address',
      'city',
      'referrer',
    ]);
  });

  test('[doc-t45] a nested class without an FQN is found by the name leyyo/core gave it', () => {
    const defs = schemaOf(CustomerDto)['$defs'] as Record<string, JsonSchema>;
    const [address] = Object.entries(defs).filter(([name]) => name.startsWith('AddressDto'));
    testMatch.same(address?.[1], {
      type: 'object',
      properties: {
        city: {
          type: 'string',
          minLength: 1,
          description: 'The city, as the post writes it',
          examples: ['Istanbul', 'Ankara'],
        },
        zip: { type: 'string', minLength: 1 },
      },
      required: ['city'],
    });
  });

  test('[doc-t46] a generic DTO gets one definition per set of arguments, named without a counter', () => {
    const b = new SchemaBuilder({ refPrefix: '#/components/schemas/' });
    const ref = b.of(generic(PageDto, AddressDto));
    // Classes without an FQN are named by their class names (and warned about), never numbered.
    testMatch.same(ref, { $ref: '#/components/schemas/PageDto_AddressDto' });
    testMatch.like(b.defs['PageDto_AddressDto']?.['properties'], {
      items: { type: 'array', items: { $ref: '#/components/schemas/AddressDto' } },
    });
  });

  test('[doc-t47] fields lists the fields of a class with whether they are required', () => {
    const fields = new SchemaBuilder().fields(AddressDto);
    testMatch.same(
      fields.map((f) => [f.name, f.isRequired]),
      [
        ['city', true],
        ['zip', false],
      ],
    );
  });
  test('[doc-t48] a validator wins over the keywords of the field', () => {
    class Stamped {
      @Description('When it was made')
      @ServerSet()
      @Field('leyyo.core.PlainText')
      createdAt!: string;
      @Field('com.test.doc.Iban')
      @MaxLength(4)
      iban!: string;
    }
    // An answer: a request leaves read-only fields out.
    const fields = new SchemaBuilder({ direction: 'output' }).fields(Stamped);
    testMatch.like(fields[0]?.schema, { readOnly: true, description: 'Set by the server' });
    testMatch.like(fields[1]?.schema, { type: 'string', maxLength: 4 });
  });

  test('[doc-t49] read-only and write-only at once is a developer error', () => {
    class Broken {
      @ServerSet()
      @Exclude()
      @Field('leyyo.core.PlainText')
      token!: string;
    }
    assert.equal(
      testTool.codeOf(() => new SchemaBuilder().fields(Broken)),
      'leyyo.doc.read-write-conflict',
    );
  });

  test('[doc-t111] a generic of a list and of one item get two definitions', () => {
    const b = new SchemaBuilder();
    const many = b.of('com.test.doc.Result<com.test.doc.Item[]>');
    const one = b.of('com.test.doc.Result<com.test.doc.Item>');
    testMatch.same(many, { $ref: '#/$defs/com.test.doc.Result_com.test.doc.Item_Array' });
    testMatch.same(one, { $ref: '#/$defs/com.test.doc.Result_com.test.doc.Item' });
    // The class with its arguments is the same type as its expression.
    testMatch.same(b.of(generic(ResultDto, ItemDto)), one);
    testMatch.like(b.defs['com.test.doc.Result_com.test.doc.Item_Array'], {
      properties: { value: { type: 'array', items: { $ref: '#/$defs/com.test.doc.Item' } } },
    });
    testMatch.like(b.defs['com.test.doc.Result_com.test.doc.Item'], {
      properties: { value: { $ref: '#/$defs/com.test.doc.Item' } },
    });
  });

  test('[doc-t112] two arguments, a union, an intersection and a nested generic differ', () => {
    const b = new SchemaBuilder();
    const names = [
      'com.test.doc.Pair<com.test.doc.Item, leyyo.core.Integer>',
      'com.test.doc.Pair<com.test.doc.Item | leyyo.core.Integer, null>',
      'com.test.doc.Pair<com.test.doc.Item & leyyo.core.Integer, null>',
      'com.test.doc.Pair<com.test.doc.Result<com.test.doc.Item>, null>',
      "com.test.doc.Pair<[com.test.doc.Item, 'a'], null>",
    ].map((t) => b.of(t)['$ref']);
    testMatch.same(names, [
      '#/$defs/com.test.doc.Pair_com.test.doc.Item_leyyo.core.Integer',
      '#/$defs/com.test.doc.Pair_com.test.doc.Item_or_leyyo.core.Integer_null',
      '#/$defs/com.test.doc.Pair_com.test.doc.Item_and_leyyo.core.Integer_null',
      '#/$defs/com.test.doc.Pair_com.test.doc.Result_com.test.doc.Item_null',
      '#/$defs/com.test.doc.Pair_Tuple_com.test.doc.Item_a_null',
    ]);
    testMatch.same(b.of(generic(PairDto, ItemDto, 'leyyo.core.Integer'))['$ref'], names[0]);
    testMatch.like(b.defs['com.test.doc.Pair_com.test.doc.Item_or_leyyo.core.Integer_null'], {
      properties: { first: { anyOf: [{ $ref: '#/$defs/com.test.doc.Item' }, {}] } },
    });
  });

  test('[doc-t113] two type expressions with one structural name are a developer error, never a suffix', () => {
    const b = new SchemaBuilder();
    const text = b.of("com.test.doc.Pair<'1', 1>");
    testMatch.same(text, { $ref: '#/$defs/com.test.doc.Pair_1_1' });
    // The same expression again keeps its name.
    testMatch.same(b.of("com.test.doc.Pair<'1', 1>"), text);
    const error = testTool.errorOf(() => b.of("com.test.doc.Pair<1, '1'>"));
    testMatch.like(error, {
      code: 'leyyo.core.contract.name-clash',
      params: {
        name: 'com.test.doc.Pair_1_1',
        first: "com.test.doc.Pair<'1', 1>",
        second: "com.test.doc.Pair<1, '1'>",
      },
    });
  });

  test('[doc-t123] two classes of one name without FQNs, from two packages, are a developer error naming both', () => {
    const fromSales = (() => {
      class CustomerDto {
        @Field('leyyo.core.PlainText')
        name!: string;
      }
      return CustomerDto;
    })();
    const fromBilling = (() => {
      class CustomerDto {
        @Field('leyyo.core.PlainText')
        taxId!: string;
      }
      return CustomerDto;
    })();
    class SaleDto {
      @Field(fromSales)
      customer!: unknown;
    }
    class InvoiceDto {
      @Field(fromBilling)
      customer!: unknown;
    }
    const b = new SchemaBuilder();
    b.of(SaleDto);
    testMatch.like(
      testTool.errorOf(() => b.of(InvoiceDto)),
      {
        code: 'leyyo.core.contract.name-clash',
        params: {
          contract: 'JSON Schema',
          name: 'CustomerDto',
          first: 'CustomerDto (a class without an FQN) (at SaleDto.customer)',
          second: 'CustomerDto (a class without an FQN) (at InvoiceDto.customer)',
        },
      },
    );
  });

  test('[doc-t124] a class met twice in one document is one definition', () => {
    @Fqn('com.test.doc.Twice')
    class TwiceDto {
      @Field('leyyo.core.PlainText')
      id!: string;
    }
    @Fqn('com.test.doc.TwiceHolder')
    class HolderDto {
      @Field(TwiceDto)
      first!: unknown;
      @Field(TwiceDto)
      second!: unknown;
    }
    const b = new SchemaBuilder();
    b.of(HolderDto);
    b.of(TwiceDto);
    testMatch.same(Object.keys(b.defs).sort(), ['com.test.doc.Twice', 'com.test.doc.TwiceHolder']);
  });

  test('[doc-t125] a class without an FQN is warned about once, however often it is written', () => {
    class LooseDto {
      @Field('leyyo.core.PlainText')
      id!: string;
    }
    const lines = logger.$testCapture();
    new SchemaBuilder().of(LooseDto);
    new SchemaBuilder().of(generic(PageDto, LooseDto));
    testMatch.like(
      lines.filter((l) => l.error?.params?.['class'] === 'LooseDto'),
      [{ error: { code: 'leyyo.core.fqn.missing' } }],
    );
  });

  test('[doc-t126] a class the framework makes is named from its source, a generic of it too', () => {
    @Fqn('com.test.doc.Order')
    class Order {
      @Field('leyyo.core.PlainText')
      id!: string;
    }
    class View extends PartialType(Order) {
      @Field('leyyo.core.Integer | undefined')
      _revision?: number;
    }
    contractNames.derive(View, {
      name: (c) => `${c.nameOf(Order)}View`,
      origin: (c) => `the view of ${c.nameOf(Order)}`,
    });
    const b = new SchemaBuilder();
    testMatch.same(b.of(View), { $ref: '#/$defs/com.test.doc.OrderView' });
    testMatch.same(b.of(generic(PageDto, View)), {
      $ref: '#/$defs/PageDto_com.test.doc.OrderView',
    });
  });

  test('[doc-t127] a mapped type written as it is takes the namespace of its base', () => {
    @Fqn('com.test.doc.Draft')
    class Draft {
      @Field('leyyo.core.PlainText')
      id!: string;
    }
    const b = new SchemaBuilder();
    testMatch.same(b.of(PartialType(Draft)), { $ref: '#/$defs/com.test.doc.PartialDraft' });
    // Two calls of one mapping are one type, not a clash.
    testMatch.same(b.of(PartialType(Draft)), { $ref: '#/$defs/com.test.doc.PartialDraft' });
  });

  test('[doc-t114] a request leaves out read-only fields, an answer write-only ones', () => {
    @Fqn('com.test.doc.Member')
    @Example({ id: 'a1', login: 'alice', secret: 'hunter2' })
    class MemberDto {
      @ServerSet()
      @Field('leyyo.core.PlainText')
      id!: string;
      @Field('leyyo.core.PlainText')
      login!: string;
      @Example('hunter2')
      @Field('leyyo.core.PlainText')
      @Secret()
      secret!: string;
    }
    const requests = new SchemaBuilder();
    testMatch.same(
      requests.fields(MemberDto).map((f) => f.name),
      ['login', 'secret'],
    );
    requests.of(MemberDto);
    testMatch.like(requests.defs['com.test.doc.Member'], {
      required: ['login', 'secret'],
      examples: [{ login: 'alice', secret: 'hunter2' }],
    });
    const answers = new SchemaBuilder({ direction: 'output' });
    answers.of(MemberDto);
    const answer = answers.defs['com.test.doc.Member'];
    testMatch.like(answer, {
      required: ['id', 'login'],
      examples: [{ id: 'a1', login: 'alice' }],
    });
    testMatch.same(Object.keys(answer?.['properties'] ?? {}), ['id', 'login']);
    // The samples of each side leave them out too.
    const answerSample = new SampleBuilder(answers).of(
      { $ref: '#/$defs/com.test.doc.Member' },
      'account',
    ) as Record<string, unknown>;
    assert.ok(!('secret' in answerSample));
    assert.equal(typeof answerSample['id'], 'string');
    const requestSample = new SampleBuilder(requests).of(
      { $ref: '#/$defs/com.test.doc.Member' },
      'account',
    ) as Record<string, unknown>;
    assert.ok(!('id' in requestSample));
    assert.ok('secret' in requestSample);
  });

  test('[doc-t115] keepOtherSide keeps the fields of the other side, marked', () => {
    const answers = new SchemaBuilder({ direction: 'output', keepOtherSide: true });
    assert.equal(answers.keepsOtherSide, true);
    assert.equal(answers.direction, 'output');
    const password = answers.fields(CustomerDto).find((f) => f.name === 'password');
    testMatch.like(password?.schema, { writeOnly: true });
    answers.of(CustomerDto);
    const sample = new SampleBuilder(answers).of(
      { $ref: '#/$defs/com.test.doc.Customer' },
      'customer',
    ) as Record<string, unknown>;
    assert.ok('password' in sample);
  });

  test('[doc-t50] built-in types describe themselves; collections add their arguments', () => {
    const b = new SchemaBuilder();
    testMatch.same(b.of('Set<leyyo.core.PlainText>'), {
      type: 'array',
      uniqueItems: true,
      items: { type: 'string', minLength: 1 },
    });
    testMatch.same(b.of('Map<string, leyyo.core.Integer>'), {
      type: 'object',
      additionalProperties: { type: 'integer' },
    });
    testMatch.same(b.of("Record<'en' | 'tr', leyyo.core.PlainText>"), {
      type: 'object',
      propertyNames: { enum: ['en', 'tr'] },
      additionalProperties: { type: 'string', minLength: 1 },
    });
    testMatch.same(b.of('date'), { type: 'string', format: 'date-time' });
  });

  test('[doc-t51] scoped rules go into items, propertyNames and additionalProperties', () => {
    class Labels {
      @Field('leyyo.core.PlainText[] | null')
      @MaxLength.items(8)
      tags!: string[] | null;
      @Field('Record<string, string>')
      @MaxLength.keys(3)
      @MaxLength.values(20)
      names!: Record<string, string>;
      @Field('leyyo.core.Integer')
      @Port()
      port!: number;
    }
    const [tags, names, port] = new SchemaBuilder().fields(Labels);
    testMatch.same(tags?.schema, {
      anyOf: [
        { type: 'array', items: { type: 'string', minLength: 1, maxLength: 8 } },
        { const: null },
      ],
    });
    testMatch.same(names?.schema, {
      type: 'object',
      propertyNames: { maxLength: 3 },
      additionalProperties: { type: 'string', maxLength: 20 },
    });
    testMatch.same(port?.schema, { type: 'integer', minimum: 1, maximum: 65535 });
  });

  test('[doc-t52] the same keyword twice goes into allOf; rules without keywords are listed', () => {
    const Prefix = defineValidator<string>({
      fqn: 'com.test.doc.Prefix',
      message: 'Must start with {{prefix}}',
      check: () => undefined,
      properties: { 'json-schema': (prefix) => ({ pattern: `^${prefix}` }) },
    });
    const Suffix = defineValidator<string>({
      fqn: 'com.test.doc.Suffix',
      message: 'Must end with {{suffix}}',
      check: () => undefined,
      properties: { 'json-schema': (suffix) => ({ pattern: `${suffix}$` }) },
    });
    const Words = defineValidator<number>({
      fqn: 'com.test.doc.MaxWords',
      message: 'At most {{max}} words',
      check: () => undefined,
    });
    class Code {
      @Field('leyyo.core.PlainText')
      @Prefix('A')
      @Suffix('Z')
      @Words(3)
      code!: string;
    }
    testMatch.same(new SchemaBuilder().fields(Code)[0]?.schema, {
      type: 'string',
      minLength: 1,
      pattern: '^A',
      allOf: [{ pattern: 'Z$' }],
      'x-leyyo': { rules: [{ rule: 'com.test.doc.MaxWords', options: 3 }] },
    });
  });

  test('[doc-t226] class rules of a DTO go into its allOf; one without keywords is listed (doc-8)', () => {
    const NeedsOne = defineValidator<readonly string[], 'class'>({
      fqn: 'com.test.doc.NeedsOne',
      targets: ['class'],
      message: 'Must have one of {{names}}',
      check: () => undefined,
      properties: {
        'json-schema': (names, ctx) =>
          ctx.node.kind === 'ref' && ctx.node.name === 'object'
            ? { anyOf: names.map((n) => ({ required: [n] })) }
            : undefined,
      },
    });
    const NeedsAll = defineValidator<readonly string[], 'class'>({
      fqn: 'com.test.doc.NeedsAll',
      targets: ['class'],
      message: 'Must have {{names}}',
      check: () => undefined,
      properties: { 'json-schema': (names) => ({ required: names }) },
    });
    const Unwritten = defineValidator<number, 'class'>({
      fqn: 'com.test.doc.Unwritten',
      targets: ['class'],
      message: 'Never',
      check: () => undefined,
    });
    @Fqn('com.test.doc.Contact')
    @NeedsOne(['email', 'phone'])
    @NeedsAll(['email'])
    @Unwritten(2)
    class Contact {
      @Field('leyyo.core.PlainText')
      name!: string;
      @Field('leyyo.core.PlainText | undefined')
      email?: string;
      @Field('leyyo.core.PlainText | undefined')
      phone?: string;
    }
    const b = new SchemaBuilder();
    b.of(Contact);
    testMatch.like(b.defs['com.test.doc.Contact'], {
      type: 'object',
      // The fields' own required list stays as it is.
      required: ['name'],
      // Decorators apply from the bottom up.
      allOf: [
        { required: ['email'] },
        { anyOf: [{ required: ['email'] }, { required: ['phone'] }] },
      ],
      'x-leyyo': { rules: [{ rule: 'com.test.doc.Unwritten', options: 2 }] },
    });
  });

  test('[doc-t53] pipes speak for their side: a default makes an input field optional', () => {
    const Fallback = definePipe<string>({
      fqn: 'com.test.doc.Fallback',
      mode: 'beforeCast',
      transform: (value, fallback) => value ?? fallback,
      properties: {
        'json-schema': (fallback, ctx) =>
          ctx.direction === 'input' ? { default: fallback } : undefined,
      },
    });
    class Query {
      @Field('leyyo.core.PlainText')
      @Fallback('en')
      language!: string;
      @Field('leyyo.core.PlainText')
      @Secret()
      token!: string;
    }
    const input = new SchemaBuilder().fields(Query);
    testMatch.same(
      input.map((f) => [f.name, f.isRequired]),
      [
        ['language', false],
        ['token', true],
      ],
    );
    testMatch.like(input[0]?.schema, { default: 'en' });
    testMatch.like(input[1]?.schema, { writeOnly: true, 'x-leyyo': { pii: true } });
    const output = new SchemaBuilder({ direction: 'output' }).fields(Query);
    assert.ok(!('default' in (output[0]?.schema ?? {})));
    assert.equal(output[0]?.isRequired, true);
  });

  test('[doc-t54] urls, emails and hosts of leyyo/core keep what their validators check', () => {
    class Contact {
      @Field('string')
      @Url()
      site!: string;
      @Field('string')
      @Url({ protocols: ['https', 'git+ssh'] })
      repo!: string;
      @Field('string')
      @Email()
      email!: string;
      @Field('string')
      @Host()
      host!: string;
    }
    const [site, repo, email, host] = new SchemaBuilder().fields(Contact);
    testMatch.same(site?.schema, { type: 'string', format: 'uri' });
    testMatch.same(repo?.schema, { type: 'string', format: 'uri', pattern: '^(https|git\\+ssh):' });
    testMatch.same(email?.schema, { type: 'string', format: 'email' });
    testMatch.same(host?.schema, {
      type: 'string',
      anyOf: [{ format: 'hostname' }, { format: 'ipv4' }, { format: 'ipv6' }],
    });
    const pattern = new RegExp(String(repo?.schema['pattern']), 'u');
    assert.equal(
      ['https://a.example', 'git+ssh://host/repo'].every((v) => pattern.test(v)),
      true,
    );
    assert.equal(pattern.test('http://a.example'), false);
  });

  test('[doc-t55] pipes without keywords are listed in x-leyyo.pipes, on their own side', () => {
    const Trim = definePipe({
      fqn: 'com.test.doc.Trim',
      mode: 'beforeValidate',
      transform: (value) => (typeof value === 'string' ? value.trim() : value),
    });
    const Shorten = definePipe<number>({
      fqn: 'com.test.doc.Shorten',
      mode: 'response',
      transform: (value, max) => (typeof value === 'string' ? value.slice(0, max) : value),
    });
    class Note {
      @Field('leyyo.core.PlainText')
      @Trim()
      @Shorten(20)
      text!: string;
    }
    testMatch.same(new SchemaBuilder().fields(Note)[0]?.schema, {
      type: 'string',
      minLength: 1,
      'x-leyyo': { pipes: [{ pipe: 'com.test.doc.Trim', mode: 'beforeValidate' }] },
    });
    testMatch.same(new SchemaBuilder({ direction: 'output' }).fields(Note)[0]?.schema, {
      type: 'string',
      minLength: 1,
      'x-leyyo': { pipes: [{ pipe: 'com.test.doc.Shorten', mode: 'response', options: 20 }] },
    });
  });

  test('[doc-t170] a log pipe is never listed in x-leyyo.pipes, on either side', () => {
    const Mask = definePipe({
      fqn: 'com.test.doc.Mask',
      mode: 'log',
      transform: () => '***',
    });
    class Secretive {
      @Field('leyyo.core.PlainText')
      @Mask()
      code!: string;
    }
    for (const direction of ['input', 'output'] as const) {
      testMatch.same(new SchemaBuilder({ direction }).fields(Secretive)[0]?.schema, {
        type: 'string',
        minLength: 1,
      });
    }
  });

  test('[doc-t56] nameSuffix names the class definitions of a builder apart', () => {
    @Fqn('com.test.doc.Part')
    class Part {
      @Field('leyyo.core.PlainText')
      name!: string;
    }
    const builder = new SchemaBuilder({ nameSuffix: '.Response' });
    testMatch.same(builder.of(Part), { $ref: '#/$defs/com.test.doc.Part.Response' });
    testMatch.same(Object.keys(builder.defs), ['com.test.doc.Part.Response']);
  });

  test('[doc-t57] rule options that share an object are written; a class instance is left out', () => {
    const Shape = defineValidator<Record<string, unknown>>({
      fqn: 'com.test.doc.Shape',
      message: 'Wrong shape',
      check: () => undefined,
    });
    const shared = { max: 2 };
    class Box {
      @Field('leyyo.core.PlainText')
      @Shape({ at: new Date(0) })
      a!: string;
      @Field('leyyo.core.PlainText')
      @Shape({ left: shared, right: shared })
      b!: string;
    }
    const [a, b] = new SchemaBuilder().fields(Box);
    testMatch.same(leyyoKeyword.of(a?.schema)['rules'], [{ rule: 'com.test.doc.Shape' }]);
    testMatch.same(leyyoKeyword.of(b?.schema)['rules'], [
      { rule: 'com.test.doc.Shape', options: { left: { max: 2 }, right: { max: 2 } } },
    ]);
  });
});

// A validator that says a field is only sent, never read.
const readOnlySpec: ValidatorSpec<undefined> = {
  fqn: 'com.test.doc.ServerSet',
  message: 'Set by the server',
  check: () => undefined,
  properties: { 'json-schema': () => ({ readOnly: true, description: 'Set by the server' }) },
};
const ServerSet = defineValidator(readOnlySpec);

interface TestDocOptions extends ApiDocSetupOptions {
  readonly test?: { readonly flag: boolean };
}

class TestDocSetup extends ApiDocSetup<TestDocProvider, TestDocOptions> {}

class TestDocProvider extends ApiDocProvider<undefined> {
  readonly native = undefined;
  readonly mediaType = 'application/json';

  static create(name?: string): TestDocSetup {
    const factory: ProviderFactory<TestDocProvider, TestDocOptions> = (o, n) =>
      new TestDocProvider(n, o);
    return new TestDocSetup(name, factory);
  }

  protected constructor(name: string | undefined, options: Readonly<TestDocOptions>) {
    super('test-doc', name, options.doc);
  }

  /** How many times `prepare` ran: the hub declaration prepares before it builds. */
  prepared = 0;

  override prepare(): Promise<{ readonly isPartial: boolean }> {
    this.prepared++;
    return super.prepare();
  }

  document(): Readonly<Record<string, unknown>> {
    return { title: this.title, prepared: this.prepared };
  }
}

describe('api-doc area', () => {
  afterEach(() => {
    provider.$testClear('api-doc');
    provider.$testForgetPending();
  });

  test('[doc-t58] a provider takes the options of .doc(...), the application by default', () => {
    const doc = TestDocProvider.create()
      .doc({ path: '/doc.json', title: 'Orders', version: '2.0.0', description: 'All orders' })
      .attach();
    testMatch.same(
      [doc.area, doc.name, doc.path, doc.title, doc.version, doc.description],
      ['api-doc', 'test-doc', '/doc.json', 'Orders', '2.0.0', 'All orders'],
    );
    const plain = TestDocProvider.create('plain').attach();
    testMatch.same(
      [plain.path, plain.title, plain.version, plain.description],
      [undefined, systemInfo.name ?? 'api', systemInfo.version ?? '0.0.0', systemInfo.description],
    );
    assert.equal(provider.get(ApiDocProvider, 'plain'), plain);
  });

  test('[doc-t59] the area holds one provider per name; a path must look like one', () => {
    TestDocProvider.create().attach();
    assert.equal(
      testTool.codeOf(() => TestDocProvider.create().attach()),
      'leyyo.core.provider.duplicate-name',
    );
    assert.equal(
      testTool.codeOf(() => TestDocProvider.create('bad').doc({ path: 'doc.json' }).attach()),
      'leyyo.doc.invalid-path',
    );
    assert.equal(
      testTool.codeOf(() => TestDocProvider.create('twice').doc({}).doc({})),
      'leyyo.core.provider.repeated-option',
    );
  });

  test('[doc-t60] a document JSON cannot write, or a failing build, fails that request only; the next builds it again', async () => {
    let builds = 0;
    const route = apiDocServing.document('/infra/doc.json', () => {
      builds++;
      if (builds === 1) {
        throw new TypeError('the routes are not ready');
      }
      return { document: builds === 2 ? { example: 10n } : { example: '10' } };
    });
    const request = { headers: {}, query: {} };
    apiDocServing.$testReset();
    try {
      for (const expected of [1, 2]) {
        const failed = await route.handle(request);
        assert.equal(failed.status, 500);
        // The developer's text never leaves the process.
        testMatch.like(failed.body, { name: HIDDEN_ERROR_NAME, message: 'Internal error' });
        assert.equal(builds, expected);
      }
      const reply = await route.handle(request);
      assert.equal(reply.status, 200);
      testMatch.same(reply.body, { example: '10' });
      await route.handle(request);
      assert.equal(builds, 3);
      assert.throws(
        () => apiDocServing.text({ example: 10n }, '/infra/doc.json'),
        testMatch.error({ code: 'leyyo.doc.invalid-document' }),
      );
      assert.equal(apiDocServing.text({ a: [1] }, 'x', 2), '{\n  "a": [\n    1\n  ]\n}');
    } finally {
      apiDocServing.$testReset();
    }
  });
});

describe('hub', () => {
  test('[doc-t61] declares every API document of the service upstream, prepared first, nothing without one', async () => {
    const area = apiDocHub.area();
    assert.equal(area.name, 'api-doc');
    assert.equal(await area.declare?.(), undefined);
    TestDocProvider.create('hub-doc').doc({ path: '/infra/test.json', title: 'Orders' }).attach();
    try {
      testMatch.like(await area.declare?.(), {
        documents: [
          {
            name: 'hub-doc',
            tech: 'test-doc',
            mediaType: 'application/json',
            path: '/infra/test.json',
            document: { title: 'Orders', prepared: 1 },
          },
        ],
      });
    } finally {
      provider.$testClear('api-doc');
      provider.$testForgetPending();
    }
  });

  test('[doc-t62] joins the hub once', () => {
    const area = vi.spyOn(hub, 'area').mockImplementation(() => undefined);
    try {
      apiDocHub.join();
      apiDocHub.join();
      assert.equal(area.mock.calls.length, 1);
    } finally {
      area.mockRestore();
      apiDocHub.$testReset();
    }
  });

  test('[doc-t63] the text comes from .doc(...), else TITLE of the config, else the package', () => {
    const keys: Record<string, string> = { TITLE: 'Orders service' };
    config.load({
      sources: [testTool.source(keys)],
    });
    try {
      assert.equal(TestDocProvider.create('titled').attach().description, 'Orders service');
      const own = TestDocProvider.create('own').doc({ description: 'Mine' }).attach();
      assert.equal(own.description, 'Mine');
    } finally {
      config.$testReset();
    }
    assert.equal(TestDocProvider.create('plain').attach().description, systemInfo.description);
  });
});

describe('CLI entries', () => {
  const requestOf = (options: CliRequest['options'], dir = ''): CliRequest => ({
    contract: 1,
    command: 'openapi',
    words: [],
    options,
    project: { name: '@acme/orders-service', version: '1.4.2', description: 'Orders' },
    definitions: [{ kind: 'controller', name: 'X', dir, file: 'src/x.ts' }],
  });

  test('[doc-t64] the request comes from the leyyo CLI only, named by the first argument', () => {
    assert.throws(
      () => apiDocCli.request([]),
      testMatch.error({ code: 'leyyo.doc.cli.no-request' }),
    );
    const file = vitestKit
      .tempFolder({ 'request.json': JSON.stringify(requestOf({})) })
      .pathOf('request.json');
    assert.equal(apiDocCli.request([file]).project.name, '@acme/orders-service');
  });

  test('[doc-t65] flags and the options of .doc(...): the project, each replaced by its flag', () => {
    const request = requestOf({ out: 'x.json', title: 'Orders API', check: true });
    assert.equal(apiDocCli.flag(request, 'out'), 'x.json');
    assert.equal(apiDocCli.flag(request, 'missing'), undefined);
    assert.equal(apiDocCli.flag(request, 'check'), undefined);
    testMatch.same(apiDocCli.docOptions(request), {
      path: false,
      title: 'Orders API',
      version: '1.4.2',
      description: 'Orders',
    });
  });

  test('[doc-t66] loads the built files of the kinds asked for; a file not built is refused', async () => {
    const folder = vitestKit.tempFolder({});
    const request = requestOf({}, folder.path);
    await assert.rejects(
      apiDocCli.load(request, ['controller']),
      testMatch.error({ code: 'leyyo.doc.cli.not-built' }),
    );
    folder.write({ 'dist/x.js': 'globalThis.leyyoDocCliLoaded = true;\n' });
    assert.equal(await apiDocCli.load(request, ['listener']), 0);
    assert.equal(await apiDocCli.load(request, ['controller']), 1);
    assert.equal((globalThis as Record<string, unknown>)['leyyoDocCliLoaded'], true);
  });

  test('[doc-t67] writes the document to --out, else to stdout', () => {
    const out = vitestKit.tempFolder({}).pathOf('doc.json');
    apiDocCli.write(requestOf({ out }), { a: 1 });
    testMatch.same(JSON.parse(fs.readFileSync(out, 'utf8')), { a: 1 });
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      apiDocCli.write(requestOf({}), { b: 2 });
      assert.equal(String(write.mock.calls[0]?.[0]), '{\n  "b": 2\n}\n');
    } finally {
      write.mockRestore();
    }
  });
});

describe('package', () => {
  test('[doc-t68] sets its key on globalThis under the shared symbol', () => {
    assert.equal((globalThis as Record<symbol, unknown>)[Symbol.for('@leyyo/doc/registry')], true);
    assert.equal(packageGuard.has('@leyyo/doc'), true);
  });

  test('[doc-t69] importing it again throws the duplicate error with its name', async () => {
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    const error = await testTool.rejectionOf(import('@leyyo/doc'));
    assert.equal((error as DeveloperError).code, 'leyyo.core.package.duplicate');
    assert.equal((error as DeveloperError).params['packageName'], '@leyyo/doc');
  });
});

// A validator that gives its own samples, as the format validators of leyyo/rule-mono will.
const ibanSpec: ValidatorSpec<undefined> = {
  fqn: 'com.test.doc.IsIban',
  message: 'Not an IBAN',
  check: (value) => (typeof value === 'string' && /^[A-Z]{2}\d{2}/.test(value) ? undefined : {}),
  properties: {
    'json-schema': () => ({ pattern: '^[A-Z]{2}[0-9]{2}' }),
    sample: () => ({ values: ['TR330006100519786457841326', 'DE89370400440532013000'] }),
  },
};
const IsIban = defineValidator(ibanSpec);

const limitSpec = (fqn: string, keyword: string): ValidatorSpec<number> => ({
  fqn,
  message: 'Out of range',
  check: () => undefined,
  properties: { 'json-schema': (limit) => ({ [keyword]: limit }) },
});
const Min = defineValidator<number>(limitSpec('com.test.doc.Min', 'minimum'));
const Max = defineValidator<number>(limitSpec('com.test.doc.Max', 'maximum'));
const MinLengthOf = defineValidator<number>(limitSpec('com.test.doc.MinLength', 'minLength'));

/** A sample of a type, its definitions made by the same builder. */
function sampleOf(type: string, place = 'x', seed?: string): unknown {
  const schemas = new SchemaBuilder();
  const schema = schemas.of(type);
  return new SampleBuilder(schemas, seed === undefined ? {} : { seed }).of(schema, place);
}

describe('samples', () => {
  test('[doc-t70] formats, enums and constants', () => {
    assert.match(String(sampleOf('date')), /^2026-\d{2}-\d{2}T/);
    assert.ok(
      (["'draft'", "'active'"].map((v) => v.slice(1, -1)) as unknown[]).includes(
        sampleOf("'draft' | 'active'"),
      ),
    );
    assert.equal(sampleOf("'only'"), 'only');
    const schemas = new SchemaBuilder();
    const samples = new SampleBuilder(schemas);
    assert.match(
      String(samples.of({ type: 'string', format: 'uuid' }, 'a')),
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    assert.match(String(samples.of({ type: 'string', format: 'email' }, 'a')), /@example\.com$/);
    assert.match(String(samples.of({ type: 'string', format: 'ipv4' }, 'a')), /^192\.0\.2\./);
    assert.equal(samples.of({ enum: ['a', 'b', 'c'], not: { enum: ['a', 'b'] } }, 'a'), 'c');
  });

  test('[doc-t71] the same place gives the same value; other places and seeds others', () => {
    assert.equal(sampleOf('date', 'a'), sampleOf('date', 'a'));
    assert.notEqual(sampleOf('date', 'a'), sampleOf('date', 'b'));
    assert.notEqual(sampleOf('date', 'a'), sampleOf('date', 'a', 'other'));
    assert.notEqual(sampleOf('date', 'a', 'random'), sampleOf('date', 'a', 'random'));
  });

  test('[doc-t72] numbers and texts stay inside their limits', () => {
    const samples = new SampleBuilder(new SchemaBuilder());
    for (let index = 0; index < 50; index++) {
      const place = `n${String(index)}`;
      const int = samples.of({ type: 'integer', minimum: 5, maximum: 9 }, place) as number;
      assert.equal(Number.isInteger(int) && int >= 5 && int <= 9, true);
      const ex = samples.of({ type: 'integer', exclusiveMinimum: 0, exclusiveMaximum: 3 }, place);
      assert.ok(([1, 2] as unknown[]).includes(ex));
      const even = samples.of({ type: 'integer', minimum: 1, maximum: 9, multipleOf: 2 }, place);
      assert.ok(([2, 4, 6, 8] as unknown[]).includes(even));
      const low = samples.of({ type: 'number', maximum: -10 }, place) as number;
      assert.equal(low <= -10 && low >= -1010, true);
      const text = samples.of({ type: 'string', minLength: 30, maxLength: 32 }, place) as string;
      assert.equal(text.length >= 30 && text.length <= 32, true);
      assert.equal((samples.of({ type: 'string', maxLength: 3 }, place) as string).length, 3);
      // An email does not fit 5 characters: a plain text of the right length instead.
      const short = samples.of({ type: 'string', format: 'email', maxLength: 5 }, place);
      assert.ok((short as string).length <= 5);
    }
  });

  test('[doc-t73] arrays have 1 or 2 items inside their limits, unique when they must be', () => {
    const samples = new SampleBuilder(new SchemaBuilder());
    const counts = new Set<number>();
    for (let index = 0; index < 30; index++) {
      const place = `a${String(index)}`;
      const list = samples.of({ type: 'array', items: { type: 'integer' } }, place) as unknown[];
      counts.add(list.length);
      const many = samples.of({ type: 'array', minItems: 3, items: { type: 'string' } }, place);
      assert.equal((many as unknown[]).length, 3);
      const unique = samples.of(
        { type: 'array', minItems: 2, uniqueItems: true, items: { enum: ['x', 'y'] } },
        place,
      ) as unknown[];
      assert.equal(new Set(unique).size, 2);
    }
    testMatch.same([...counts].sort(), [1, 2]);
    testMatch.same(samples.of({ type: 'array', maxItems: 0, items: {} }, 'a'), []);
    testMatch.same(
      samples.of({ type: 'array', prefixItems: [{ const: 1 }, { const: 'b' }] }, 'a'),
      [1, 'b'],
    );
  });

  test('[doc-t74] unions pick a branch; null only alone; nothing known gives a plain value', () => {
    const kinds = new Set<string>();
    for (let index = 0; index < 30; index++) {
      kinds.add(typeof sampleOf('leyyo.core.PlainText | leyyo.core.Integer', `u${String(index)}`));
      assert.notEqual(sampleOf('date | null', `u${String(index)}`), null);
      assert.ok(
        ['string', 'number', 'boolean'].includes(typeof sampleOf('Unbound', `u${String(index)}`)),
      );
    }
    testMatch.same([...kinds].sort(), ['number', 'string']);
    assert.equal(sampleOf('null'), null);
  });

  test('[doc-t75] a DTO: examples first, then validator samples, secrets as stars, no loops', () => {
    @Example({ name: 'Acme' })
    @Fqn('com.test.doc.Account')
    class AccountDto {
      @Field('leyyo.core.PlainText')
      name!: string;
      @Field('leyyo.core.PlainText')
      @IsIban()
      iban!: string;
      @Field('leyyo.core.PlainText')
      @Secret()
      token!: string;
      @Field('leyyo.core.PlainText')
      @MinLengthOf(6)
      @Secret()
      pin!: string;
      @Example('red')
      @Example('blue')
      @Field('leyyo.core.PlainText[]')
      colors!: string[];
      @Field('leyyo.core.Integer')
      @Min(10)
      @Max(12)
      level!: number;
      @Field('com.test.doc.Account | undefined')
      parent?: AccountDto;
      @Field('com.test.doc.Account[]')
      children: AccountDto[] = [];
    }
    const schemas = new SchemaBuilder();
    const schema = schemas.of(AccountDto);
    const sample = new SampleBuilder(schemas).of(schema, 'x') as Record<string, unknown>;
    assert.equal(sample['name'], 'Acme');
    assert.ok(
      (['TR330006100519786457841326', 'DE89370400440532013000'] as unknown[]).includes(
        sample['iban'],
      ),
    );
    assert.equal(sample['token'], '****');
    assert.equal(sample['pin'], '******');
    testMatch.same(sample['colors'], ['red', 'blue']);
    assert.ok(([10, 11, 12] as unknown[]).includes(sample['level']));
    assert.ok(!('parent' in sample));
    testMatch.same(sample['children'], []);
    testMatch.like(schemas.defs['com.test.doc.Account'], {
      examples: [{ name: 'Acme' }],
      properties: { token: { format: 'password' } },
    });
  });
});

describe('test temp folders', () => {
  test('[doc-t76] each test file runs in a temp folder of its own, named after this repository', () => {
    assert.equal(testTemp.prefix, 'leyyo-test-doc-mono-');
    assert.equal(path.basename(os.tmpdir()).startsWith(testTemp.prefix), true);
  });

  test('[doc-t77] a run sweeps the folders of this repository left a day ago; the rest stay', () => {
    const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'outer-'));
    const old = path.join(outer, `${testTemp.prefix}old`);
    const fresh = path.join(outer, `${testTemp.prefix}new`);
    const other = path.join(outer, 'leyyo-test-other-mono-old');
    const file = path.join(outer, `${testTemp.prefix}file`);
    for (const folder of [old, fresh, other]) {
      fs.mkdirSync(path.join(folder, 'inner'), { recursive: true });
    }
    fs.writeFileSync(file, '');
    const twoDaysAgo = Date.now() / 1000 - 2 * 24 * 60 * 60;
    for (const item of [old, other, file]) {
      fs.utimesSync(item, twoDaysAgo, twoDaysAgo);
    }
    testMatch.same(testTemp.sweep(outer), [old]);
    testMatch.same(
      [old, fresh, other, file].map((p) => fs.existsSync(p)),
      [false, true, true, true],
    );
    testMatch.same(testTemp.sweep(path.join(outer, 'missing')), []);
    assert.equal(path.basename(testTemp.create(outer)).startsWith(testTemp.prefix), true);
  });

  test('[doc-t136] the files of a viewer are read through the asset source: a bundle on an edge runtime', async () => {
    packageAssets.useSource(
      new BundledAssetSource({
        'node_modules/viewer-dist/package.json': '{ "version": "1.0.0" }',
        'node_modules/viewer-dist/css/app.css': 'body {}',
      }),
    );
    apiDocServing.$testReset();
    try {
      const routes = apiDocServing.viewer({
        base: '/docs',
        page: '<html></html>',
        init: '',
        files: [
          {
            published: 'app.css',
            source: () =>
              apiDocServing.installedFile('viewer-dist', import.meta.url, 'css/app.css'),
            contentType: 'text/css',
          },
        ],
      });
      const file = routes[2];
      assert.ok(file !== undefined);
      const reply = await file.handle({ headers: {}, query: {} });
      assert.equal(reply.status, 200);
      assert.equal(new TextDecoder().decode(reply.body as Uint8Array), 'body {}');
      assert.throws(
        () => apiDocServing.installedFile('not-there', import.meta.url, 'x.js'),
        testMatch.error({ code: 'leyyo.doc.viewer.not-installed' }),
      );
    } finally {
      packageAssets.$testReset();
      apiDocServing.$testReset();
    }
  });

  test('[doc-t245] the fix of a viewer package that is not installed names leyyo.bundleFiles', () => {
    assert.throws(
      () => apiDocServing.installedFile('not-there', import.meta.url, 'x.js'),
      (e: unknown) => {
        const fix = String((e as { params?: { fix?: unknown } }).params?.fix);
        assert.ok(fix.includes('npm install not-there'), fix);
        assert.ok(fix.includes('leyyo.bundleFiles'), fix);
        assert.ok(fix.includes('"not-there"'), fix);
        return true;
      },
    );
  });
});

// leyyo-define:literal
const ITEMS = ['active', 'on-hold', 'legacy-hold', 'paused'] as const;
/** A status with values going away. */
type HoldStatus = (typeof ITEMS)[number];
const HoldStatusItems: readonly [HoldStatus, ...HoldStatus[]] = ITEMS;
defineLiteral(HoldStatusItems, 'com.test.doc.HoldStatus', {
  deprecated: {
    'legacy-hold': { since: '2.4', removeIn: '3.0', use: 'on-hold' },
    paused: { since: '2.5', removeIn: '3.0' },
  },
});

enum Priority {
  Low = 1,
  High = 2,
}
defineEnum(Priority, 'com.test.doc.Priority', {
  deprecated: { 1: { since: '2.1', removeIn: '3.0', use: '2' } },
});

class HoldDto {
  @Description('Where the order stands')
  @Field('com.test.doc.HoldStatus')
  status!: HoldStatus;

  @Field('com.test.doc.Priority | undefined')
  priority?: Priority;
}

describe('deprecated values', () => {
  test('[doc-t155] deprecated literal and enum values are listed in x-leyyo.deprecatedValues and the description; samples never pick them', () => {
    const schema = schemaOf(HoldDto) as {
      $defs: Record<string, { properties: Record<string, JsonSchema> }>;
    };
    const [def] = Object.values(schema.$defs);
    testMatch.same(def?.properties['status'], {
      enum: ['active', 'on-hold', 'legacy-hold', 'paused'],
      description:
        'Where the order stands\n\nDeprecated values: "legacy-hold" (since 2.4, removed in 3.0; use on-hold), "paused" (since 2.5, removed in 3.0).',
      [LEYYO_KEYWORD]: {
        deprecatedValues: [
          { value: 'legacy-hold', since: '2.4', removeIn: '3.0', use: 'on-hold' },
          { value: 'paused', since: '2.5', removeIn: '3.0' },
        ],
      },
    });
    // A numeric enum keeps its values as numbers; without a text of the field, the line alone.
    testMatch.same(def?.properties['priority'], {
      enum: [1, 2],
      description: 'Deprecated values: 1 (since 2.1, removed in 3.0; use 2).',
      [LEYYO_KEYWORD]: {
        deprecatedValues: [{ value: 1, since: '2.1', removeIn: '3.0', use: '2' }],
      },
    });
    // A literal without deprecated values is as before.
    testMatch.same(schemaOf("'draft' | 'active'")['enum'], ['draft', 'active']);
    // Every place gives a current value, unless only deprecated ones are left.
    const samples = new SampleBuilder(new SchemaBuilder());
    const status = def?.properties['status'] ?? {};
    for (const place of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      assert.ok(['active', 'on-hold'].includes(String(samples.of(status, place))));
    }
    assert.equal(samples.of(def?.properties['priority'] ?? {}, 'a'), 2);
    assert.equal(
      samples.of(
        {
          enum: ['x'],
          [LEYYO_KEYWORD]: { deprecatedValues: [{ value: 'x', since: '1.0', removeIn: '2.0' }] },
        },
        'a',
      ),
      'x',
    );
  });
});

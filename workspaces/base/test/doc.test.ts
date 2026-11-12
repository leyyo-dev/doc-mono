import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  config,
  definePipe,
  defineType,
  defineValidator,
  DeveloperError,
  Dto,
  Email,
  Exclude,
  Field,
  Fqn,
  generic,
  Host,
  hub,
  packageGuard,
  Pii,
  Port,
  provider,
  Secret,
  type ProviderFactory,
  systemInfo,
  Url,
  type TypeDef,
  type ValidatorSpec,
} from '@leyyo/core';
import {
  ApiDocProvider,
  apiDocCli,
  apiDocHub,
  ApiDocSetup,
  Deprecated,
  Description,
  docOf,
  Example,
  JSON_SCHEMA_DIALECT,
  SchemaBuilder,
  schemaOf,
  Summary,
  Tag,
  type ApiDocSetupOptions,
  type CliRequest,
  type JsonSchema,
} from '@leyyo/doc';

function thrown(fn: () => unknown): DeveloperError {
  try {
    fn();
  } catch (e) {
    if (e instanceof DeveloperError) {
      return e;
    }
    throw e;
  }
  throw new DeveloperError('test.nothing-thrown', 'Nothing was thrown');
}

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
const MaxLength = defineValidator(maxLengthSpec);

class AddressDto {
  @Description('The city, as the post writes it')
  @Example('Istanbul')
  @Example('Ankara')
  @Field('text')
  city!: string;

  @Field('text | undefined') zip?: string;
}

@Fqn('com.test.doc.Customer')
@Description('Someone who orders')
class CustomerDto {
  @Field('text') @MaxLength(40) @Pii() name!: string;
  @Field('com.test.doc.Iban | undefined') iban?: string;
  @Field(AddressDto) address!: AddressDto;
  @Field('text') @Exclude() password!: string;
  @Deprecated('use address') @Field('text | undefined') city?: string;
  @Field('com.test.doc.Customer | undefined') referrer?: CustomerDto;
}

@Dto({ params: ['T'] })
class PageDto<T> {
  @Field('T[]') items: T[] = [];
  @Field('integer') total = 0;
}

class Tagged {
  @Summary('Lists the orders')
  @Description('Only the caller’s orders')
  @Deprecated()
  @Tag('orders', 'reports')
  list(): void {
    // A member to decorate.
  }
}

describe('[1.1] doc decorators', () => {
  it('[1.1.1] docOf reads what the decorators say about a member', () => {
    expect(docOf(Tagged, 'list')).toEqual({
      summary: 'Lists the orders',
      description: 'Only the caller’s orders',
      examples: [],
      deprecated: true,
      tags: ['orders', 'reports'],
    });
  });

  it('[1.1.2] docOf of a class, of fields and of something without doc', () => {
    expect(docOf(CustomerDto).description).toBe('Someone who orders');
    expect(docOf(AddressDto, 'city').examples).toEqual(['Istanbul', 'Ankara']);
    expect(docOf(CustomerDto, 'city').deprecated).toBe('use address');
    expect(docOf(AddressDto, 'zip')).toEqual({ examples: [], tags: [] });
  });

  it('[1.1.3] a subclass that gives examples of a field replaces the parent ones', () => {
    class TownDto extends AddressDto {
      @Example('Bodrum')
      @Field('text')
      override city = '';
    }
    class PlainAddressDto extends AddressDto {}
    expect(docOf(TownDto, 'city').examples).toEqual(['Bodrum']);
    expect(docOf(PlainAddressDto, 'city').examples).toEqual(['Istanbul', 'Ankara']);
  });
});

describe('[1.2] schema', () => {
  it('[1.2.1] literals, arrays, tuples, unions and intersections', () => {
    const b = new SchemaBuilder();
    expect(b.of("'draft' | 'active'")).toEqual({ enum: ['draft', 'active'] });
    expect(b.of('[com.test.doc.Iban, 1]')).toEqual({
      type: 'array',
      prefixItems: [{ type: 'string', pattern: '^[A-Z]{2}[0-9]{2}' }, { const: 1 }],
      minItems: 2,
      maxItems: 2,
    });
    expect(b.of('com.test.doc.Iban[] | null')).toEqual({
      anyOf: [
        { type: 'array', items: { type: 'string', pattern: '^[A-Z]{2}[0-9]{2}' } },
        { const: null },
      ],
    });
    expect(b.of('com.test.doc.Iban | undefined')).toEqual({
      type: 'string',
      pattern: '^[A-Z]{2}[0-9]{2}',
    });
    expect(b.of('com.test.doc.Iban & unknown')).toEqual({
      allOf: [{ type: 'string', pattern: '^[A-Z]{2}[0-9]{2}' }, {}],
    });
    expect(b.of('Unbound')).toEqual({});
  });

  it('[1.2.2] a DTO becomes a definition with its fields, limits, doc and personal data', () => {
    const schema = schemaOf(CustomerDto);
    expect(schema).toMatchObject({
      $schema: JSON_SCHEMA_DIALECT,
      $ref: '#/$defs/com.test.doc.Customer',
    });
    const defs = schema['$defs'] as Record<string, JsonSchema>;
    expect(defs['com.test.doc.Customer']).toMatchObject({
      type: 'object',
      description: 'Someone who orders',
      required: ['name', 'address', 'password'],
      properties: {
        name: { maxLength: 40, 'x-pii': true },
        iban: { type: 'string', pattern: '^[A-Z]{2}[0-9]{2}' },
        password: { writeOnly: true },
        city: { deprecated: true },
        // A class that refers to itself is written once.
        referrer: { $ref: '#/$defs/com.test.doc.Customer' },
      },
    });
  });

  it('[1.2.3] a nested class without an FQN is found by the name leyyo/core gave it', () => {
    const defs = schemaOf(CustomerDto)['$defs'] as Record<string, JsonSchema>;
    const [address] = Object.entries(defs).filter(([name]) => name.startsWith('AddressDto'));
    expect(address?.[1]).toEqual({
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

  it('[1.2.4] a generic DTO gets one definition per set of arguments', () => {
    const b = new SchemaBuilder({ refPrefix: '#/components/schemas/' });
    const ref = b.of(generic(PageDto, AddressDto));
    const [name] = Object.keys(b.defs).filter((n) => n.startsWith('PageDto'));
    expect(name).toMatch(/^PageDto_\d+_AddressDto_\d+$/);
    expect(ref).toEqual({ $ref: `#/components/schemas/${name ?? ''}` });
    const page = b.defs[name ?? ''];
    expect(page?.['properties']).toMatchObject({
      items: { type: 'array', items: { $ref: expect.stringMatching(/AddressDto/) as unknown } },
    });
  });

  it('[1.2.5] fields lists the fields of a class with whether they are required', () => {
    const fields = new SchemaBuilder().fields(AddressDto);
    expect(fields.map((f) => [f.name, f.isRequired])).toEqual([
      ['city', true],
      ['zip', false],
    ]);
  });
  it('[1.2.6] a validator wins over the keywords of the field', () => {
    class Stamped {
      @Description('When it was made') @ServerSet() @Field('text') createdAt!: string;
      @Field('com.test.doc.Iban') @MaxLength(4) iban!: string;
    }
    const fields = new SchemaBuilder().fields(Stamped);
    expect(fields[0]?.schema).toMatchObject({ readOnly: true, description: 'Set by the server' });
    expect(fields[1]?.schema).toMatchObject({ type: 'string', maxLength: 4 });
  });

  it('[1.2.7] read-only and write-only at once is a developer error', () => {
    class Broken {
      @ServerSet() @Exclude() @Field('text') token!: string;
    }
    expect(thrown(() => new SchemaBuilder().fields(Broken)).code).toBe(
      'leyyo.doc.read-write-conflict',
    );
  });

  it('[1.2.8] built-in types describe themselves; collections add their arguments', () => {
    const b = new SchemaBuilder();
    expect(b.of('Set<text>')).toEqual({
      type: 'array',
      uniqueItems: true,
      items: { type: 'string', minLength: 1 },
    });
    expect(b.of('Map<string, integer>')).toEqual({
      type: 'object',
      additionalProperties: { type: 'integer' },
    });
    expect(b.of("Record<'en' | 'tr', text>")).toEqual({
      type: 'object',
      propertyNames: { enum: ['en', 'tr'] },
      additionalProperties: { type: 'string', minLength: 1 },
    });
    expect(b.of('date')).toEqual({ type: 'string', format: 'date-time' });
  });

  it('[1.2.9] scoped rules go into items, propertyNames and additionalProperties', () => {
    class Labels {
      @Field('text[] | null') @MaxLength.items(8) tags!: string[] | null;
      @Field('Record<string, string>')
      @MaxLength.keys(3)
      @MaxLength.values(20)
      names!: Record<string, string>;
      @Field('integer') @Port() port!: number;
    }
    const [tags, names, port] = new SchemaBuilder().fields(Labels);
    expect(tags?.schema).toEqual({
      anyOf: [
        { type: 'array', items: { type: 'string', minLength: 1, maxLength: 8 } },
        { const: null },
      ],
    });
    expect(names?.schema).toEqual({
      type: 'object',
      propertyNames: { maxLength: 3 },
      additionalProperties: { type: 'string', maxLength: 20 },
    });
    expect(port?.schema).toEqual({ type: 'integer', minimum: 1, maximum: 65535 });
  });

  it('[1.2.10] the same keyword twice goes into allOf; rules without keywords are listed', () => {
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
      @Field('text') @Prefix('A') @Suffix('Z') @Words(3) code!: string;
    }
    expect(new SchemaBuilder().fields(Code)[0]?.schema).toEqual({
      type: 'string',
      minLength: 1,
      pattern: '^A',
      allOf: [{ pattern: 'Z$' }],
      'x-leyyo-rules': [{ rule: 'com.test.doc.MaxWords', options: 3 }],
    });
  });

  it('[1.2.11] pipes speak for their side: a default makes an input field optional', () => {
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
      @Field('text') @Fallback('en') language!: string;
      @Field('text') @Secret() token!: string;
    }
    const input = new SchemaBuilder().fields(Query);
    expect(input.map((f) => [f.name, f.isRequired])).toEqual([
      ['language', false],
      ['token', true],
    ]);
    expect(input[0]?.schema).toMatchObject({ default: 'en' });
    expect(input[1]?.schema).toMatchObject({ writeOnly: true, 'x-pii': true });
    const output = new SchemaBuilder({ direction: 'output' }).fields(Query);
    expect(output[0]?.schema).not.toHaveProperty('default');
    expect(output[0]?.isRequired).toBe(true);
  });

  it('[1.2.12] urls, emails and hosts of leyyo/core keep what their validators check', () => {
    class Contact {
      @Field('string') @Url() site!: string;
      @Field('string') @Url({ protocols: ['https', 'git+ssh'] }) repo!: string;
      @Field('string') @Email() email!: string;
      @Field('string') @Host() host!: string;
    }
    const [site, repo, email, host] = new SchemaBuilder().fields(Contact);
    expect(site?.schema).toEqual({ type: 'string', format: 'uri' });
    expect(repo?.schema).toEqual({ type: 'string', format: 'uri', pattern: '^(https|git\\+ssh):' });
    expect(email?.schema).toEqual({ type: 'string', format: 'email' });
    expect(host?.schema).toEqual({
      type: 'string',
      anyOf: [{ format: 'hostname' }, { format: 'ipv4' }, { format: 'ipv6' }],
    });
    const pattern = new RegExp(String(repo?.schema['pattern']), 'u');
    expect(['https://a.example', 'git+ssh://host/repo'].every((v) => pattern.test(v))).toBe(true);
    expect(pattern.test('http://a.example')).toBe(false);
  });

  it('[1.2.13] pipes without keywords are listed in x-leyyo-pipes, on their own side', () => {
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
      @Field('text') @Trim() @Shorten(20) text!: string;
    }
    expect(new SchemaBuilder().fields(Note)[0]?.schema).toEqual({
      type: 'string',
      minLength: 1,
      'x-leyyo-pipes': [{ pipe: 'com.test.doc.Trim', mode: 'beforeValidate' }],
    });
    expect(new SchemaBuilder({ direction: 'output' }).fields(Note)[0]?.schema).toEqual({
      type: 'string',
      minLength: 1,
      'x-leyyo-pipes': [{ pipe: 'com.test.doc.Shorten', mode: 'response', options: 20 }],
    });
  });

  it('[1.2.14] nameSuffix names the class definitions of a builder apart', () => {
    @Fqn('com.test.doc.Part')
    class Part {
      @Field('text') name!: string;
    }
    const builder = new SchemaBuilder({ nameSuffix: '.Response' });
    expect(builder.of(Part)).toEqual({ $ref: '#/$defs/com.test.doc.Part.Response' });
    expect(Object.keys(builder.defs)).toEqual(['com.test.doc.Part.Response']);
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

  document(): Readonly<Record<string, unknown>> {
    return { title: this.title };
  }
}

describe('[1.3] api-doc area', () => {
  afterEach(() => {
    provider.$testClear('api-doc');
    provider.$testForgetPending();
  });

  it('[1.3.1] a provider takes the options of .doc(...), the application by default', () => {
    const doc = TestDocProvider.create()
      .doc({ path: '/doc.json', title: 'Orders', version: '2.0.0', description: 'All orders' })
      .attach();
    expect([doc.area, doc.name, doc.path, doc.title, doc.version, doc.description]).toEqual([
      'api-doc',
      'test-doc',
      '/doc.json',
      'Orders',
      '2.0.0',
      'All orders',
    ]);
    const plain = TestDocProvider.create('plain').attach();
    expect([plain.path, plain.title, plain.version, plain.description]).toEqual([
      undefined,
      systemInfo.name ?? 'api',
      systemInfo.version ?? '0.0.0',
      systemInfo.description,
    ]);
    expect(provider.get(ApiDocProvider, 'plain')).toBe(plain);
  });

  it('[1.3.2] the area holds one provider per name; a path must look like one', () => {
    TestDocProvider.create().attach();
    expect(thrown(() => TestDocProvider.create().attach()).code).toBe(
      'leyyo.core.provider.duplicate-name',
    );
    expect(
      thrown(() => TestDocProvider.create('bad').doc({ path: 'doc.json' }).attach()).code,
    ).toBe('leyyo.doc.invalid-path');
    expect(thrown(() => TestDocProvider.create('twice').doc({}).doc({})).code).toBe(
      'leyyo.core.provider.repeated-option',
    );
  });
});

describe('[1.5] hub', () => {
  it('[1.5.1] declares every API document of the service upstream, nothing without one', () => {
    const area = apiDocHub.area();
    expect(area.name).toBe('api-doc');
    expect(area.declare?.()).toBeUndefined();
    TestDocProvider.create('hub-doc').doc({ path: '/infra/test.json', title: 'Orders' }).attach();
    try {
      expect(area.declare?.()).toMatchObject({
        documents: [
          {
            name: 'hub-doc',
            tech: 'test-doc',
            mediaType: 'application/json',
            path: '/infra/test.json',
            document: { title: 'Orders' },
          },
        ],
      });
    } finally {
      provider.$testClear('api-doc');
      provider.$testForgetPending();
    }
  });

  it('[1.5.2] joins the hub once', () => {
    const area = vi.spyOn(hub, 'area').mockImplementation(() => undefined);
    try {
      apiDocHub.join();
      apiDocHub.join();
      expect(area).toHaveBeenCalledTimes(1);
    } finally {
      area.mockRestore();
      apiDocHub.$testReset();
    }
  });

  it('[1.3.3] the text comes from .doc(...), else TITLE of the config, else the package', () => {
    const keys: Record<string, string> = { TITLE: 'Orders service' };
    config.load({
      sources: [{ name: 'test', keys: () => Object.keys(keys), get: (key) => keys[key] }],
    });
    try {
      expect(TestDocProvider.create('titled').attach().description).toBe('Orders service');
      const own = TestDocProvider.create('own').doc({ description: 'Mine' }).attach();
      expect(own.description).toBe('Mine');
    } finally {
      config.$testReset();
    }
    expect(TestDocProvider.create('plain').attach().description).toBe(systemInfo.description);
  });
});

describe('[1.6] CLI entries', () => {
  const requestOf = (args: readonly string[], dir = ''): CliRequest => ({
    command: 'openapi',
    args,
    project: { name: '@acme/orders-service', version: '1.4.2', description: 'Orders' },
    definitions: [{ kind: 'controller', name: 'X', dir, file: 'src/x.ts' }],
  });

  it('[1.6.1] the request comes from the leyyo CLI only', () => {
    vi.stubEnv('LEYYO_CLI_REQUEST', '');
    try {
      expect(() => apiDocCli.request()).toThrow(
        expect.objectContaining({ code: 'leyyo.doc.cli.no-request' }) as Error,
      );
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leyyo-doc-cli-'));
      const file = path.join(dir, 'request.json');
      fs.writeFileSync(file, JSON.stringify(requestOf([])));
      vi.stubEnv('LEYYO_CLI_REQUEST', file);
      expect(apiDocCli.request().project.name).toBe('@acme/orders-service');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('[1.6.2] flags and the options of .doc(...): the project, each replaced by its flag', () => {
    const request = requestOf(['--out', 'x.json', '--title=Orders API']);
    expect(apiDocCli.flag(request, 'out')).toBe('x.json');
    expect(apiDocCli.flag(request, 'missing')).toBeUndefined();
    expect(apiDocCli.docOptions(request)).toEqual({
      path: false,
      title: 'Orders API',
      version: '1.4.2',
      description: 'Orders',
    });
  });

  it('[1.6.3] loads the built files of the kinds asked for; a file not built is refused', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leyyo-doc-cli-'));
    const request = requestOf([], dir);
    await expect(apiDocCli.load(request, ['controller'])).rejects.toThrow(
      expect.objectContaining({ code: 'leyyo.doc.cli.not-built' }) as Error,
    );
    fs.mkdirSync(path.join(dir, 'dist'));
    fs.writeFileSync(path.join(dir, 'dist', 'x.js'), 'globalThis.leyyoDocCliLoaded = true;\n');
    expect(await apiDocCli.load(request, ['listener'])).toBe(0);
    expect(await apiDocCli.load(request, ['controller'])).toBe(1);
    expect((globalThis as Record<string, unknown>)['leyyoDocCliLoaded']).toBe(true);
  });

  it('[1.6.4] writes the document to --out, else to stdout', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leyyo-doc-cli-'));
    const out = path.join(dir, 'doc.json');
    apiDocCli.write(requestOf(['--out', out]), { a: 1 });
    expect(JSON.parse(fs.readFileSync(out, 'utf8'))).toEqual({ a: 1 });
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      apiDocCli.write(requestOf([]), { b: 2 });
      expect(String(write.mock.calls[0]?.[0])).toBe('{\n  "b": 2\n}\n');
    } finally {
      write.mockRestore();
    }
  });
});

describe('[1.4] package', () => {
  it('[1.4.1] sets its key on globalThis under the shared symbol', () => {
    expect((globalThis as Record<symbol, unknown>)[Symbol.for('@leyyo/doc/registry')]).toBe(true);
    expect(packageGuard.has('@leyyo/doc')).toBe(true);
  });

  it('[1.4.2] importing it again throws the duplicate error with its name', async () => {
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    const error = await import('@leyyo/doc').then(
      () => undefined,
      (e: unknown) => e,
    );
    expect((error as DeveloperError).code).toBe('leyyo.core.package.duplicate');
    expect((error as DeveloperError).params['packageName']).toBe('@leyyo/doc');
  });
});

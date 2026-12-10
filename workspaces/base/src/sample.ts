import type { PropertyDirection, TypeInput } from '@leyyo/core';
import { leyyoKeyword } from './leyyo-keyword.ts';
import { SchemaBuilder, type JsonSchema } from './schema.ts';

/** Options of a `SampleBuilder`. */
export interface SampleBuilderOptions {
  /**
   * Mixed into the seed of every value, so another seed gives other values; `''` by default.
   * `'random'` gives new values on every build (mock servers, test data), never for documents.
   */
  readonly seed?: string;
}

/** A small generator of numbers, seeded with the place of a value. */
class SampleRandom {
  private _state: number;

  constructor(seed: string) {
    // FNV-1a of the seed, then mulberry32.
    let hash = 0x811c9dc5;
    for (let index = 0; index < seed.length; index++) {
      hash ^= seed.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    this._state = hash >>> 0;
  }

  /** A number in `[0, 1)`. */
  next(): number {
    this._state = (this._state + 0x6d2b79f5) >>> 0;
    let t = this._state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** An integer in `[min, max]`. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** One of the items; `undefined` when there are none. */
  pick<T>(items: readonly T[]): T | undefined {
    return items.length === 0 ? undefined : items[this.int(0, items.length - 1)];
  }

  /** A text of lowercase letters and digits. */
  text(length: number): string {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    return Array.from({ length }, () => chars.charAt(this.int(0, chars.length - 1))).join('');
  }

  /** Hexadecimal digits. */
  hex(length: number): string {
    return Array.from({ length }, () => this.int(0, 15).toString(16)).join('');
  }
}

/** Given back when a place has no value (a class met again inside itself). */
const NONE: unique symbol = Symbol('leyyo.doc.sample.none');

const FIRST_NAMES = ['alice', 'bob', 'carol', 'dave', 'erin', 'frank'];
const WORDS = ['alpha', 'beta', 'gamma', 'delta', 'omega', 'sigma'];
/** 2026-01-01T00:00:00Z: the dates of samples are around it, so builds stay the same. */
const BASE_TIME = Date.UTC(2026, 0, 1);
const DAY_MS = 86_400_000;

/**
 * Values of the standard formats of JSON Schema; reserved names only (RFC 2606, RFC 5737).
 * @see RFC 2606
 * @see RFC 5737
 */
const FORMATS: Readonly<Record<string, (r: SampleRandom) => string>> = {
  uuid: (r) =>
    `${r.hex(8)}-${r.hex(4)}-4${r.hex(3)}-${(8 + r.int(0, 3)).toString(16)}${r.hex(3)}-${r.hex(12)}`,
  email: (r) => `${r.pick(FIRST_NAMES) ?? 'user'}@example.com`,
  'date-time': (r) => new Date(BASE_TIME + r.int(0, 365 * DAY_MS)).toISOString(),
  date: (r) => new Date(BASE_TIME + r.int(0, 365) * DAY_MS).toISOString().slice(0, 10),
  time: (r) => new Date(BASE_TIME + r.int(0, DAY_MS - 1)).toISOString().slice(11, 19) + 'Z',
  duration: (r) => `PT${String(r.int(1, 59))}M`,
  hostname: (r) => `${r.pick(WORDS) ?? 'api'}.example.com`,
  ipv4: (r) => `192.0.2.${String(r.int(1, 254))}`,
  ipv6: (r) => `2001:db8::${r.hex(4)}`,
  uri: (r) => `https://example.com/${r.pick(WORDS) ?? 'items'}`,
  'uri-reference': (r) => `/${r.pick(WORDS) ?? 'items'}`,
  regex: () => '^[a-z]+$',
  password: () => '****',
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const numberOf = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/**
 * Makes sample values of the schemas a `SchemaBuilder` wrote: for the `example`s of a document.
 * A value looks random but is the same in every build: it is seeded with its place
 * (`com.test.Order.items[1].id`). The developer's `@Example` wins, then the samples of the
 * validators and types, the standard formats, `const` and `enum`, and last the type with its
 * limits (`minimum`, `maxLength`, `minItems`, ...). See `docs/design.md`, "Samples".
 */
export class SampleBuilder {
  private readonly _schemas: SchemaBuilder;
  private readonly _seed: string;
  /** The definitions being made, to stop at a class met again inside itself. */
  private readonly _visiting = new Set<string>();

  constructor(schemas: SchemaBuilder, options: SampleBuilderOptions = {}) {
    this._schemas = schemas;
    const seed = options.seed ?? '';
    this._seed = seed === 'random' ? String(Math.random()) : seed;
  }

  /**
   * A sample of a schema the builder wrote (or a schema made of its parts, such as a request
   * body). `place` names where the value is (`Orders.list.limit`); it seeds the value.
   * `undefined` when there is none: a class inside itself, or `undefined` as the only type.
   */
  of(schema: JsonSchema, place: string): unknown {
    const value = this._value(schema, place);
    return value === NONE ? undefined : value;
  }

  private _value(schema: JsonSchema, place: string): unknown {
    const random = new SampleRandom(`${this._seed}|${place}`);
    const ref = schema['$ref'];
    if (typeof ref === 'string') {
      return this._ref(ref, place);
    }
    const examples = schema['examples'];
    if (Array.isArray(examples) && examples.length > 0) {
      return this._example(schema, examples as unknown[], place, random);
    }
    if ('const' in schema) {
      return schema['const'];
    }
    const enumValues = schema['enum'];
    if (Array.isArray(enumValues)) {
      const allowed = this._allowed(schema, enumValues as unknown[]);
      // A sample never shows a value that is going away, unless only such values are left.
      const current = this._current(schema, allowed);
      const pool = current.length === 0 ? allowed : current;
      return pool.length === 0 ? enumValues[0] : random.pick(pool);
    }
    const branches = schema['anyOf'] ?? schema['oneOf'];
    if (Array.isArray(branches) && branches.length > 0) {
      return this._branch(schema, branches as JsonSchema[], place, random);
    }
    const allOf = schema['allOf'];
    if (Array.isArray(allOf) && allOf.length > 0) {
      return this._value(this._joined(schema, allOf as JsonSchema[]), place);
    }
    return this._typed(schema, this._typeOf(schema, random), place, random);
  }

  /** The definition behind a `$ref`, seeded by its name (and its item index), not its place. */
  private _ref(ref: string, place: string): unknown {
    const name = ref.slice(ref.lastIndexOf('/') + 1);
    const def = this._schemas.defs[name];
    if (def === undefined || this._visiting.has(name)) {
      return NONE;
    }
    const item = /\[\d+\]$/.exec(place)?.[0] ?? '';
    this._visiting.add(name);
    try {
      return this._value(def, `${name}${item}`);
    } finally {
      this._visiting.delete(name);
    }
  }

  /**
   * The developer's examples: one of them; on an array field, examples that are not arrays are
   * its items; an object example lies over a generated object, so what it leaves out is filled.
   */
  private _example(
    schema: JsonSchema,
    examples: readonly unknown[],
    place: string,
    random: SampleRandom,
  ): unknown {
    const rest: Record<string, unknown> = { ...schema };
    delete rest['examples'];
    if (schema['type'] === 'array' && !examples.some((e) => Array.isArray(e))) {
      // Every example, as many as the array may hold.
      const [, high] = this._countOf(schema, examples.length);
      return examples.slice(0, high);
    }
    const chosen = random.pick(examples);
    if (isObject(chosen) && schema['type'] === 'object') {
      const made = this._value(rest, place);
      return isObject(made) ? { ...made, ...chosen } : chosen;
    }
    return chosen;
  }

  /** The values that `x-leyyo.deprecatedValues` does not list. */
  private _current(schema: JsonSchema, values: readonly unknown[]): readonly unknown[] {
    const listed = leyyoKeyword.of(schema)['deprecatedValues'];
    if (!Array.isArray(listed)) {
      return values;
    }
    const deprecated = (listed as unknown[]).map((i) =>
      JSON.stringify(isObject(i) ? i['value'] : undefined),
    );
    return values.filter((v) => !deprecated.includes(JSON.stringify(v)));
  }

  /** The values `not: { enum }` and `not: { const }` leave. */
  private _allowed(schema: JsonSchema, values: readonly unknown[]): readonly unknown[] {
    const not = schema['not'];
    if (!isObject(not)) {
      return values;
    }
    const banned = Array.isArray(not['enum'])
      ? (not['enum'] as unknown[])
      : 'const' in not
        ? [not['const']]
        : [];
    return values.filter((v) => !banned.some((b) => JSON.stringify(b) === JSON.stringify(v)));
  }

  /** One branch of a union, the schema's own keywords kept; `null` only when it is the only one. */
  private _branch(
    schema: JsonSchema,
    branches: readonly JsonSchema[],
    place: string,
    random: SampleRandom,
  ): unknown {
    const isNull = (b: JsonSchema): boolean => b['const'] === null || b['type'] === 'null';
    const values = branches.filter((b) => !isNull(b));
    const chosen = random.pick(values.length === 0 ? branches : values) ?? {};
    const rest: Record<string, unknown> = { ...schema };
    delete rest['anyOf'];
    delete rest['oneOf'];
    // A `$ref` branch keeps its identity: the definition is looked up by name.
    if (typeof chosen['$ref'] === 'string') {
      return this._value(chosen, place);
    }
    const joined = this._joined(rest, [chosen]);
    const samples = this._schemas.samplesOf(chosen);
    return samples.length === 0
      ? this._value(joined, place)
      : this._typed(joined, this._typeOf(joined, random), place, random, samples);
  }

  /** The keywords of `allOf` members (or a branch) on top of a schema; a `$ref` is resolved. */
  private _joined(schema: JsonSchema, members: readonly JsonSchema[]): JsonSchema {
    const joined: Record<string, unknown> = { ...schema };
    delete joined['allOf'];
    for (const member of members) {
      const ref = member['$ref'];
      const resolved =
        typeof ref === 'string'
          ? (this._schemas.defs[ref.slice(ref.lastIndexOf('/') + 1)] ?? {})
          : member;
      Object.assign(joined, resolved);
    }
    return joined;
  }

  /** The JSON type of a schema; one of a list (`['string', 'null']`), a guess without one. */
  private _typeOf(schema: JsonSchema, random: SampleRandom): string {
    const type = schema['type'];
    if (typeof type === 'string') {
      return type;
    }
    if (Array.isArray(type)) {
      const types = (type as unknown[]).filter((t): t is string => typeof t === 'string');
      return random.pick(types.filter((t) => t !== 'null')) ?? random.pick(types) ?? 'string';
    }
    if ('properties' in schema || 'additionalProperties' in schema) {
      return 'object';
    }
    if ('items' in schema || 'prefixItems' in schema) {
      return 'array';
    }
    if (typeof schema['format'] === 'string' || 'minLength' in schema || 'pattern' in schema) {
      return 'string';
    }
    if ('minimum' in schema || 'maximum' in schema) {
      return 'number';
    }
    // Nothing known (an unbound type parameter): a plain value.
    return random.pick(['string', 'number', 'boolean']) ?? 'string';
  }

  private _typed(
    schema: JsonSchema,
    type: string,
    place: string,
    random: SampleRandom,
    samples: readonly unknown[] = this._schemas.samplesOf(schema),
  ): unknown {
    switch (type) {
      case 'null':
        return null;
      case 'boolean':
        return random.next() < 0.5;
      case 'integer':
      case 'number':
        return this._number(schema, type === 'integer', random, samples);
      case 'array':
        return this._array(schema, place, random);
      case 'object':
        return this._object(schema, place, random);
      default:
        return this._string(schema, random, samples);
    }
  }

  private _number(
    schema: JsonSchema,
    isInteger: boolean,
    random: SampleRandom,
    samples: readonly unknown[],
  ): number {
    const minimum = numberOf(schema['minimum']);
    const maximum = numberOf(schema['maximum']);
    const exclusiveMinimum = numberOf(schema['exclusiveMinimum']);
    const exclusiveMaximum = numberOf(schema['exclusiveMaximum']);
    const step = isInteger ? 1 : 0.01;
    const lows = [minimum, exclusiveMinimum === undefined ? undefined : exclusiveMinimum + step];
    const highs = [maximum, exclusiveMaximum === undefined ? undefined : exclusiveMaximum - step];
    const low = Math.max(...lows.filter((v) => v !== undefined));
    const high = Math.min(...highs.filter((v) => v !== undefined));
    const from = Number.isFinite(low) ? low : Number.isFinite(high) ? high - 1000 : 1;
    const to = Number.isFinite(high) ? high : from + 999;
    const fitting = samples.filter(
      (s): s is number => typeof s === 'number' && s >= from && s <= to,
    );
    if (fitting.length > 0) {
      return random.pick(fitting) ?? from;
    }
    const multipleOf = numberOf(schema['multipleOf']) ?? (isInteger ? 1 : undefined);
    if (multipleOf !== undefined && multipleOf > 0) {
      const first = Math.ceil(from / multipleOf);
      const last = Math.floor(to / multipleOf);
      // Rounded, so `0.1 * 3` reads `0.3`.
      return last < first ? from : Number((random.int(first, last) * multipleOf).toFixed(10));
    }
    return Math.round((from + random.next() * (to - from)) * 100) / 100;
  }

  private _string(schema: JsonSchema, random: SampleRandom, samples: readonly unknown[]): string {
    const minLength = numberOf(schema['minLength']) ?? 0;
    const maxLength = numberOf(schema['maxLength']) ?? Number.POSITIVE_INFINITY;
    const fits = (s: unknown): s is string =>
      typeof s === 'string' && s.length >= minLength && s.length <= maxLength;
    const format = typeof schema['format'] === 'string' ? schema['format'] : undefined;
    if (format === 'password') {
      return '*'.repeat(Math.min(Math.max(4, minLength), maxLength));
    }
    const fitting = samples.filter(fits);
    if (fitting.length > 0) {
      return random.pick(fitting) ?? '';
    }
    const made = format === undefined ? undefined : FORMATS[format]?.(random);
    if (fits(made)) {
      return made;
    }
    if (schema['contentEncoding'] === 'base64') {
      return btoa(random.text(9));
    }
    const length = Math.min(Math.max(random.int(8, 24), minLength), maxLength);
    return random.text(length);
  }

  /** How many items: 1 or 2 (or `wanted`), inside `minItems` / `maxItems`. */
  private _countOf(schema: JsonSchema, wanted = 2): readonly [number, number] {
    const minItems = numberOf(schema['minItems']) ?? 0;
    const maxItems = numberOf(schema['maxItems']) ?? Number.POSITIVE_INFINITY;
    const low = Math.min(Math.max(1, minItems), maxItems);
    const high = Math.min(Math.max(low, wanted), maxItems);
    return [low, Math.max(low, high)];
  }

  private _array(schema: JsonSchema, place: string, random: SampleRandom): unknown {
    const prefixItems = schema['prefixItems'];
    if (Array.isArray(prefixItems)) {
      return (prefixItems as JsonSchema[]).map((item, index) =>
        this._value(item, `${place}[${String(index)}]`),
      );
    }
    const items = isObject(schema['items']) ? (schema['items'] as JsonSchema) : {};
    const [low, high] = this._countOf(schema);
    const count = random.int(low, high);
    const values: unknown[] = [];
    const seen = new Set<string>();
    for (let index = 0, tries = 0; values.length < count && tries < count + 5; tries++) {
      // A try again moves the seed, so a unique list does not repeat its values.
      const value = this._value(
        items,
        `${place}[${String(index)}]${tries > index ? `~${String(tries)}` : ''}`,
      );
      if (value === NONE) {
        break;
      }
      const key = JSON.stringify(value);
      if (schema['uniqueItems'] === true && seen.has(key)) {
        continue;
      }
      seen.add(key);
      values.push(value);
      index++;
    }
    return values;
  }

  private _object(schema: JsonSchema, place: string, random: SampleRandom): unknown {
    const result: Record<string, unknown> = {};
    const properties = isObject(schema['properties'])
      ? (schema['properties'] as Record<string, JsonSchema>)
      : {};
    // A field of the other side (a `writeOnly` one in an answer) is never in a sample.
    const hidden = this._schemas.keepsOtherSide
      ? undefined
      : this._schemas.direction === 'output'
        ? 'writeOnly'
        : 'readOnly';
    for (const [name, property] of Object.entries(properties)) {
      if (hidden !== undefined && property[hidden] === true) {
        continue;
      }
      const value = this._value(property, `${place}.${name}`);
      if (value !== NONE && value !== undefined) {
        result[name] = value;
      }
    }
    const values = schema['additionalProperties'];
    if (!isObject(values)) {
      return result;
    }
    const minimum = numberOf(schema['minProperties']) ?? 0;
    const maximum = numberOf(schema['maxProperties']) ?? Number.POSITIVE_INFINITY;
    // 1 or 2 keys more, inside `minProperties` / `maxProperties`.
    const own = Object.keys(result).length;
    const room = Math.max(0, maximum - own);
    const low = Math.min(Math.max(1, minimum - own), room);
    const count = random.int(low, Math.max(low, Math.min(2, room)));
    const names = isObject(schema['propertyNames'])
      ? (schema['propertyNames'] as JsonSchema)
      : { type: 'string', minLength: 3, maxLength: 8 };
    for (let index = 0, tries = 0; index < count && tries < count + 5; tries++) {
      const key = this._value(
        names,
        `${place}{${String(index)}}${tries > index ? `~${String(tries)}` : ''}`,
      );
      if (typeof key !== 'string' || key in result) {
        continue;
      }
      const value = this._value(values, `${place}.${key}`);
      if (value !== NONE) {
        result[key] = value;
      }
      index++;
    }
    return result;
  }
}

/** Options of `sampleOf`. */
export interface SampleOfOptions extends SampleBuilderOptions {
  /** The side the value is for: `input` (a request body, test input; the default) or `output`. */
  readonly direction?: PropertyDirection;
  /** Where the value is, for its seed; the name of the type by default. */
  readonly place?: string;
}

/**
 * A sample value of a type, for tests and mock servers: `sampleOf(CreateOrderDto)`, typed as the
 * class, or by FQN, `sampleOf('velo.orders.CreateOrderDto')` (also a shape, from its record),
 * `unknown` then. The value is built from the type's schema, as the `example`s of a document are:
 * the developer's `@Example`s, the samples of the validators and formats, then the type within its
 * limits. A DTO comes as a plain object, the way it arrives in a request. The same value on every
 * call; `seed: 'random'` gives new ones.
 * @throws {DeveloperError} `leyyo.core.type.unknown` for a name no type has.
 */
export function sampleOf<T>(
  type: abstract new (...args: never[]) => T,
  options?: SampleOfOptions,
): T;
export function sampleOf(type: TypeInput, options?: SampleOfOptions): unknown;
export function sampleOf(type: TypeInput, options: SampleOfOptions = {}): unknown {
  const schemas = new SchemaBuilder({ direction: options.direction ?? 'input' });
  const schema = schemas.of(type);
  const place =
    options.place ??
    (typeof type === 'function' ? type.name : typeof type === 'string' ? type : 'value');
  return new SampleBuilder(schemas, options.seed === undefined ? {} : { seed: options.seed }).of(
    schema,
    place,
  );
}

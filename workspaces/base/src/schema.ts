import {
  classNode,
  classOfNode,
  contractNames,
  deprecations,
  DeveloperError,
  fieldsOf,
  formatType,
  genericsOf,
  IntersectionType,
  isDto,
  MergePatchType,
  OmitType,
  PartialType,
  PickType,
  RequiredType,
  resolveType,
  scopeNodeOf,
  substituteType,
  toNode,
  variants,
  type AnyClass,
  type ContractNameScope,
  type Deprecation,
  type DtoClass,
  type FieldPipe,
  type FieldSpec,
  type FieldValidator,
  type PipeMode,
  type PropertyDirection,
  type RuleScope,
  type TypeDef,
  type TypeInput,
  type TypeNode,
  type VariantValue,
  classRulesOf,
  logger,
  refType,
} from '@leyyo/core';
import { docOf } from './decorators.ts';
import { LEYYO_KEYWORD } from '@leyyo/doc-types';
import { leyyoKeyword } from './leyyo-keyword.ts';
import { FQN } from './leyyo/namespace.ts';

/** A JSON Schema (2020-12) object, e.g. `{ type: 'integer', minimum: 1 }`. */
export type JsonSchema = Readonly<Record<string, unknown>>;

/**
 * The dialect `schemaOf` writes; OpenAPI 3.1 uses the same.
 * @see JSON Schema 2020-12
 * @see OpenAPI 3.1
 */
export const JSON_SCHEMA_DIALECT = 'https://json-schema.org/draft/2020-12/schema';

/** The named property of types, validators and pipes that this package reads. */
/** The log of the schemas: an unknown type name, said once per name. */
const log = logger.named(FQN.of('Schema'));

/** The unknown type names logged already, so a document built again says each once. */
const UNKNOWN_SEEN = new Set<string>();

const PROPERTY = 'json-schema';

/**
 * The named property of a validator that says the field holds the state of a machine:
 * `{ name, definition }` (`IsState` of `@leyyo/flow-fsm` gives it). The definition is written once
 * per machine (`x-leyyo.stateMachines`), the field carries only `x-leyyo.stateMachine: name`.
 */
const MACHINE_PROPERTY = 'state-machine';

/**
 * The named property of types and validators that gives sample values: `{ values: [...] }`
 * (`SampleBuilder`).
 */
const SAMPLE_PROPERTY = 'sample';

/** Options of a `SchemaBuilder`. */
export interface SchemaBuilderOptions {
  /** Prefix of the references to classes: `#/$defs/` by default, `#/components/schemas/` in OpenAPI. */
  readonly refPrefix?: string;
  /**
   * Which side the schemas describe: what a client sends (`input`, the default) or what it gets
   * back (`output`). Pipes change the shape of a value only on their own side.
   */
  readonly direction?: PropertyDirection;
  /**
   * Added to the names of the class definitions (`OrderDto.Response`), so the definitions of two
   * builders (requests and answers of one document) never clash; none by default.
   */
  readonly nameSuffix?: string;
  /**
   * Keeps the fields only the other side has: `writeOnly` fields (`@Exclude`, `@Secret`) in
   * `output` schemas and `readOnly` fields in `input` ones, marked as such. Off by default, so an
   * answer never lists a field the server does not send and a request never one it does not
   * read; on for documents whose values go both ways (the messages of AsyncAPI).
   */
  readonly keepOtherSide?: boolean;
  /**
   * The names of the document the definitions go into, shared by its builders (requests and
   * answers of one OpenAPI document); a scope of its own by default. Two types with one name are
   * the developer error `leyyo.core.contract.name-clash`.
   */
  readonly names?: ContractNameScope;
  /**
   * The names of the state machines of the document, shared by its builders like `names`; a scope
   * of its own by default. Two different machines with one name are the developer error
   * `leyyo.core.contract.name-clash`. Machines have a scope apart from the schemas: they are
   * written to a place of their own, so a machine may share its name with a type (its states).
   */
  readonly machineNames?: ContractNameScope;
  /**
   * Writes the OpenAPI `discriminator` object (with its `mapping`) next to the `oneOf` of a union
   * told apart by a string field; on by default. Off for AsyncAPI, whose Schema Object has a
   * `discriminator` of another form (a property name whose values are schema names): there the
   * `oneOf` with each member's `const` of the field says it alone.
   * @see OpenAPI 3.1 4.8.25
   * @see AsyncAPI 3.0 Schema Object
   */
  readonly hasDiscriminator?: boolean;
}

/** One field of a DTO class as a schema, with what the document needs besides it. */
export interface FieldSchema {
  readonly name: string;
  readonly schema: JsonSchema;
  /** The field's type does not allow `undefined`. */
  readonly isRequired: boolean;
  /** The field's type, generic parameters given. */
  readonly node: TypeNode;
  readonly spec: FieldSpec;
}

const PII = 'leyyo.core.Pii';
const SECRET = 'leyyo.core.Secret';

const isOptionalMember = (node: TypeNode): boolean =>
  node.kind === 'ref' && node.name === 'undefined';

/** A part of a definition name: letters, digits, `.` and `-`; anything else becomes `_`. */
const namePart = (text: string): string => text.replaceAll(/[^A-Za-z0-9.-]+/g, '_');

/**
 * The definition name of a type, its structure spelled out, so different type expressions get
 * different names: `Result<OrderDto[]>` → `Result_OrderDto_Array`, `Pair<A | B>` →
 * `Pair_A_or_B`, `Pair<A & B>` → `Pair_A_and_B`, `Pair<A, B>` → `Pair_A_B`.
 */
function nameOfNode(node: TypeNode): string {
  switch (node.kind) {
    case 'literal':
      return namePart(String(node.value));
    case 'array':
      return `${nameOfNode(node.item)}_Array`;
    case 'tuple':
      return ['Tuple', ...node.items.map((i) => nameOfNode(i))].join('_');
    case 'union':
      return node.items.map((i) => nameOfNode(i)).join('_or_');
    case 'intersection':
      return node.items.map((i) => nameOfNode(i)).join('_and_');
    case 'ref':
      // A class by its contract name: its FQN, the name derived from its source, or its class name.
      return [
        namePart(contractNames.nameOfNode(node)),
        ...node.args.map((i) => nameOfNode(i)),
      ].join('_');
  }
}

/** Whether a field schema says the field is only on the other side of `direction`. */
const isOtherSide = (schema: JsonSchema, direction: PropertyDirection): boolean =>
  schema[direction === 'output' ? 'writeOnly' : 'readOnly'] === true;

const COLLECTIONS = ['Array', 'List', 'Set'];

/** The field names a `Pick` or `Omit` gives: a string literal or a union of them. */
const keysOf = (node: TypeNode | undefined): never[] => {
  const items = node?.kind === 'union' ? node.items : node === undefined ? [] : [node];
  return items.flatMap((i) => (i.kind === 'literal' ? [i.value as never] : []));
};

/** How a utility type of a type expression makes its class, as the core reads a value of it. */
const MAPPED: Readonly<Record<string, (base: DtoClass, args: readonly TypeNode[]) => DtoClass>> = {
  Partial: (base) => PartialType(base),
  MergePatch: (base) => MergePatchType(base),
  Required: (base) => RequiredType(base),
  Pick: (base, args) => PickType(base, keysOf(args[1])),
  Omit: (base, args) => OmitType(base, keysOf(args[1])),
};

/** The classes made of utility types, by the type expression: each made once. */
const MAPPED_CLASSES = new Map<string, DtoClass>();

/**
 * The DTO class of a type: a class, a utility type over one (`Partial<OrderDto>`,
 * `Pick<OrderDto, 'id'>`) or an intersection inside one; `undefined` for anything else.
 */
function dtoOf(node: TypeNode | undefined): DtoClass | undefined {
  if (node?.kind === 'intersection') {
    const classes = node.items.map((i) => dtoOf(i));
    return classes.every((c) => c !== undefined)
      ? classes.reduce((a, b) => IntersectionType(a, b))
      : undefined;
  }
  if (node?.kind !== 'ref') {
    return undefined;
  }
  const make = MAPPED[node.name];
  if (make === undefined || node.args.length === 0) {
    const cls = node.args.length === 0 ? classOfNode(node) : undefined;
    return cls !== undefined && isDto(cls) ? (cls as DtoClass) : undefined;
  }
  const key = formatType(node);
  const known = MAPPED_CLASSES.get(key);
  if (known !== undefined) {
    return known;
  }
  const base = dtoOf(node.args[0]);
  const made = base === undefined ? undefined : make(base, node.args);
  if (made !== undefined) {
    MAPPED_CLASSES.set(key, made);
  }
  return made;
}
const KEYED = ['Map', 'Record'];

/** Where the rules of a scope go in the schema of a field. */
const SCOPE_KEYWORDS: Readonly<Record<Exclude<RuleScope, 'self'>, string>> = {
  items: 'items',
  keys: 'propertyNames',
  values: 'additionalProperties',
};

/** The JSON type of the values a scope's keyword belongs to. */
const SCOPE_TYPES: Readonly<Record<Exclude<RuleScope, 'self'>, string>> = {
  items: 'array',
  keys: 'object',
  values: 'object',
};

/** What the rules of one place in a schema say: their keywords, and the rules without any. */
interface RuleParts {
  readonly parts: JsonSchema[];
  readonly unwritten: JsonSchema[];
  /** The pipes of the side without keywords: `{ pipe, mode, options }`. */
  readonly pipes: JsonSchema[];
  /** The sample values the validators give. */
  readonly samples: unknown[];
}

/** The pipe modes of each side: what the server does to an input, and to an answer. */
const PIPE_SIDES: Readonly<Record<PropertyDirection, readonly PipeMode[]>> = {
  input: ['beforeCast', 'beforeValidate', 'afterValidate'],
  output: ['response'],
};

const EMPTY_RULES = (): RuleParts => ({ parts: [], unwritten: [], pipes: [], samples: [] });

/** The `values` of a `sample` property, when it gives a list. */
function samplesOf(given: Readonly<Record<string, unknown>> | undefined): readonly unknown[] {
  const values = given?.['values'];
  return Array.isArray(values) ? (values as unknown[]) : [];
}

/**
 * Whether a value can be written in JSON as it is: no dates, bigints, classes, functions or cycles
 * (`seen` holds the objects above it).
 */
function isJsonValue(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (typeof value !== 'object' || seen.has(value)) {
    return false;
  }
  if (!Array.isArray(value)) {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== null && proto !== Object.prototype) {
      return false;
    }
  }
  seen.add(value);
  try {
    return Object.values(value).every((v) => isJsonValue(v, seen));
  } finally {
    seen.delete(value);
  }
}

/**
 * The keywords of the rules on top of a schema, in the order the rules are written. A keyword a
 * rule gives wins over the schema's own; when two rules give the same one (two `pattern`s), the
 * later goes into `allOf`, so both hold. `allOf` always adds up. Rules without keywords are
 * listed in `x-leyyo.rules` by their FQN, with their options when JSON can write them; pipes
 * without keywords in `x-leyyo.pipes` (`{ pipe, mode, options }`), so the schema says what the
 * server does to the value (trim, lower case). The `x-leyyo` objects of the schema and the rules
 * are merged into one (`leyyoKeyword.add`), never put into `allOf`.
 */
function mergeRules(schema: JsonSchema, rules: RuleParts): JsonSchema {
  let merged: Record<string, unknown> = { ...schema };
  const fromRules = new Set<string>();
  const own: unknown = schema['allOf'];
  const allOf: unknown[] = Array.isArray(own) ? [...(own as unknown[])] : [];
  for (const part of rules.parts) {
    for (const [key, value] of Object.entries(part)) {
      if (key === LEYYO_KEYWORD) {
        merged = { ...leyyoKeyword.add(merged, leyyoKeyword.of(part)) };
      } else if (key === 'allOf' && Array.isArray(value)) {
        allOf.push(...(value as unknown[]));
      } else if (fromRules.has(key)) {
        allOf.push({ [key]: value });
      } else {
        merged[key] = value;
        fromRules.add(key);
      }
    }
  }
  if (allOf.length > 0) {
    merged['allOf'] = allOf;
  }
  return leyyoKeyword.add(merged, {
    rules: rules.unwritten.length > 0 ? rules.unwritten : undefined,
    pipes: rules.pipes.length > 0 ? rules.pipes : undefined,
  });
}

/**
 * Turns types and DTO classes into JSON Schema. Classes become definitions, collected in `defs`
 * and referred to by name, so a class used many times (or by itself) is written once; generic
 * classes get one definition per set of arguments (`leyyo.http.HttpList_OrderDto`). A builder
 * collects the definitions of one document; create one per document.
 */
export class SchemaBuilder {
  private readonly _refPrefix: string;
  private readonly _direction: PropertyDirection;
  private readonly _nameSuffix: string;
  private readonly _keepOtherSide: boolean;
  private readonly _defs: Record<string, JsonSchema> = {};
  /** The definition name of each class type met, by its type expression (`formatType`). */
  private readonly _names = new Map<string, string>();
  /** The names of the document: one type per name. */
  private readonly _scope: ContractNameScope;
  /** The class and field being written, for the error of a name clash. */
  private _place: string | undefined;
  private readonly _building = new Set<string>();
  /** The sample values of the types and validators, by the schema object they belong to. */
  private readonly _samples = new WeakMap<JsonSchema, readonly unknown[]>();
  /** The state machines of the fields met so far, by name. */
  private readonly _machines: Record<string, JsonSchema> = {};
  /** The names of the machines of the document: one machine per name. */
  private readonly _machineScope: ContractNameScope;
  private readonly _hasDiscriminator: boolean;
  /**
   * The deprecated values of the literals and enums by their FQN, then by the value as text; read
   * from `deprecations.list()` at the first literal met.
   */
  private _deprecatedValues: ReadonlyMap<string, ReadonlyMap<string, Deprecation>> | undefined;

  constructor(options: SchemaBuilderOptions = {}) {
    this._refPrefix = options.refPrefix ?? '#/$defs/';
    this._direction = options.direction ?? 'input';
    this._nameSuffix = options.nameSuffix ?? '';
    this._keepOtherSide = options.keepOtherSide ?? false;
    this._scope = options.names ?? contractNames.scope('JSON Schema');
    this._machineScope = options.machineNames ?? contractNames.scope('JSON Schema state machines');
    this._hasDiscriminator = options.hasDiscriminator ?? true;
  }

  /** The side the schemas describe: `input` or `output`. */
  get direction(): PropertyDirection {
    return this._direction;
  }

  /** Whether the schemas keep the fields only the other side has (`keepOtherSide`). */
  get keepsOtherSide(): boolean {
    return this._keepOtherSide;
  }

  /** The definitions of the classes met so far, by name. */
  get defs(): Readonly<Record<string, JsonSchema>> {
    return this._defs;
  }

  /**
   * The state machines of the fields met so far, by name (`x-leyyo.stateMachines`): each written
   * once, however many fields hold its state.
   */
  get machines(): Readonly<Record<string, JsonSchema>> {
    return this._machines;
  }

  /** Where the definitions are referred to: `#/$defs/` by default. */
  get refPrefix(): string {
    return this._refPrefix;
  }

  /**
   * The sample values the types and validators gave for a schema this builder wrote (their
   * `sample` property); empty when they gave none. The schema must be the object the builder
   * returned or holds in `defs`, not a copy.
   */
  samplesOf(schema: JsonSchema): readonly unknown[] {
    return this._samples.get(schema) ?? [];
  }

  /**
   * Runs `build` with `place` as where the document meets the types it names (`POST /invoices
   * (InvoicesController.create)`), so a name clash of a type met there, outside a field of
   * another class, says where (nvl-1025). A field inside keeps its own place (`Invoice.address`).
   */
  at<T>(place: string, build: () => T): T {
    const outer = this._place;
    this._place = place;
    try {
      return build();
    } finally {
      this._place = outer;
    }
  }

  /** The schema of a type: a type expression, a type node or a class. */
  of(type: TypeInput): JsonSchema {
    return this._node(toNode(type));
  }

  /**
   * The fields of a DTO class as schemas, its generic parameters given by `args`
   * (`HttpList<OrderDto>`: `[OrderDto]`); for documents that spread a class over several places,
   * such as the parameters and the body of an HTTP request.
   */
  fields(cls: AnyClass, args: readonly TypeNode[] = []): readonly FieldSchema[] {
    return this._allFields(cls, args).filter((f) => !this._isDropped(f));
  }

  /**
   * Whether a field is left out on this builder's side: a `writeOnly` field of an answer, a
   * `readOnly` field of a request.
   */
  private _isDropped(field: FieldSchema): boolean {
    return !this._keepOtherSide && isOtherSide(field.schema, this._direction);
  }

  /** Every field of a class as a schema, also those of the other side. */
  private _allFields(cls: AnyClass, args: readonly TypeNode[]): readonly FieldSchema[] {
    const bindings = this._bindingsOf(cls, args);
    return fieldsOf(cls).map((spec) => {
      const node = bindings.size === 0 ? spec.node : substituteType(spec.node, bindings);
      const outer = this._place;
      this._place = `${cls.name}.${spec.name}`;
      let schema: JsonSchema;
      try {
        schema = this._field(cls, spec, node);
      } finally {
        this._place = outer;
      }
      // A client may leave out a field with a default.
      const hasDefault = this._direction === 'input' && 'default' in schema;
      const isRequired =
        !hasDefault && !(node.kind === 'union' && node.items.some(isOptionalMember));
      return {
        name: spec.name,
        schema,
        isRequired,
        node,
        spec,
      };
    });
  }

  private _node(node: TypeNode): JsonSchema {
    switch (node.kind) {
      case 'literal':
        return { const: node.value };
      case 'array':
        return { type: 'array', items: this._node(node.item) };
      case 'tuple':
        return {
          type: 'array',
          prefixItems: node.items.map((i) => this._node(i)),
          minItems: node.items.length,
          maxItems: node.items.length,
        };
      case 'intersection':
        return { allOf: node.items.map((i) => this._node(i)) };
      case 'union':
        return this._union(node);
      case 'ref':
        return this._ref(node);
    }
  }

  private _union(node: TypeNode & { readonly kind: 'union' }): JsonSchema {
    const present = node.items.filter((i) => !isOptionalMember(i));
    const [only] = present;
    if (present.length === 1 && only !== undefined) {
      return this._node(only);
    }
    if (present.length > 0 && present.every((i) => i.kind === 'literal')) {
      return { enum: present.map((i) => i.value) };
    }
    const discriminator = variants.discriminatorOf(node);
    if (discriminator?.by === 'field') {
      return this._discriminated(discriminator.field, discriminator.members);
    }
    if (discriminator?.by === 'key') {
      // Each member's own required key tells it; `oneOf` says one member only.
      return { oneOf: [...new Set(discriminator.keys.values())].map((m) => this._node(m)) };
    }
    return { anyOf: present.map((i) => this._node(i)) };
  }

  /**
   * A union told apart by a field: `oneOf` with the OpenAPI `discriminator` and its `mapping`. A
   * member that does not declare the field (a field on the wire only) gets it beside its schema.
   * The `discriminator` takes string values only, so a union told apart by a number or a boolean
   * (`{ ok: true; body } | { ok: false }`) is `oneOf` alone, and so is every union with
   * `hasDiscriminator: false` (AsyncAPI): each branch says its value with the `const` / `enum` of
   * the field, its own literal field or one added beside its schema.
   * @see OpenAPI 3.1 4.8.25
   */
  private _discriminated(field: string, members: ReadonlyMap<VariantValue, TypeNode>): JsonSchema {
    const branches: JsonSchema[] = [];
    const mapping: Record<string, string> = {};
    const isDiscriminator =
      this._hasDiscriminator && [...members.keys()].every((v) => typeof v === 'string');
    const byMember = new Map<TypeNode, VariantValue[]>();
    for (const [value, member] of members) {
      byMember.set(member, [...(byMember.get(member) ?? []), value]);
    }
    for (const [member, values] of byMember) {
      const schema = this._node(member);
      const ref = schema['$ref'];
      for (const value of values) {
        if (typeof ref === 'string' && typeof value === 'string') {
          mapping[value] = ref;
        }
      }
      const cls = member.kind === 'ref' ? (classOfNode(member) as AnyClass | undefined) : undefined;
      const own = cls === undefined ? undefined : fieldsOf(cls).find((f) => f.name === field);
      // Without the `discriminator` the branch itself says its values: a literal field does.
      const says = own !== undefined && (isDiscriminator || this._isLiteral(own.node));
      branches.push(
        says
          ? schema
          : {
              allOf: [
                schema,
                {
                  properties: {
                    [field]: values.length === 1 ? { const: values[0] } : { enum: values },
                  },
                  required: [field],
                },
              ],
            },
      );
    }
    if (!isDiscriminator) {
      return { oneOf: branches };
    }
    return {
      oneOf: branches,
      discriminator: {
        propertyName: field,
        ...(Object.keys(mapping).length === 0 ? {} : { mapping }),
      },
    };
  }

  /** Whether a type is a literal or a union of literals (`undefined` aside). */
  private _isLiteral(node: TypeNode): boolean {
    if (node.kind === 'literal') {
      return true;
    }
    return (
      node.kind === 'union' && node.items.every((i) => isOptionalMember(i) || this._isLiteral(i))
    );
  }

  private _ref(node: TypeNode & { readonly kind: 'ref' }): JsonSchema {
    const cls = classOfNode(node) as AnyClass | undefined;
    if (cls !== undefined) {
      return this._classRef(cls, node);
    }
    // `Partial<OrderDto>` and its kin are written as the class they make.
    const mapped = node.name in MAPPED ? dtoOf(node) : undefined;
    if (mapped !== undefined) {
      return this._node(classNode(mapped));
    }
    let def: TypeDef;
    try {
      def = resolveType(node.name);
    } catch {
      // An unknown name (an unbound type parameter) says nothing about its values. A dotted name is
      // an FQN no loaded module defines (a stale name, a module imported only as a type): said
      // once per name, never served as an empty schema silently (common-1746).
      if (node.name.includes('.') && !UNKNOWN_SEEN.has(node.name)) {
        UNKNOWN_SEEN.add(node.name);
        log.warn('a type of the document is unknown; its schema is left empty', {
          type: node.name,
          fix: 'Import the module that defines it as a value (not `import type`), or correct the FQN.',
        });
      }
      return {};
    }
    const ctx = { direction: this._direction };
    const own = def.properties?.[PROPERTY]?.(node.args, ctx) ?? {};
    const schema = { ...this._withDeprecatedValues(def.name, own), ...this._argsOf(node) };
    const samples = samplesOf(def.properties?.[SAMPLE_PROPERTY]?.(node.args, ctx));
    if (samples.length > 0) {
      this._samples.set(schema, samples);
    }
    return schema;
  }

  /**
   * The schema of a literal or an enum with its deprecated values: `x-leyyo.deprecatedValues` next to
   * the `enum` (`{ value, since, removeIn, use? }` each, in the order of the values) and a line in
   * the description, which viewers show; the schema as it is without any.
   */
  private _withDeprecatedValues(fqn: string, schema: JsonSchema): JsonSchema {
    const values = schema['enum'];
    if (!Array.isArray(values)) {
      return schema;
    }
    this._deprecatedValues ??= this._readDeprecatedValues();
    const byValue = this._deprecatedValues.get(fqn);
    if (byValue === undefined) {
      return schema;
    }
    const listed = (values as unknown[]).flatMap((value) => {
      const deprecation = byValue.get(String(value));
      return deprecation === undefined
        ? []
        : [
            {
              value,
              since: deprecation.since,
              removeIn: deprecation.removeIn,
              ...(deprecation.use === undefined ? {} : { use: deprecation.use }),
            },
          ];
    });
    if (listed.length === 0) {
      return schema;
    }
    const line = `Deprecated values: ${listed
      .map(
        (i) =>
          `${JSON.stringify(i.value)} (since ${i.since}, removed in ${i.removeIn}${i.use === undefined ? '' : `; use ${i.use}`})`,
      )
      .join(', ')}.`;
    const given = schema['description'];
    return leyyoKeyword.add(
      {
        ...schema,
        description: typeof given === 'string' && given !== '' ? `${given}\n\n${line}` : line,
      },
      { deprecatedValues: listed },
    );
  }

  /** The deprecated values of `deprecations.list()` (`<FQN>#<value>`), by FQN and value. */
  private _readDeprecatedValues(): ReadonlyMap<string, ReadonlyMap<string, Deprecation>> {
    const out = new Map<string, Map<string, Deprecation>>();
    for (const deprecation of deprecations.list()) {
      const at = deprecation.fqn.lastIndexOf('#');
      if (deprecation.kind !== 'literal-value' || at < 0) {
        continue;
      }
      const fqn = deprecation.fqn.slice(0, at);
      const byValue = out.get(fqn) ?? new Map<string, Deprecation>();
      byValue.set(deprecation.fqn.slice(at + 1), deprecation);
      out.set(fqn, byValue);
    }
    return out;
  }

  /** The schemas of the generic arguments of the built-in collections. */
  private _argsOf(node: TypeNode & { readonly kind: 'ref' }): JsonSchema {
    const [first, second] = node.args;
    if (COLLECTIONS.includes(node.name) && first !== undefined) {
      return { items: this._node(first) };
    }
    if (!KEYED.includes(node.name) || first === undefined || second === undefined) {
      return {};
    }
    const keys = this._node(first);
    // Keys of JSON objects are texts anyway.
    const isAnyText =
      Object.keys(keys).length === 0 || JSON.stringify(keys) === '{"type":"string"}';
    return {
      ...(isAnyText ? {} : { propertyNames: keys }),
      additionalProperties: this._node(second),
    };
  }

  private _classRef(cls: AnyClass, node: TypeNode & { readonly kind: 'ref' }): JsonSchema {
    const name = this._nameOf(node);
    if (!(name in this._defs) && !this._building.has(name)) {
      this._building.add(name);
      this._defs[name] = this._object(cls, node.args);
      this._building.delete(name);
    }
    return { $ref: `${this._refPrefix}${name}` };
  }

  /**
   * The definition name of a class type: the structure of the type (`nameOfNode`), its classes by
   * their contract names. Two type expressions of one name are the developer error
   * `leyyo.core.contract.name-clash`, never a number that changes with the order they are met.
   */
  private _nameOf(node: TypeNode & { readonly kind: 'ref' }): string {
    const key = formatType(node);
    const known = this._names.get(key);
    if (known !== undefined) {
      return known;
    }
    const name = this._scope.claim(nameOfNode(node).concat(this._nameSuffix), {
      key: contractNames.keyOf(node).concat(this._nameSuffix),
      label: contractNames.labelOf(node),
      ...(this._place === undefined ? {} : { from: this._place }),
    });
    this._names.set(key, name);
    return name;
  }

  private _object(cls: AnyClass, args: readonly TypeNode[]): JsonSchema {
    const all = this._allFields(cls, args);
    const fields = all.filter((f) => !this._isDropped(f));
    const dropped = all.filter((f) => this._isDropped(f)).map((f) => f.name);
    const doc = docOf(cls);
    const required = fields.filter((f) => f.isRequired).map((f) => f.name);
    // An object example of the class never shows a field this side leaves out.
    const examples = doc.examples.map((e) =>
      dropped.length === 0 || typeof e !== 'object' || e === null || Array.isArray(e)
        ? e
        : Object.fromEntries(Object.entries(e).filter(([name]) => !dropped.includes(name))),
    );
    return leyyoKeyword.add(
      {
        type: 'object',
        ...(doc.description === undefined ? {} : { description: doc.description }),
        ...(examples.length === 0 ? {} : { examples }),
        ...(doc.deprecated === undefined ? {} : { deprecated: true }),
        properties: Object.fromEntries(fields.map((f) => [f.name, f.schema])),
        ...(required.length === 0 ? {} : { required }),
        ...this.classRules(cls),
      },
      { widget: doc.widget },
    );
  }

  /**
   * The class-level rules of a DTO as a part of its object schema (doc-8): each rule with
   * keywords is a schema of its own in `allOf`, so `required` of `RequiresEvery` never replaces
   * the required fields; one without is listed by name (`x-leyyo.rules`). For documents that
   * write the object of a class in place, such as a request body made of some of its fields.
   */
  classRules(cls: AnyClass): JsonSchema {
    const rules = this._classRulesOf(cls);
    return leyyoKeyword.add(rules.parts.length === 0 ? {} : { allOf: rules.parts }, {
      rules: rules.unwritten.length === 0 ? undefined : rules.unwritten,
    });
  }

  /**
   * The `json-schema` parts of the class-level rules of a DTO (`@RequiresAny(['email',
   * 'phone'])`, the `rules` of its record): they see the DTO as an object. A rule without a part
   * is listed by name (`x-leyyo.rules`), as a field rule is.
   */
  private _classRulesOf(cls: AnyClass): RuleParts {
    const entry = EMPTY_RULES();
    const node = refType('object');
    for (const rule of classRulesOf(cls)) {
      const part = rule.spec.properties?.[PROPERTY]?.(rule.options, {
        direction: this._direction,
        owner: cls,
        // A class rule belongs to no field.
        field: '',
        scope: rule.scope,
        node,
      });
      const { options } = rule;
      if (part !== undefined) {
        entry.parts.push(part);
      } else {
        entry.unwritten.push({
          rule: rule.spec.fqn,
          ...(options !== undefined && isJsonValue(options) ? { options } : {}),
        });
      }
    }
    return entry;
  }

  private _field(cls: AnyClass, spec: FieldSpec, node: TypeNode): JsonSchema {
    const logPipes = (spec.pipes.get('log') ?? []).map((p) => p.spec.fqn);
    const isSecret = logPipes.includes(SECRET);
    const doc = docOf(cls, spec.name);
    const rules = this._rulesOf(cls, spec, node);
    const typed = this._node(node);
    const own: JsonSchema = {
      ...typed,
      // OpenAPI's hint for a secret; Swagger UI masks the input.
      ...(isSecret && typed['type'] === 'string' && typed['format'] === undefined
        ? { format: 'password' }
        : {}),
      // The field's own text first; a text of its type (its deprecated values) stays below it.
      ...(doc.description === undefined
        ? {}
        : {
            description:
              typeof typed['description'] === 'string'
                ? `${doc.description}\n\n${typed['description']}`
                : doc.description,
          }),
      ...(doc.examples.length === 0 ? {} : { examples: doc.examples }),
      ...(doc.deprecated === undefined ? {} : { deprecated: true }),
      // Read from input, never sent out.
      ...(spec.exclude ? { writeOnly: true } : {}),
      // Set by the server (`@ServerSet`): its input value is ignored, so a request leaves it out.
      ...(spec.serverSet ? { readOnly: true } : {}),
    };
    const marked = leyyoKeyword.add(own, {
      pii: logPipes.includes(PII) || isSecret ? true : undefined,
      widget: doc.widget,
    });
    // What a rule says wins over the field's own keywords, so the rules come last.
    const self = rules.get('self') ?? EMPTY_RULES();
    let schema = mergeRules(marked, self);
    for (const scope of ['items', 'keys', 'values'] as const) {
      const parts = rules.get(scope);
      if (parts !== undefined) {
        schema = this._scoped(schema, scope, parts);
      }
    }
    // The validators' samples first, then the type's.
    const samples = [...self.samples, ...this.samplesOf(typed)];
    if (samples.length > 0) {
      this._samples.set(schema, samples);
    }
    if (schema['readOnly'] === true && schema['writeOnly'] === true) {
      throw new DeveloperError(
        'leyyo.doc.read-write-conflict',
        `${cls.name}.${spec.name} is both read-only and write-only (a validator against @Exclude or @Secret)`,
        {
          owner: cls.name,
          field: spec.name,
          hint: '@Exclude and @Secret make a field write-only (read from the input, never sent out); a validator whose schema says readOnly says the opposite.',
          fix: `Decide which way ${cls.name}.${spec.name} goes: drop @Exclude / @Secret when it is only sent out, or drop the read-only validator when it is only read from the input.`,
        },
      );
    }
    return schema;
  }

  /**
   * The `json-schema` parts of the validators and pipes of a field, by scope. A validator without
   * one is listed by name (`x-leyyo.rules`); a pipe without one is listed by name and mode
   * (`x-leyyo.pipes`) when it runs on the side of the builder (`log` pipes never: they change
   * only what is logged).
   */
  private _rulesOf(cls: AnyClass, spec: FieldSpec, node: TypeNode): Map<RuleScope, RuleParts> {
    const byScope = new Map<RuleScope, RuleParts>();
    const add = (rule: FieldValidator | FieldPipe, mode: PipeMode | undefined): void => {
      const seen = scopeNodeOf(node, rule.scope);
      if (seen === undefined) {
        return;
      }
      const part = rule.spec.properties?.[PROPERTY]?.(rule.options, {
        direction: this._direction,
        owner: cls,
        field: spec.name,
        scope: rule.scope,
        node: seen,
      });
      const entry = byScope.get(rule.scope) ?? EMPTY_RULES();
      byScope.set(rule.scope, entry);
      if (mode === undefined) {
        this._addMachine(
          rule.spec.properties?.[MACHINE_PROPERTY]?.(rule.options, {
            direction: this._direction,
            owner: cls,
            field: spec.name,
            scope: rule.scope,
            node: seen,
          }),
          `${cls.name}.${spec.name}`,
        );
        entry.samples.push(
          ...samplesOf(
            rule.spec.properties?.[SAMPLE_PROPERTY]?.(rule.options, {
              direction: this._direction,
              owner: cls,
              field: spec.name,
              scope: rule.scope,
              node: seen,
            }),
          ),
        );
      }
      const { options } = rule;
      const written = options !== undefined && isJsonValue(options) ? { options } : {};
      if (part !== undefined) {
        entry.parts.push(part);
      } else if (mode === undefined) {
        entry.unwritten.push({ rule: rule.spec.fqn, ...written });
      } else if (PIPE_SIDES[this._direction].includes(mode)) {
        entry.pipes.push({ pipe: rule.spec.fqn, mode, ...written });
      }
    };
    spec.validators.forEach((v) => {
      add(v, undefined);
    });
    for (const [mode, pipes] of spec.pipes) {
      pipes.forEach((p) => {
        add(p, mode);
      });
    }
    return byScope;
  }

  /**
   * Keeps the machine a validator's `state-machine` property gives (`{ name, definition }`) under
   * its name, claimed in the machines' scope by its definition: the same machine again is one
   * copy, another machine of the name the developer error `leyyo.core.contract.name-clash`.
   */
  private _addMachine(given: Readonly<Record<string, unknown>> | undefined, from: string): void {
    const name = given?.['name'];
    const definition = given?.['definition'];
    if (typeof name !== 'string' || typeof definition !== 'object' || definition === null) {
      return;
    }
    const key = JSON.stringify(definition);
    this._machineScope.claim(name, { key: `state-machine:${key}`, label: name, from });
    this._machines[name] ??= definition as JsonSchema;
  }

  /**
   * The rules of a scope merged into the place of the schema it names (`items`,
   * `propertyNames`, `additionalProperties`); in a nullable field, into the member that has it.
   */
  private _scoped(
    schema: JsonSchema,
    scope: Exclude<RuleScope, 'self'>,
    rules: RuleParts,
  ): JsonSchema {
    const keyword = SCOPE_KEYWORDS[scope];
    const anyOf = schema['anyOf'];
    if (Array.isArray(anyOf)) {
      return {
        ...schema,
        anyOf: (anyOf as JsonSchema[]).map((member) =>
          member['type'] === SCOPE_TYPES[scope] ? this._scoped(member, scope, rules) : member,
        ),
      };
    }
    const inner = schema[keyword];
    const target = typeof inner === 'object' && inner !== null ? (inner as JsonSchema) : {};
    const merged = mergeRules(target, rules);
    const samples = [...rules.samples, ...this.samplesOf(target)];
    if (samples.length > 0) {
      this._samples.set(merged, samples);
    }
    return { ...schema, [keyword]: merged };
  }

  private _bindingsOf(cls: AnyClass, args: readonly TypeNode[]): ReadonlyMap<string, TypeNode> {
    const generics = genericsOf(cls);
    const bindings = new Map(generics.bound);
    generics.params.forEach((param, index) => {
      const arg = args[index];
      if (arg !== undefined) {
        bindings.set(param, arg);
      }
    });
    return bindings;
  }
}

/**
 * The JSON Schema of a type, with the definitions of the classes it uses:
 * `schemaOf(OrderDto)` → `{ $schema, $ref: '#/$defs/velo.orders.OrderDto', $defs: { ... } }`.
 * The state machines of its fields are written once each at the root, `x-leyyo.stateMachines`.
 * `options` are those of the `SchemaBuilder`: the side it describes, or both (`keepOtherSide`).
 */
export function schemaOf(
  type: TypeInput,
  options: Pick<SchemaBuilderOptions, 'direction' | 'keepOtherSide'> = {},
): JsonSchema {
  const builder = new SchemaBuilder(options);
  const schema = builder.of(type);
  const { defs, machines } = builder;
  return leyyoKeyword.add(
    {
      $schema: JSON_SCHEMA_DIALECT,
      ...schema,
      ...(Object.keys(defs).length === 0 ? {} : { $defs: defs }),
    },
    { stateMachines: Object.keys(machines).length === 0 ? undefined : machines },
  );
}

import {
  classOfNode,
  DeveloperError,
  fieldsOf,
  formatType,
  genericsOf,
  resolveType,
  scopeNodeOf,
  substituteType,
  toNode,
  type AnyClass,
  type FieldPipe,
  type FieldSpec,
  type FieldValidator,
  type PropertyDirection,
  type RuleScope,
  type TypeDef,
  type TypeInput,
  type TypeNode,
} from '@leyyo/core';
import { docOf } from './decorators.ts';

/** A JSON Schema (2020-12) object, e.g. `{ type: 'integer', minimum: 1 }`. */
export type JsonSchema = Readonly<Record<string, unknown>>;

/** The dialect `schemaOf` writes; OpenAPI 3.1 uses the same. */
export const JSON_SCHEMA_DIALECT = 'https://json-schema.org/draft/2020-12/schema';

/** The named property of types, validators and pipes that this package reads. */
const PROPERTY = 'json-schema';

/** Options of a `SchemaBuilder`. */
export interface SchemaBuilderOptions {
  /** Prefix of the references to classes: `#/$defs/` by default, `#/components/schemas/` in OpenAPI. */
  readonly refPrefix?: string;
  /**
   * Which side the schemas describe: what a client sends (`input`, the default) or what it gets
   * back (`output`). Pipes change the shape of a value only on their own side.
   */
  readonly direction?: PropertyDirection;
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

const COLLECTIONS = ['Array', 'List', 'Set'];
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
}

/** Whether a value can be written in JSON as it is: no dates, bigints, classes or functions. */
function isJsonValue(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }
  if (typeof value !== 'object') {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return (proto === null || proto === Object.prototype) && Object.values(value).every(isJsonValue);
}

/**
 * The keywords of the rules on top of a schema, in the order the rules are written. A keyword a
 * rule gives wins over the schema's own; when two rules give the same one (two `pattern`s), the
 * later goes into `allOf`, so both hold. `allOf` always adds up. Rules without keywords are
 * listed in `x-leyyo-rules` by their FQN, with their options when JSON can write them.
 */
function mergeRules(schema: JsonSchema, rules: RuleParts): JsonSchema {
  const merged: Record<string, unknown> = { ...schema };
  const fromRules = new Set<string>();
  const own: unknown = schema['allOf'];
  const allOf: unknown[] = Array.isArray(own) ? [...(own as unknown[])] : [];
  for (const part of rules.parts) {
    for (const [key, value] of Object.entries(part)) {
      if (key === 'allOf' && Array.isArray(value)) {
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
  if (rules.unwritten.length > 0) {
    merged['x-leyyo-rules'] = rules.unwritten;
  }
  return merged;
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
  private readonly _defs: Record<string, JsonSchema> = {};
  private readonly _building = new Set<string>();

  constructor(options: SchemaBuilderOptions = {}) {
    this._refPrefix = options.refPrefix ?? '#/$defs/';
    this._direction = options.direction ?? 'input';
  }

  /** The definitions of the classes met so far, by name. */
  get defs(): Readonly<Record<string, JsonSchema>> {
    return this._defs;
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
    const bindings = this._bindingsOf(cls, args);
    return fieldsOf(cls).map((spec) => {
      const node = bindings.size === 0 ? spec.node : substituteType(spec.node, bindings);
      const schema = this._field(cls, spec, node);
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
        return this._union(node.items);
      case 'ref':
        return this._ref(node);
    }
  }

  private _union(items: readonly TypeNode[]): JsonSchema {
    const present = items.filter((i) => !isOptionalMember(i));
    const [only] = present;
    if (present.length === 1 && only !== undefined) {
      return this._node(only);
    }
    if (present.length > 0 && present.every((i) => i.kind === 'literal')) {
      return { enum: present.map((i) => i.value) };
    }
    return { anyOf: present.map((i) => this._node(i)) };
  }

  private _ref(node: TypeNode & { readonly kind: 'ref' }): JsonSchema {
    const cls = classOfNode(node) as AnyClass | undefined;
    if (cls !== undefined) {
      return this._classRef(cls, node);
    }
    let def: TypeDef;
    try {
      def = resolveType(node.name);
    } catch {
      // An unknown name (an unbound type parameter) says nothing about its values.
      return {};
    }
    const own = def.properties?.[PROPERTY]?.(node.args, { direction: this._direction }) ?? {};
    return { ...own, ...this._argsOf(node) };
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
    const name = formatType(node)
      .replaceAll(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/_+$/, '');
    if (!(name in this._defs) && !this._building.has(name)) {
      this._building.add(name);
      this._defs[name] = this._object(cls, node.args);
      this._building.delete(name);
    }
    return { $ref: `${this._refPrefix}${name}` };
  }

  private _object(cls: AnyClass, args: readonly TypeNode[]): JsonSchema {
    const fields = this.fields(cls, args);
    const doc = docOf(cls);
    const required = fields.filter((f) => f.isRequired).map((f) => f.name);
    return {
      type: 'object',
      ...(doc.description === undefined ? {} : { description: doc.description }),
      ...(doc.deprecated === undefined ? {} : { deprecated: true }),
      properties: Object.fromEntries(fields.map((f) => [f.name, f.schema])),
      ...(required.length === 0 ? {} : { required }),
    };
  }

  private _field(cls: AnyClass, spec: FieldSpec, node: TypeNode): JsonSchema {
    const logPipes = (spec.pipes.get('log') ?? []).map((p) => p.spec.fqn);
    const isSecret = logPipes.includes(SECRET);
    const doc = docOf(cls, spec.name);
    const rules = this._rulesOf(cls, spec, node);
    const own: JsonSchema = {
      ...this._node(node),
      ...(doc.description === undefined ? {} : { description: doc.description }),
      ...(doc.examples.length === 0 ? {} : { examples: doc.examples }),
      ...(doc.deprecated === undefined ? {} : { deprecated: true }),
      // Read from input, never sent out.
      ...(spec.exclude ? { writeOnly: true } : {}),
      ...(logPipes.includes(PII) || isSecret ? { 'x-pii': true } : {}),
    };
    // What a rule says wins over the field's own keywords, so the rules come last.
    let schema = mergeRules(own, rules.get('self') ?? { parts: [], unwritten: [] });
    for (const scope of ['items', 'keys', 'values'] as const) {
      const parts = rules.get(scope);
      if (parts !== undefined) {
        schema = this._scoped(schema, scope, parts);
      }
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
   * one is listed by name; a pipe without one only corrects values and is left out.
   */
  private _rulesOf(cls: AnyClass, spec: FieldSpec, node: TypeNode): Map<RuleScope, RuleParts> {
    const byScope = new Map<RuleScope, RuleParts>();
    const add = (rule: FieldValidator | FieldPipe, isValidator: boolean): void => {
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
      const entry = byScope.get(rule.scope) ?? { parts: [], unwritten: [] };
      byScope.set(rule.scope, entry);
      if (part !== undefined) {
        entry.parts.push(part);
      } else if (isValidator) {
        const { options } = rule;
        entry.unwritten.push({
          rule: rule.spec.fqn,
          ...(options !== undefined && isJsonValue(options) ? { options } : {}),
        });
      }
    };
    spec.validators.forEach((v) => {
      add(v, true);
    });
    [...spec.pipes.values()].flat().forEach((p) => {
      add(p, false);
    });
    return byScope;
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
    return { ...schema, [keyword]: mergeRules(target, rules) };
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
 * `schemaOf(OrderDto)` → `{ $schema, $ref: '#/$defs/OrderDto$1', $defs: { ... } }`.
 */
export function schemaOf(type: TypeInput): JsonSchema {
  const builder = new SchemaBuilder();
  const schema = builder.of(type);
  const defs = builder.defs;
  return {
    $schema: JSON_SCHEMA_DIALECT,
    ...schema,
    ...(Object.keys(defs).length === 0 ? {} : { $defs: defs }),
  };
}

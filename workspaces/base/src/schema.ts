import {
  classNode,
  DeveloperError,
  Field,
  fieldsOf,
  findByFqn,
  formatType,
  genericsOf,
  registry,
  resolveType,
  substituteType,
  toNode,
  type AnyClass,
  type FieldSpec,
  type TypeInput,
  type TypeNode,
} from '@leyyo/core';
import { docOf } from './decorators.ts';

/** A JSON Schema (2020-12) object, e.g. `{ type: 'integer', minimum: 1 }`. */
export type JsonSchema = Readonly<Record<string, unknown>>;

/** The dialect `schemaOf` writes; OpenAPI 3.1 uses the same. */
export const JSON_SCHEMA_DIALECT = 'https://json-schema.org/draft/2020-12/schema';

/**
 * How a type describes itself: `schema` of a type definition of leyyo/core, called with the
 * schemas of its generic arguments (`Map<string, OrderDto>` → two schemas).
 */
type TypeSchemaHook = (args: readonly JsonSchema[]) => JsonSchema;

/** How a validator describes its limits: `schema` of a validator of leyyo/core (`@Port` → `{ minimum: 1, maximum: 65535 }`). */
type ValidatorSchemaHook = (options: unknown) => JsonSchema;

/** Options of a `SchemaBuilder`. */
export interface SchemaBuilderOptions {
  /** Prefix of the references to classes: `#/$defs/` by default, `#/components/schemas/` in OpenAPI. */
  readonly refPrefix?: string;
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

/**
 * Turns types and DTO classes into JSON Schema. Classes become definitions, collected in `defs`
 * and referred to by name, so a class used many times (or by itself) is written once; generic
 * classes get one definition per set of arguments (`leyyo.http.HttpList_OrderDto`). A builder
 * collects the definitions of one document; create one per document.
 */
export class SchemaBuilder {
  private readonly _refPrefix: string;
  private readonly _defs: Record<string, JsonSchema> = {};
  private readonly _building = new Set<string>();
  private readonly _classes = new Map<string, AnyClass>();

  constructor(options: SchemaBuilderOptions = {}) {
    this._refPrefix = options.refPrefix ?? '#/$defs/';
  }

  /** The definitions of the classes met so far, by name. */
  get defs(): Readonly<Record<string, JsonSchema>> {
    return this._defs;
  }

  /** The schema of a type: a type expression, a type node or a class. */
  of(type: TypeInput): JsonSchema {
    if (typeof type === 'function') {
      this._remember(type);
    }
    return this._node(toNode(type));
  }

  /**
   * The fields of a DTO class as schemas, its generic parameters given by `args`
   * (`HttpList<OrderDto>`: `[OrderDto]`); for documents that spread a class over several places,
   * such as the parameters and the body of an HTTP request.
   */
  fields(cls: AnyClass, args: readonly TypeNode[] = []): readonly FieldSchema[] {
    this._remember(cls);
    const bindings = this._bindingsOf(cls, args);
    return fieldsOf(cls).map((spec) => {
      const node = bindings.size === 0 ? spec.node : substituteType(spec.node, bindings);
      const isRequired = !(node.kind === 'union' && node.items.some(isOptionalMember));
      return {
        name: spec.name,
        schema: this._field(cls, spec, node),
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
    const cls = this._classOf(node.name);
    if (cls !== undefined) {
      return this._classRef(cls, node);
    }
    let hook: TypeSchemaHook | undefined;
    try {
      hook = (resolveType(node.name) as { readonly schema?: TypeSchemaHook }).schema;
    } catch {
      // An unknown name (an unbound type parameter) says nothing about its values.
      return {};
    }
    return hook?.(node.args.map((a) => this._node(a))) ?? {};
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
    const limits = spec.validators.map(
      (v) => (v.spec as { readonly schema?: ValidatorSchemaHook }).schema?.(v.options) ?? {},
    );
    const logPipes = (spec.pipes.get('log') ?? []).map((p) => p.spec.fqn);
    const isSecret = logPipes.includes(SECRET);
    const doc = docOf(cls, spec.name);
    // What a validator says wins over the field's own keywords, so the validators come last.
    const schema = Object.assign(
      {},
      this._node(node),
      doc.description === undefined ? {} : { description: doc.description },
      doc.examples.length === 0 ? {} : { examples: doc.examples },
      doc.deprecated === undefined ? {} : { deprecated: true },
      // Read from input, never sent out.
      spec.exclude || isSecret ? { writeOnly: true } : {},
      logPipes.includes(PII) || isSecret ? { 'x-pii': true } : {},
      ...limits,
    ) as JsonSchema;
    if (schema['readOnly'] === true && schema['writeOnly'] === true) {
      throw new DeveloperError(
        'leyyo.doc.read-write-conflict',
        `${cls.name}.${spec.name} is both read-only and write-only (a validator against @Exclude or @Secret)`,
        { owner: cls.name, field: spec.name },
      );
    }
    return schema;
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

  /** The class a type name stands for: its FQN, or the name leyyo/core gave a class without one. */
  private _classOf(name: string): AnyClass | undefined {
    const byFqn = findByFqn(name);
    if (typeof byFqn === 'function') {
      return byFqn as AnyClass;
    }
    // Classes without an FQN are known by the names `classNode` gave them (`OrderDto$3`); the
    // DTOs among them carry `@Field`, the others were given to this builder.
    if (name.includes('$') && !this._classes.has(name)) {
      for (const cls of registry.classesBy(registry.get(Field))) {
        this._remember(cls);
      }
    }
    return this._classes.get(name);
  }

  private _remember(cls: AnyClass): void {
    this._classes.set(classNode(cls).name, cls);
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

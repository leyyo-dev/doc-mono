import { createHash } from 'node:crypto';
import { classOfNode, DeveloperError, getFqn, type AnyClass, type TypeNode } from '@leyyo/core';
import {
  LEYYO_KEYWORD,
  type FieldWidget,
  type UiDef,
  type UiDescriptor,
  type UiFilter,
  type UiGroup,
  type UiList,
  type UiProperty,
  type UiRules,
  type UiValues,
  type WidgetType,
} from '@leyyo/doc-types';
import { docOf } from './decorators.ts';
import { SchemaBuilder, type JsonSchema } from './schema.ts';

/** The keywords of JSON Schema a front end checks, as `UiRules` names them. */
const RULE_KEYWORDS: readonly Exclude<keyof UiRules, 'isUnique'>[] = [
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'pattern',
  'format',
  'minItems',
  'maxItems',
];

/** The widget of a text by its JSON Schema format. */
const FORMAT_WIDGETS: Readonly<Record<string, WidgetType>> = {
  email: 'email',
  'date-time': 'date-time',
  date: 'date',
  time: 'time',
  uri: 'link',
  url: 'link',
  duration: 'duration',
  password: 'password',
};

/** The developer error of a DTO the UI cannot show. */
function uiError(key: string, message: string, params: Record<string, unknown>): DeveloperError {
  return new DeveloperError(`leyyo.doc.${key}`, message, params);
}

/** The value of a keyword when it is a plain object. */
function objectOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : undefined;
}

/** Builds the UI descriptor of one DTO and of the DTOs its fields hold. */
class UiBuilder {
  private readonly _schemas = new SchemaBuilder({ keepOtherSide: true });
  private readonly _defs = new Map<string, UiDef>();
  /** The DTOs being built, so a DTO that holds itself is linked, never built again. */
  private readonly _building = new Set<string>();

  /** The descriptor of `cls`. */
  descriptor(cls: AnyClass): UiDescriptor {
    const root = this._def(cls, []);
    const defs = Object.fromEntries([...this._defs].filter(([name]) => name !== root.name));
    const content = { formatVersion: 1 as const, ...root, defs };
    const hash = createHash('sha256').update(JSON.stringify(content)).digest('hex');
    return { formatVersion: 1, hash, ...root, defs };
  }

  private _def(cls: AnyClass, args: readonly TypeNode[]): UiDef {
    const name = getFqn(cls);
    if (name === undefined) {
      throw uiError('ui-no-fqn', `${cls.name} has no FQN`, {
        dto: cls.name,
        hint: 'The texts of a UI are found by the FQN of its DTO (property.<field> below it).',
        fix: `Give ${cls.name} an FQN: @Fqn('<org>.<area>.${cls.name}').`,
      });
    }
    const known = this._defs.get(name);
    if (known !== undefined) {
      return known;
    }
    this._building.add(name);
    const form = docOf(cls).widget;
    const formOptions = form !== undefined && 'form' in form ? form.form : undefined;
    const properties: Record<string, UiProperty> = {};
    for (const field of this._schemas.fields(cls, args)) {
      const fieldWidget = docOf(cls, field.name).widget as FieldWidget | undefined;
      properties[field.name] = this._property(
        name,
        field.name,
        field.schema,
        field.node,
        field.isRequired,
        fieldWidget,
      );
    }
    const def: UiDef = {
      name,
      layout: formOptions?.sections ?? 'plain',
      properties,
      groups: this._groups(properties, formOptions?.sectionList ?? []),
    };
    this._defs.set(name, def);
    this._building.delete(name);
    return def;
  }

  /** The groups: those of `sectionList` in its order, then the others the fields name. */
  private _groups(
    properties: Readonly<Record<string, UiProperty>>,
    sectionList: readonly string[],
  ): Readonly<Record<string, UiGroup>> {
    const names = [...sectionList];
    for (const property of Object.values(properties)) {
      if (property.group !== undefined && !names.includes(property.group)) {
        names.push(property.group);
      }
    }
    return Object.fromEntries(names.map((group, order) => [group, { order }]));
  }

  private _property(
    owner: string,
    field: string,
    given: JsonSchema,
    node: TypeNode,
    isRequired: boolean,
    widget: FieldWidget | undefined,
  ): UiProperty {
    const { schema, isNullable } = this._unwrap(owner, field, given);
    const extension = objectOf(given[LEYYO_KEYWORD]) ?? {};
    const itemNode = this._present(node);
    const item = this._item(schema, itemNode);
    const values = this._values(schema, itemNode);
    const rules = this._rules(schema);
    const list = objectOf(extension['list']) as UiList | undefined;
    const filter = objectOf(extension['filter']) as UiFilter | undefined;
    const key = `property.${field}`;
    return {
      widget: widget?.type ?? this._widget(schema, extension, item !== undefined),
      title: { root: owner, key },
      ...(widget?.hint === undefined ? {} : { hint: { root: owner, key: `${key}#hint` } }),
      ...(widget?.info === undefined ? {} : { info: { root: owner, key: `${key}#info` } }),
      ...(widget?.section === undefined ? {} : { group: widget.section }),
      isRequired,
      ...(given['readOnly'] === true || schema['readOnly'] === true ? { isReadOnly: true } : {}),
      ...(given['writeOnly'] === true || schema['writeOnly'] === true ? { isWriteOnly: true } : {}),
      ...(isNullable ? { isNullable: true } : {}),
      ...(rules === undefined ? {} : { rules }),
      ...(widget?.options === undefined ? {} : { options: widget.options }),
      ...(values === undefined ? {} : { values }),
      ...(item === undefined ? {} : { item }),
      ...(list === undefined || Object.keys(list).length === 0 ? {} : { list }),
      ...(filter === undefined ? {} : { filter }),
    };
  }

  /**
   * The schema without its `null` member, and whether it had one. Any other union is the
   * developer error `leyyo.doc.ui-union`: a form cannot tell which shape to show.
   */
  private _unwrap(
    owner: string,
    field: string,
    schema: JsonSchema,
  ): { schema: JsonSchema; isNullable: boolean } {
    const members = (schema['anyOf'] ?? schema['oneOf']) as readonly JsonSchema[] | undefined;
    if (members === undefined) {
      return { schema, isNullable: false };
    }
    const present = members.filter((m) => !('const' in m && m['const'] === null));
    const [only] = present;
    if (present.length === 1 && only !== undefined) {
      return { schema: only, isNullable: present.length < members.length };
    }
    throw uiError('ui-union', `${owner}.${field} is a union of several types`, {
      dto: owner,
      field,
      hint: 'The first version of the UI descriptor shows one type per field (todo doc-184).',
      fix: 'Give the field one type, or split it into fields of their own.',
    });
  }

  /** The type of a field without `undefined` and `null`, the item type of an array. */
  private _present(node: TypeNode): TypeNode {
    if (node.kind === 'union') {
      const present = node.items.filter(
        (i) => !(i.kind === 'ref' && (i.name === 'undefined' || i.name === 'null')),
      );
      const [only] = present;
      return present.length === 1 && only !== undefined ? this._present(only) : node;
    }
    return node.kind === 'array' ? this._present(node.item) : node;
  }

  /** The FQN of the DTO a field holds (or of the items of a list of DTOs), built into `defs`. */
  private _item(schema: JsonSchema, node: TypeNode): string | undefined {
    const items = objectOf(schema['items']);
    const ref = (schema['$ref'] ?? items?.['$ref']) as string | undefined;
    if (ref === undefined || node.kind !== 'ref') {
      return undefined;
    }
    const cls = classOfNode(node) as AnyClass | undefined;
    if (cls === undefined) {
      return undefined;
    }
    const name = getFqn(cls);
    if (name !== undefined && !this._building.has(name)) {
      this._def(cls, node.args);
    }
    return name;
  }

  /** The values of a literal, an enum or a union of constants. */
  private _values(schema: JsonSchema, node: TypeNode): UiValues | undefined {
    const items = objectOf(schema['items']);
    const values = (schema['enum'] ?? items?.['enum']) as readonly (string | number)[] | undefined;
    if (values === undefined) {
      return undefined;
    }
    const literal = node.kind === 'ref' && node.name.includes('.') ? node.name : undefined;
    return { items: values, ...(literal === undefined ? {} : { literal }) };
  }

  private _rules(schema: JsonSchema): UiRules | undefined {
    const rules: Record<string, unknown> = {};
    for (const keyword of RULE_KEYWORDS) {
      if (schema[keyword] !== undefined) {
        rules[keyword] = schema[keyword];
      }
    }
    if (schema['uniqueItems'] === true) {
      rules['isUnique'] = true;
    }
    return Object.keys(rules).length === 0 ? undefined : rules;
  }

  /** The default widget of a field by its schema, when the DTO names none. */
  private _widget(
    schema: JsonSchema,
    extension: Readonly<Record<string, unknown>>,
    isDto: boolean,
  ): WidgetType {
    const relation = objectOf(extension['relation']);
    if (relation !== undefined) {
      return relation['kind'] === 'many-to-many' || relation['kind'] === 'one-to-many'
        ? 'refs'
        : 'ref';
    }
    if (schema['writeOnly'] === true && schema['format'] !== 'password') {
      return 'secret';
    }
    const items = objectOf(schema['items']);
    if (schema['type'] === 'array') {
      if (items?.['enum'] !== undefined) {
        return 'multi-combo';
      }
      if (isDto) {
        return 'table';
      }
      return items?.['type'] === 'string' ? 'tags' : 'list';
    }
    if (schema['enum'] !== undefined) {
      return 'combo';
    }
    if (isDto) {
      return 'group';
    }
    switch (schema['type']) {
      case 'number':
      case 'integer':
        return 'number';
      case 'boolean':
        return 'checkbox';
      case 'object':
        return 'key-value';
      case 'string':
        return FORMAT_WIDGETS[String(schema['format'])] ?? 'text';
      default:
        return 'text';
    }
  }
}

/**
 * The UI descriptor of a DTO: its fields with their widgets, labels, checks, values, list and
 * filter settings, and its groups, every default resolved from its JSON Schema (`x-leyyo`
 * included), with the DTOs its fields hold in `defs`. A front end shows a form, a list or a filter
 * from it without reading JSON Schema; it is generated, never written by hand.
 * @throws {DeveloperError} `leyyo.doc.ui-no-fqn` (a DTO without an FQN), `leyyo.doc.ui-union`
 * (a field of several types).
 */
export function uiOf(cls: AnyClass): UiDescriptor {
  return new UiBuilder().descriptor(cls);
}

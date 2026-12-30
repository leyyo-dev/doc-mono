import { createHash } from 'node:crypto';
import {
  classOfNode,
  DeveloperError,
  findByFqn,
  getFqn,
  isShape,
  type AnyClass,
  type FieldSpec,
  type FieldValidator,
  type TypeNode,
} from '@leyyo/core';
import {
  LEYYO_KEYWORD,
  WIDGET_CHOICES,
  type CardSlot,
  type FieldWidget,
  type FormGroup,
  type UiAccess,
  type UiDef,
  type UiDescriptor,
  type UiFilter,
  type UiGroup,
  type UiList,
  type UiMode,
  type UiOverlay,
  type UiProperty,
  type UiDeprecatedValue,
  type UiPipe,
  type UiValueType,
  UiValueTypeItems,
  type UiRelation,
  type UiValidator,
  type UiRules,
  type UiValues,
  type WidgetKind,
  type WidgetName,
  type WidgetType,
} from '@leyyo/doc-types';
import { docOf, widgetOptions } from './decorators.ts';
import { leyyoKeyword } from './leyyo-keyword.ts';
import { SchemaBuilder, type JsonSchema } from './schema.ts';
import { ruleWidgets } from './rule-widgets.ts';
import { typeWidgets } from './type-widgets.ts';
import { widgetTypes } from './widget-types.ts';
import { uiOverlayTool } from './ui-overlay.tool.ts';

/** The options of `uiOf`. */
export interface UiOptions {
  /**
   * The overlays of a designer by the FQN of their DTO (`src/assets/leyyo/ui-overlay/<fqn>.json`,
   * which `leyyo ui` reads): each goes on the descriptor of its DTO, the one asked for and the ones
   * in `defs`.
   */
  readonly overlays?: Readonly<Record<string, UiOverlay>>;
}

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

/** The kind of a text by its JSON Schema format. */
const FORMAT_KINDS: Readonly<Record<string, WidgetKind>> = {
  email: 'email',
  'date-time': 'date-time',
  date: 'date',
  time: 'time',
  uri: 'link',
  url: 'link',
  duration: 'duration',
  password: 'password',
};

/** What the widgets of a field are found by. */
interface FieldShape {
  readonly schema: JsonSchema;
  readonly extension: Readonly<Record<string, unknown>>;
  readonly node: TypeNode;
  readonly isDto: boolean;
  readonly validatorsOf: readonly FieldValidator[];
}

/** The developer error of a DTO the UI cannot show. */
function uiError(key: string, message: string, params: Record<string, unknown>): DeveloperError {
  // eslint-disable-next-line leyyo/developer-error-key -- the callers pass the rest of the key as a literal
  return new DeveloperError(`leyyo.doc.${key}`, message, params);
}

/** The value of a keyword when it is a plain object. */
function objectOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : undefined;
}

/** The modes of a field the backend computes (`@Widget({ isDerived })`): only shown. */
const DERIVED_MODES: Readonly<Record<UiMode, UiAccess>> = {
  create: 'hidden',
  edit: 'hidden',
  view: 'read-only',
  clone: 'hidden',
};

/** The modes of a field the form keeps without showing it (`@Widget({ isKept })`). */
const KEPT_MODES: Readonly<Record<UiMode, UiAccess>> = {
  create: 'hidden',
  edit: 'hidden',
  view: 'hidden',
  clone: 'hidden',
};

/** Builds the UI descriptor of one DTO and of the DTOs its fields hold. */
class UiBuilder {
  private readonly _schemas = new SchemaBuilder({ keepOtherSide: true });
  /** Two instances per DTO, for the initializers of its fields; none when it cannot be made. */
  private readonly _instances = new Map<AnyClass, readonly Readonly<Record<string, unknown>>[]>();
  private readonly _defs = new Map<string, UiDef>();
  /** The DTOs being built, so a DTO that holds itself is linked, never built again. */
  private readonly _building = new Set<string>();

  constructor(private readonly _options: UiOptions) {}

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
        this._default(cls, field.spec),
        field.spec.validators,
      );
    }
    this._checkConditions(name, properties);
    const overlay = this._options.overlays?.[name];
    const shown =
      overlay === undefined ? properties : uiOverlayTool.properties(name, properties, overlay);
    const given = formOptions?.groups ?? {};
    const groups = this._groups(
      name,
      shown,
      formOptions?.sectionList ?? [],
      overlay === undefined ? given : uiOverlayTool.given(given, overlay),
    );
    const def: UiDef = {
      name,
      ...(formOptions?.description === true
        ? { description: { root: name, key: 'meta.description' } }
        : {}),
      layout: overlay?.layout ?? formOptions?.sections ?? 'plain',
      properties: this._cards(shown),
      groups: overlay === undefined ? groups : uiOverlayTool.groups(name, groups, overlay),
    };
    this._defs.set(name, def);
    this._building.delete(name);
    return def;
  }

  /**
   * The groups: those of `sectionList` in its order, then the others of `groups`, then the others
   * the fields name; each placed among the groups of its parent in that order. A group with groups
   * inside shows them `plain` unless it says otherwise.
   */
  private _groups(
    owner: string,
    properties: Readonly<Record<string, UiProperty>>,
    sectionList: readonly string[],
    given: Readonly<Record<string, FormGroup>>,
  ): Readonly<Record<string, UiGroup>> {
    const names = [...sectionList];
    const add = (group: string | undefined): void => {
      if (group !== undefined && !names.includes(group)) {
        names.push(group);
      }
    };
    Object.keys(given).forEach(add);
    Object.values(properties).forEach((p) => {
      add(p.group);
    });
    const counts = new Map<string | undefined, number>();
    const groups: Record<string, UiGroup> = {};
    for (const group of names) {
      const { parent, layout } = given[group] ?? {};
      const order = counts.get(parent) ?? 0;
      counts.set(parent, order + 1);
      const hasGroups = names.some((other) => given[other]?.parent === group);
      const shown = layout ?? (hasGroups ? 'plain' : undefined);
      groups[group] = {
        title: { root: owner, key: `section.${group}` },
        order,
        ...(parent === undefined ? {} : { parent }),
        ...(shown === undefined ? {} : { layout: shown }),
      };
    }
    return groups;
  }

  /**
   * The places of the fields on the card of a list: those `@Widget({ card })` gives; when no
   * field of the DTO gives one, the default columns of the list (`list.isDefault`) in their
   * order: the title, the subtitle, then the body.
   */
  private _cards(
    properties: Readonly<Record<string, UiProperty>>,
  ): Readonly<Record<string, UiProperty>> {
    const entries = Object.entries(properties);
    if (entries.some(([, p]) => p.card !== undefined)) {
      return properties;
    }
    const slots: readonly CardSlot[] = ['title', 'subtitle'];
    let at = 0;
    return Object.fromEntries(
      entries.map(([field, p]) => {
        if (p.list?.isDefault !== true) {
          return [field, p];
        }
        const card = slots[at++] ?? 'body';
        return [field, { ...p, card }];
      }),
    );
  }

  /**
   * What each mode does with a field: `@Widget({ modes })` over the default of its schema. A
   * `readOnly` field (set by the server) is hidden while a record is made (`create`, `clone`) and
   * only shown otherwise; a `writeOnly` one (a password) is never shown back (`view`); `view`
   * only shows the others, and the other modes edit them.
   */
  private _modes(
    isReadOnly: boolean,
    isWriteOnly: boolean,
    given: Readonly<Partial<Record<UiMode, UiAccess>>> | undefined,
  ): Readonly<Record<UiMode, UiAccess>> {
    const made: UiAccess = isReadOnly ? 'hidden' : 'editable';
    return {
      create: made,
      edit: isReadOnly ? 'read-only' : 'editable',
      view: isWriteOnly ? 'hidden' : 'read-only',
      clone: made,
      ...given,
    };
  }

  private _property(
    owner: string,
    field: string,
    given: JsonSchema,
    node: TypeNode,
    isRequired: boolean,
    widget: FieldWidget | undefined,
    fallback: unknown,
    validatorsOf: readonly FieldValidator[],
  ): UiProperty {
    const { schema, isNullable } = this._unwrap(owner, field, given);
    const extension = objectOf(given[LEYYO_KEYWORD]) ?? {};
    const itemNode = this._present(node);
    const item = this._item(schema, itemNode);
    const values = this._values(schema, itemNode);
    const rules = this._rules(schema);
    const list = objectOf(extension['list']) as UiList | undefined;
    const filter = objectOf(extension['filter']) as UiFilter | undefined;
    const transitions = objectOf(extension['transitions']) as UiProperty['transitions'];
    const relation = this._relation(extension['relation']);
    const valueType = this._valueType(schema);
    const fileFields = this._fileFields(owner, field, extension['file']);
    const deprecatedValues = this._deprecatedValues(schema);
    const validators = this._named(extension['rules'], 'rule') as UiValidator[] | undefined;
    const pipes = this._named(extension['pipes'], 'pipe') as UiPipe[] | undefined;
    const key = `property.${field}`;
    const ofField = { schema, extension, node: itemNode, isDto: item !== undefined, validatorsOf };
    const widgets: readonly [WidgetName, ...WidgetName[]] =
      widget?.type === undefined ? this._widgets(owner, field, ofField) : [widget.type];
    const fallbackWidget = widgetTypes.isOwn(widgets[0])
      ? undefined
      : this._fallback(owner, field, ofField);
    if (widget?.type === undefined && widget?.options !== undefined) {
      // The widget came from the field's type: its options are checked against it here (doc-207).
      const extra = widgetOptions.unknownOf(widgets[0], widget.options);
      if (extra.length > 0) {
        throw uiError(
          'ui-widget-options',
          `${owner}.${field} gives the ${widgets[0]} widget options it does not read: ${extra.join(', ')}`,
          {
            dto: owner,
            field,
            widget: widgets[0],
            options: extra,
            hint: 'Without a type in @Widget the widget comes from the field type, and the options must be ones it reads.',
            fix: `${widgetOptions.fixOf(widgets[0])} Or name the widget: @Widget({ type, options }).`,
          },
        );
      }
    }
    const isDerived = widget?.isDerived === true;
    const isWriteOnly = given['writeOnly'] === true || schema['writeOnly'] === true;
    if (isDerived && isWriteOnly) {
      throw uiError('ui-derived', `${owner}.${field} is derived and write-only`, {
        dto: owner,
        field,
        hint: 'A derived field is computed by the backend and only shown; a write-only one is only sent.',
        fix: `Leave out @Widget({ isDerived }) or the write-only mark of ${owner}.${field}.`,
      });
    }
    // A derived field is computed by the backend: never sent, so read-only (no default).
    const isReadOnly = isDerived || given['readOnly'] === true || schema['readOnly'] === true;
    return {
      widget: widgets[0],
      widgets,
      ...(fallbackWidget === undefined ? {} : { fallbackWidget }),
      title: { root: owner, key },
      ...(widget?.hint === true ? { hint: { root: owner, key: `${key}#hint` } } : {}),
      ...(widget?.info === true ? { info: { root: owner, key: `${key}#info` } } : {}),
      ...(widget?.description === true
        ? { description: { root: owner, key: `${key}#description` } }
        : {}),
      ...(widget?.placeholder === true
        ? { placeholder: { root: owner, key: `${key}#placeholder` } }
        : {}),
      ...(widget?.section === undefined ? {} : { group: widget.section }),
      isRequired,
      ...(fallback === undefined || isReadOnly ? {} : { default: fallback }),
      ...(isReadOnly ? { isReadOnly: true } : {}),
      ...(isWriteOnly ? { isWriteOnly: true } : {}),
      valueType,
      ...(isNullable ? { isNullable: true } : {}),
      ...(rules === undefined ? {} : { rules }),
      ...(validators === undefined ? {} : { validators }),
      ...(pipes === undefined ? {} : { pipes }),
      ...(widget?.options === undefined
        ? {}
        : { options: widget.options as Readonly<Record<string, unknown>> }),
      ...(values === undefined ? {} : { values }),
      ...(deprecatedValues === undefined ? {} : { deprecatedValues }),
      ...(fileFields === undefined ? {} : { fileFields }),
      ...(item === undefined ? {} : { item }),
      ...(list === undefined || Object.keys(list).length === 0 ? {} : { list }),
      ...(filter === undefined ? {} : { filter }),
      modes:
        widget?.isKept === true
          ? KEPT_MODES
          : isDerived
            ? { ...DERIVED_MODES, ...widget.modes }
            : this._modes(isReadOnly, isWriteOnly, widget?.modes),
      ...(widget?.isKept === true ? { isKept: true } : {}),
      ...(isDerived ? { isDerived: true } : {}),
      ...(widget?.showIf === undefined ? {} : { showIf: widget.showIf }),
      ...(widget?.card === undefined ? {} : { card: widget.card }),
      ...(transitions === undefined ? {} : { transitions }),
      ...(relation === undefined ? {} : { relation }),
    };
  }

  /**
   * Refuses a `showIf` that names no other field of the DTO.
   * @throws {DeveloperError} `leyyo.doc.ui-show-if`
   */
  private _checkConditions(owner: string, properties: Readonly<Record<string, UiProperty>>): void {
    for (const [field, p] of Object.entries(properties)) {
      const other = p.showIf?.field;
      if (other !== undefined && (other === field || properties[other] === undefined)) {
        throw uiError('ui-show-if', `${owner}.${field} is shown by ${other}, no other field`, {
          dto: owner,
          field,
          showIf: other,
          hint: 'showIf names another field of the same DTO, whose value shows this one.',
          fix: `Name a field of ${owner} other than ${field} in showIf.`,
        });
      }
    }
  }

  /** The relation of `x-leyyo.relation`, when it names its target, kind and role. */
  /**
   * The entries of `x-leyyo.rules` or `x-leyyo.pipes` that name their rule or pipe (`key`), as the
   * schema wrote them; none when the list is empty (doc-200).
   */
  private _named(
    given: unknown,
    key: 'rule' | 'pipe',
  ): Readonly<Record<string, unknown>>[] | undefined {
    if (!Array.isArray(given)) {
      return undefined;
    }
    const named = given
      .map((e) => objectOf(e))
      .filter((e): e is Readonly<Record<string, unknown>> => typeof e?.[key] === 'string');
    return named.length === 0 ? undefined : named;
  }

  /**
   * The JSON type of a field's value (doc-205): its schema's `type` (the one that is not `null`),
   * else what the schema says by its shape (a ref or properties: `object`; items: `array`; an
   * `enum` or a `const`: the type of its values); a schema that says nothing (`unknown`) is
   * `object`, any JSON.
   */
  private _valueType(schema: JsonSchema): UiValueType {
    const given = schema['type'];
    const types = (Array.isArray(given) ? given : [given]).filter(
      (t): t is string => typeof t === 'string' && t !== 'null',
    );
    const first = types.find((t): t is UiValueType =>
      (UiValueTypeItems as readonly string[]).includes(t),
    );
    if (first !== undefined) {
      return first;
    }
    if (schema['items'] !== undefined) {
      return 'array';
    }
    const values = Array.isArray(schema['enum'])
      ? (schema['enum'] as unknown[])
      : 'const' in schema
        ? [schema['const']]
        : [];
    const value = values.find((v) => v !== null);
    if (typeof value === 'string' || typeof value === 'boolean') {
      return typeof value === 'string' ? 'string' : 'boolean';
    }
    if (typeof value === 'number') {
      return Number.isInteger(value) && values.every((v) => Number.isInteger(v))
        ? 'integer'
        : 'number';
    }
    return 'object';
  }

  /** The deprecated values of a field or of its items (`x-leyyo.deprecatedValues`, doc-201). */
  private _deprecatedValues(schema: JsonSchema): UiDeprecatedValue[] | undefined {
    const items = objectOf(schema['items']);
    const listed =
      leyyoKeyword.of(schema)['deprecatedValues'] ??
      (items === undefined ? undefined : leyyoKeyword.of(items)['deprecatedValues']);
    if (!Array.isArray(listed)) {
      return undefined;
    }
    const out = listed.flatMap((e): UiDeprecatedValue[] => {
      const entry = objectOf(e);
      const value = entry?.['value'];
      if (typeof value !== 'string' && typeof value !== 'number') {
        return [];
      }
      const { since, removeIn, use } = entry ?? {};
      return [
        {
          value,
          ...(typeof since === 'string' ? { since } : {}),
          ...(typeof removeIn === 'string' ? { removeIn } : {}),
          ...(typeof use === 'string' || typeof use === 'number' ? { use } : {}),
        },
      ];
    });
    return out.length === 0 ? undefined : out;
  }

  /**
   * The DTO of the `custom` values of a wrapped file (`x-leyyo.file.custom`, an FQN), built into
   * `defs` (doc-209).
   * @throws {DeveloperError} `leyyo.doc.ui-file-fields` for an FQN that names no DTO.
   */
  private _fileFields(owner: string, field: string, given: unknown): string | undefined {
    const custom = objectOf(given)?.['custom'];
    if (typeof custom !== 'string') {
      return undefined;
    }
    const cls = findByFqn(custom);
    if (typeof cls !== 'function') {
      throw uiError(
        'ui-file-fields',
        `${owner}.${field} names ${custom} for the values of its file, which is no DTO`,
        {
          dto: owner,
          field,
          custom,
          hint: 'The values of a wrapped file are described by a DTO class with an FQN.',
          fix: 'Give the custom DTO an FQN (@Fqn) and load its module before the descriptor is made.',
        },
      );
    }
    if (!this._building.has(custom)) {
      this._def(cls as AnyClass, []);
    }
    return custom;
  }

  private _relation(given: unknown): UiRelation | undefined {
    const relation = objectOf(given);
    const { target, kind, role } = relation ?? {};
    return typeof target === 'string' && typeof kind === 'string' && typeof role === 'string'
      ? { target, kind, role }
      : undefined;
  }

  /**
   * The default of a field as JSON: what its default pipes give a missing value (`@Default`, a
   * format's `{ default }`), else its initializer (`x = 10`, `_initialOf`). A `PartialType` has
   * neither (doc-199).
   */
  private _default(cls: AnyClass, spec: FieldSpec): unknown {
    let value: unknown;
    for (const pipe of spec.pipes.get('beforeCast') ?? []) {
      if (pipe.spec.isDefault === true && pipe.scope === 'self') {
        value = pipe.spec.transform(value, pipe.options, {
          mode: 'beforeCast',
          owner: cls,
          field: spec.name,
          scope: 'self',
          node: spec.node,
        });
      }
    }
    if (value === undefined) {
      return this._initialOf(cls, spec.name);
    }
    return this._json(value);
  }

  /**
   * The initializer of a field as JSON, read from two instances of the DTO: one that differs
   * between them (`id = randomUUID()`) or is a date (`createdAt = new Date()`) is made per record,
   * so it is no default. None for a shape or a constructor that throws.
   */
  private _initialOf(cls: AnyClass, field: string): unknown {
    let pair = this._instances.get(cls);
    if (pair === undefined) {
      pair = [];
      if (!isShape(cls) && cls.length === 0) {
        try {
          const make = cls as new () => Record<string, unknown>;
          pair = [new make(), new make()];
        } catch {
          pair = [];
        }
      }
      this._instances.set(cls, pair);
    }
    const [first, second] = pair;
    const value = first?.[field];
    if (value === undefined || value instanceof Date) {
      return undefined;
    }
    const json = this._json(value);
    return JSON.stringify(json) === JSON.stringify(this._json(second?.[field])) ? json : undefined;
  }

  /**
   * A value as JSON: a date as its ISO text; `undefined` for what JSON cannot hold (a map, a set,
   * a class instance, a function, a number that is not finite), also inside objects and arrays.
   */
  private _json(value: unknown): unknown {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : undefined;
    }
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
    }
    if (Array.isArray(value)) {
      const items = value.map((i: unknown) => this._json(i));
      return items.includes(undefined) ? undefined : items;
    }
    if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      const entries = Object.entries(value).map(([k, v]) => [k, this._json(v)] as const);
      return entries.some(([, v]) => v === undefined) ? undefined : Object.fromEntries(entries);
    }
    return undefined;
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
      hint: 'The UI descriptor shows one type per field.',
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

  /**
   * The widgets of a field when the DTO fixes none, the default first: the ones its validators
   * name (`x-leyyo.widgets`), else the ones of its type (`typeWidgets`), else the ones of
   * the rule of a text (`ruleWidgets`), else `WIDGET_CHOICES` by the kind of its schema.
   */
  private _widgets(
    owner: string,
    field: string,
    given: FieldShape,
  ): readonly [WidgetName, ...WidgetName[]] {
    const named = given.extension['widgets'];
    if (Array.isArray(named) && named.length > 0) {
      const wrong = named.filter((w) => !widgetTypes.has(w));
      if (wrong.length > 0) {
        throw uiError('invalid-widget', `A rule of ${owner}.${field} names no widgets`, {
          dto: owner,
          field,
          widgets: wrong.map(String),
          hint: 'The widgets a rule names in its schema part (x-leyyo.widgets) are of WidgetTypeItems or defined with widgetTypes.define.',
          fix: "Correct the names, or define the widget in a file the DTO imports: widgetTypes.define('acme.rating', []).",
        });
      }
      return named as unknown as readonly [WidgetName, ...WidgetName[]];
    }
    const ofType = given.node.kind === 'ref' ? typeWidgets.of(given.node.name) : undefined;
    return ofType ?? this._ownWidgets(given);
  }

  /** The widgets of leyyo for a field: of the rule of a text, else by the kind of its schema. */
  private _ownWidgets(given: FieldShape): readonly [WidgetType, ...WidgetType[]] {
    const kind = this._kind(given.schema, given.extension, given.isDto);
    const ofRule =
      kind === 'text' || kind === 'secret' ? ruleWidgets.of(given.validatorsOf) : undefined;
    return ofRule ?? WIDGET_CHOICES[kind];
  }

  /**
   * The widget of leyyo shown where an added one is not known: the first one of leyyo the rules or
   * the type of the field name, else the default of leyyo. A password never falls back to a text.
   */
  private _fallback(owner: string, field: string, given: FieldShape): WidgetType {
    return (
      this._widgets(owner, field, given).find((w) => widgetTypes.isOwn(w)) ??
      this._ownWidgets(given)[0]
    );
  }

  /** The kind of the schema of a field, the key of its widgets in `WIDGET_CHOICES`. */
  private _kind(
    schema: JsonSchema,
    extension: Readonly<Record<string, unknown>>,
    isDto: boolean,
  ): WidgetKind {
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
        return 'value-list';
      }
      if (isDto) {
        return 'dto-list';
      }
      return items?.['type'] === 'string' ? 'text-list' : 'list';
    }
    if (schema['enum'] !== undefined) {
      return 'values';
    }
    if (isDto) {
      return 'dto';
    }
    switch (schema['type']) {
      case 'number':
      case 'integer':
        return 'number';
      case 'boolean':
        return 'boolean';
      case 'object':
        return 'map';
      case 'string':
        return FORMAT_KINDS[String(schema['format'])] ?? 'text';
      default:
        return 'text';
    }
  }
}

/**
 * The UI descriptor of a DTO: its fields with their widgets, labels, checks, values, list,
 * filter and card settings and what each mode of the form does with them, and its groups, every default resolved from its JSON Schema (`x-leyyo`
 * included), with the DTOs its fields hold in `defs`. A front end shows a form, a list or a filter
 * from it without reading JSON Schema; it is generated, never written by hand.
 * The overlays of `options` go on top (`UiOverlay`): how a designer shows the DTO, never what it
 * is; the `hash` covers them.
 * @throws {DeveloperError} `leyyo.doc.ui-no-fqn` (a DTO without an FQN), `leyyo.doc.ui-union`
 * (a field of several types), `leyyo.doc.ui-overlay` (an overlay that changes what the DTO is or
 * picks a widget the field does not allow).
 */
export function uiOf(cls: AnyClass, options: UiOptions = {}): UiDescriptor {
  return new UiBuilder(options).descriptor(cls);
}

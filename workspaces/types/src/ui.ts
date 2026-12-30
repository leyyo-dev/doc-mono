import type { UiValueType } from './ui-value-type.ts';
import type { CardSlot } from './card-slot.ts';
import type { FormLayout } from './form-layout.ts';
import type { UiCondition } from './types.ts';
import type { UiAccess } from './ui-access.ts';
import type { UiMode } from './ui-mode.ts';
import type { WidgetName } from './custom-widget.ts';
import type { WidgetType } from './widget-type.ts';

/**
 * A text of the UI, by its place in the text files (the leyyo `txt` rule): the root key (the FQN of
 * the DTO or the literal) and the key below it, with a variation after `#` (`property.code#hint`).
 * The descriptor never holds a text itself; a front end looks the key up in its texts, and a
 * missing variation is missing.
 */
export interface UiText {
  /** The root key: an FQN. */
  readonly root: string;
  /** The key below the root: `property.code`, `property.code#hint`, `red`. */
  readonly key: string;
}

/** The checks of a value, as JSON Schema says them, for a front end to check before sending. */
export interface UiRules {
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly exclusiveMinimum?: number;
  readonly exclusiveMaximum?: number;
  readonly multipleOf?: number;
  /** A regular expression (ECMA-262) the text matches. */
  readonly pattern?: string;
  /** The JSON Schema format of a text (`email`, `date-time`, `uri`, ...). */
  readonly format?: string;
  readonly minItems?: number;
  readonly maxItems?: number;
  /** The items of an array are different from each other. */
  readonly isUnique?: true;
}

/** The values a field may take (a literal, an enum, a union of constants). */
export interface UiValues {
  /** The values, in their order. */
  readonly items: readonly (string | number)[];
  /** The FQN of the literal or enum, the root of the texts of its values; none for a plain union. */
  readonly literal?: string;
}

/** How a list shows a field; absent when the list does not. */
export interface UiList {
  /** A column of the list when the caller names no fields (`@InList`). */
  readonly isDefault?: true;
  /** The list may be sorted by it (`@Sortable`). */
  readonly isSortable?: true;
}

/** How a list filters a field (`x-leyyo.filter`); absent when the field is not filterable. */
export interface UiFilter {
  /** The operators the field takes; left out when its type does not say them. */
  readonly ops?: readonly string[];
  /** In the filter row of its list by default. */
  readonly isFavorite?: true;
  /** `matches` takes a regular expression too. */
  readonly isRegex?: true;
}

/**
 * A rule of a field that JSON Schema has no keyword for (`x-leyyo.rules`): its FQN and its options
 * when JSON can write them. A client runs the rules it knows by their FQN and skips the others;
 * the backend checks every rule anyway.
 */
export interface UiValidator {
  /** The FQN of the validator (`leyyo.rule.Iban`). */
  readonly rule: string;
  readonly options?: unknown;
}

/**
 * A pipe that changes the value of a field on its way in (`x-leyyo.pipes`): its FQN, its mode
 * (`beforeCast`, `afterCast`, ...) and its options when JSON can write them. A client may apply
 * the ones it knows (trim a text while it is typed); the backend applies every pipe anyway.
 */
export interface UiPipe {
  /** The FQN of the pipe (`leyyo.core.Trim`). */
  readonly pipe: string;
  readonly mode: string;
  readonly options?: unknown;
}

/** The relation of a `ref` or `refs` field to another entity (`x-leyyo.relation`). */
export interface UiRelation {
  /** The FQN of the target entity, the name of its descriptor too. */
  readonly target: string;
  /**
   * `many-to-one`, `one-to-one`, `many-to-many` or `one-to-many` (`RelationKind` of the entity
   * types); `refs` holds several, the others one.
   */
  readonly kind: string;
  /** What the target is to the record: `parent` (it owns it) or `peer` (`RelationRole`). */
  readonly role: string;
}

/** One field of a DTO as the UI shows it, every default resolved. */
export interface UiProperty {
  /** The widget that shows and edits it. */
  readonly widget: WidgetName;
  /**
   * The widgets it may be shown with, the default first: only `widget` when the DTO fixes it
   * (`@Widget({ type })`), else the ones its type names, else `WIDGET_CHOICES` by its kind.
   */
  readonly widgets: readonly [WidgetName, ...WidgetName[]];
  /**
   * There when `widget` is an added one (`widgetTypes.define` of `@leyyo/doc`): the widget of leyyo
   * a front end that does not know it shows in its place, without `options`, which are of `widget`.
   */
  readonly fallbackWidget?: WidgetType;
  /** The label: `{ root: <DTO FQN>, key: 'property.<field>' }`. */
  readonly title: UiText;
  /** A short text with the field (`property.<field>#hint`), when the DTO asks for one. */
  readonly hint?: UiText;
  /** A longer text on demand (`property.<field>#info`), when the DTO asks for one. */
  readonly info?: UiText;
  /** What it holds (`property.<field>#description`), when the DTO asks for one (doc-206). */
  readonly description?: UiText;
  /** A text in the empty field (`property.<field>#placeholder`), when the DTO asks for one. */
  readonly placeholder?: UiText;
  /** The group it is shown in; absent: the top of the form, before the groups. */
  readonly group?: string;
  /** The field must have a value. */
  readonly isRequired: boolean;
  /**
   * The value a new record starts with, as JSON (a date as its ISO text): what the field's default
   * pipes give (`@Default(x)`, `Integer<{ default: 10 }>`), else its initializer (`x = 10`).
   * Absent on a read-only field and on a partial (PATCH) DTO; the edit mode never fills it in.
   */
  readonly default?: unknown;
  /** Only shown, never sent (`readOnly` in the schema). */
  readonly isReadOnly?: true;
  /** Only sent, never shown back (`writeOnly`: a password, a secret). */
  readonly isWriteOnly?: true;
  /** The JSON type of its value (doc-205); `null` is told by `isNullable`. */
  readonly valueType: UiValueType;
  /** It may be `null`. */
  readonly isNullable?: true;
  /** The checks of its value. */
  readonly rules?: UiRules;
  /** The rules without a JSON Schema keyword, in the order they run (doc-200). */
  readonly validators?: readonly UiValidator[];
  /** The pipes of the way in, in the order they run (doc-200). */
  readonly pipes?: readonly UiPipe[];
  /** The options of the widget, as the DTO gives them (`@Widget({ options })`). */
  readonly options?: Readonly<Record<string, unknown>>;
  /** The values it may take. */
  readonly values?: UiValues;
  /**
   * The values of `values` that are deprecated (`defineLiteral(..., { deprecated })`), in their
   * order (doc-201): a form keeps one a record holds and offers `use` instead for a new choice.
   */
  readonly deprecatedValues?: readonly UiDeprecatedValue[];
  /**
   * On a wrapped file (`file`, `multi-file`): the name of the definition (in `defs`) of the DTO of
   * the values of its use, `custom` (`@FileRelation({ isWrapped: true, custom })` of
   * `@leyyo/entity`, doc-209).
   */
  readonly fileFields?: string;
  /** The name of the definition (in `defs`) of a DTO field or of the items of a list of DTOs. */
  readonly item?: string;
  /** How a list shows it. */
  readonly list?: UiList;
  /** How a list filters it. */
  readonly filter?: UiFilter;
  /** Its relation, on a `ref` or `refs` field: the target entity, the kind and the role. */
  readonly relation?: UiRelation;
  /**
   * Never shown, but its value is kept and sent back with the record (`@Widget({ isKept })`);
   * every mode is `hidden`.
   */
  readonly isKept?: true;
  /**
   * Computed by the backend (`@Widget({ isDerived })`): never edited nor sent; hidden in `create`,
   * `edit` and `clone`, read-only in `view`, shown in the list. `isReadOnly` is `true` with it.
   */
  readonly isDerived?: true;
  /** Shown only while another field has a value, or one of `values` (`@Widget({ showIf })`). */
  readonly showIf?: UiCondition;
  /**
   * What each mode of the form does with it, resolved: every mode is given. A field hidden in
   * every mode is not in the form at all (it may still be in the list or on the card).
   */
  readonly modes: Readonly<Record<UiMode, UiAccess>>;
  /** Its place on the card of a list; absent: not on the card. */
  readonly card?: CardSlot;
  /**
   * The states of the field and the states each may move to (`@Transitions` of `@leyyo/core`),
   * data only, so a front end offers only the moves the backend accepts from the stored state:
   * `{ draft: ['sent'], sent: ['done', 'draft'], done: [] }`. The backend refuses any other move.
   */
  readonly transitions?: Readonly<Record<string, readonly string[]>>;
}

/** A deprecated value of a field (`x-leyyo.deprecatedValues`). */
export interface UiDeprecatedValue {
  readonly value: string | number;
  /** The version that deprecated it. */
  readonly since?: string;
  /** The version that removes it. */
  readonly removeIn?: string;
  /** The value to use instead. */
  readonly use?: string | number;
}

/** A group of fields: a section of the form. */
export interface UiGroup {
  /** Its label: `{ root: <DTO FQN>, key: 'section.<group>' }`. */
  readonly title: UiText;
  /** The place among the groups of the same parent, from 0. */
  readonly order: number;
  /** The group it is inside; absent: a group of the top. */
  readonly parent?: string;
  /** How its own groups are shown; absent when it has none. */
  readonly layout?: FormLayout;
}

/** The UI of one DTO. */
export interface UiDef {
  /** The FQN of the DTO. */
  readonly name: string;
  /** What the DTO is (`meta.description`), when it asks for one (`@Widget({ form: { description } })`, doc-206). */
  readonly description?: UiText;
  /** How the groups of the top are shown; `plain` when the DTO says nothing. */
  readonly layout: FormLayout;
  /** The fields, in the order the DTO declares them. */
  readonly properties: Readonly<Record<string, UiProperty>>;
  /** The groups, by name. */
  readonly groups: Readonly<Record<string, UiGroup>>;
}

/**
 * The UI descriptor of a DTO (`uiOf` of `@leyyo/doc`): generated from its JSON Schema with every
 * default resolved, so a front end shows a form, a list or a filter without reading JSON Schema.
 * Never written by hand.
 */
export interface UiDescriptor extends UiDef {
  /** The version of this shape; a front end refuses one it does not know. */
  readonly formatVersion: 1;
  /** The SHA-256 of the content (without itself), hex: the same content, the same hash. */
  readonly hash: string;
  /** The UIs of the DTOs its fields hold, by FQN (`item`). */
  readonly defs: Readonly<Record<string, UiDef>>;
}

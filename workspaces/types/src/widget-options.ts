import type { CustomWidgetType, WidgetName } from './custom-widget.ts';
import type { WidgetType } from './widget-type.ts';

/**
 * The options a list-backed choice reads: `lookup` names the source of its values when the
 * field has no relation (a `ref` gets it from `relation.target`); `isOpenable` lets the user open
 * the chosen record, `isAddable` add a new one from the box.
 */
export interface ChoiceWidgetOptions {
  /** The FQN of the lookup the values come from; only without a relation. */
  readonly lookup?: string;
  readonly isOpenable?: boolean;
  readonly isAddable?: boolean;
}

/** The options of the boxes that offer a subset of a list of codes. */
export interface CodesWidgetOptions {
  /** The codes offered; all of them when left out. */
  readonly codes?: readonly string[];
}

/** One node of a fixed tree (`tree`, `multi-tree`). */
export interface WidgetTreeNode {
  readonly id: string;
  readonly name: string;
  readonly children?: readonly WidgetTreeNode[];
  /** The node has children to load (a lookup tree). */
  readonly hasChildren?: boolean;
}

/** One column of a `table`; its label is a text key. */
export interface WidgetTableColumn {
  readonly key: string;
  /** The text key of the header. */
  readonly label: string;
  readonly type: 'text' | 'number' | 'boolean' | 'select' | 'date' | 'date-time';
  readonly options?: readonly (string | number)[];
  readonly isRequired?: boolean;
  readonly min?: number;
  readonly max?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
}

/** One field a `condition` offers; its label is a text key. */
export interface WidgetConditionField {
  readonly name: string;
  /** The text key of the field's name. */
  readonly label: string;
  readonly type: string;
  readonly options?: readonly (string | number)[];
  /** The FQN of the lookup of its values. */
  readonly lookup?: string;
}

/**
 * The options each widget reads from `@Widget({ options })` (`x-leyyo.widget.options`), the
 * defaults in the comments. What the descriptor says elsewhere is not repeated here: the limits
 * (`rules`: lengths, ranges, item counts), the values (`values`), the placeholder and the target
 * of a relation. A widget missing from the map reads no options.
 */
export interface WidgetOptionsMap {
  /** `minRows` (3), `maxRows` (12), `showCount`: the count of characters under the box. */
  readonly textarea: {
    readonly minRows?: number;
    readonly maxRows?: number;
    readonly showCount?: boolean;
  };
  /**
   * `step` (1), `precision` (the digits after the point), `unit` (a unit code shown after the
   * value), `grouping` (true: thousands separated).
   */
  readonly number: {
    readonly step?: number;
    readonly precision?: number;
    readonly unit?: string;
    readonly grouping?: boolean;
  };
  /** `step` (1), `unit` (a unit code shown after the value). */
  readonly slider: { readonly step?: number; readonly unit?: string };
  /** `strength`: a strength meter; `minScore` (0, of 0–4): the weakest score taken. */
  readonly password: { readonly strength?: boolean; readonly minScore?: number };
  /** `layout` (`switch`): the languages switched or as tabs; `isMultiline`: a text area each. */
  readonly i18n: { readonly layout?: 'switch' | 'tabs'; readonly isMultiline?: boolean };
  readonly combo: ChoiceWidgetOptions;
  readonly 'multi-combo': ChoiceWidgetOptions;
  readonly 'auto-suggest': ChoiceWidgetOptions;
  readonly 'multi-auto-suggest': ChoiceWidgetOptions;
  readonly ref: ChoiceWidgetOptions;
  readonly refs: ChoiceWidgetOptions;
  /** `maxItems`: the most tags. */
  readonly tags: { readonly maxItems?: number };
  /** `withSeconds`: the seconds too. */
  readonly time: { readonly withSeconds?: boolean };
  /** `accept`: media types or extensions, comma separated (HTML `accept`); `maxSizeBytes`. */
  readonly file: { readonly accept?: string; readonly maxSizeBytes?: number };
  /** `accept`, `maxSizeBytes` of each file, `maxItems`: the most files. */
  readonly 'multi-file': {
    readonly accept?: string;
    readonly maxSizeBytes?: number;
    readonly maxItems?: number;
  };
  /** `language` of the text, `minLines`, `maxLines`; left out: the editor's own. */
  readonly code: {
    readonly language?:
      | 'json'
      | 'javascript'
      | 'typescript'
      | 'sql'
      | 'html'
      | 'css'
      | 'xml'
      | 'python'
      | 'markdown'
      | 'shell'
      | 'powershell'
      | 'yaml'
      | 'text';
    readonly minLines?: number;
    readonly maxLines?: number;
  };
  /** `minLines` (8), `maxLines` (30). */
  readonly markdown: { readonly minLines?: number; readonly maxLines?: number };
  /** `precision` (the currency's), `codes`: the currency codes offered. */
  readonly currency: CodesWidgetOptions & { readonly precision?: number };
  /** `precision` (the currency's), `codes`: the currency codes offered. */
  readonly 'multi-money': CodesWidgetOptions & { readonly precision?: number };
  /**
   * `selected`: the currencies the view shows beside the amount, in order (left out: every filled
   * value, in the order of `values`); `precision` (the currency's).
   */
  readonly 'money-wide': { readonly selected?: readonly string[]; readonly precision?: number };
  /**
   * `selected`: the units the view shows beside the amount, in order (a part of the field, not of
   * the application); `lookup`: the FQN of the lookup of the units; `precision`.
   */
  readonly 'unit-wide': {
    readonly selected?: readonly string[];
    readonly lookup?: string;
    readonly precision?: number;
  };
  /**
   * `selected`: the IANA time zones the view shows beside the time, in order (left out: every
   * filled value, in the order of `values`); `lookup`: the FQN of a lookup of time zones
   * (`leyyo.caller.TimeZone` or an entity's): a zone box beside the time, a new value starting in
   * its first zone, the time typed in the picked zone; without it the zone is the user's own.
   */
  readonly 'date-wide': { readonly selected?: readonly string[]; readonly lookup?: string };
  /**
   * `selected`: the countries whose fiscal periods the view shows beside the day, in order;
   * `country`: the country of a new value (ISO 3166-1 alpha-2); `lookup`: the FQN of a lookup of
   * countries (`leyyo.caller.CountryCode` or an entity's): a country box beside the day, a new
   * value starting with its first country; without it the country is `country`, else the front
   * end's default.
   */
  readonly 'fiscal-wide': {
    readonly selected?: readonly string[];
    readonly country?: string;
    readonly lookup?: string;
  };
  readonly language: CodesWidgetOptions;
  readonly country: CodesWidgetOptions;
  readonly 'time-zone': CodesWidgetOptions;
  /**
   * `mask`: `9` a digit, `a` a letter, `*` either, any other character as it is;
   * `upperCase`: letters in upper case.
   */
  readonly mask: { readonly mask?: string; readonly upperCase?: boolean };
  /** `seconds`: the seconds too. */
  readonly duration: { readonly seconds?: boolean };
  /** `isBinary`: KiB, MiB, ... instead of kB, MB, .... */
  readonly bytes: { readonly isBinary?: boolean };
  /** `seconds`, `years`: the fields of the expression beyond the five. */
  readonly cron: { readonly seconds?: boolean; readonly years?: boolean };
  /** `allowAny`: a reference the store does not list is taken too. */
  readonly 'secret-ref': { readonly allowAny?: boolean };
  /** `lookup` (a lookup with `parentId` and `hasChildren`) or a fixed `nodes`; `leavesOnly`. */
  readonly tree: {
    readonly lookup?: string;
    readonly nodes?: readonly WidgetTreeNode[];
    readonly leavesOnly?: boolean;
  };
  /** As `tree`, several chosen. */
  readonly 'multi-tree': {
    readonly lookup?: string;
    readonly nodes?: readonly WidgetTreeNode[];
    readonly leavesOnly?: boolean;
  };
  /** `columns`; left out: made from the DTO of the items. */
  readonly table: { readonly columns?: readonly WidgetTableColumn[] };
  /** `def`: the FQN of the DTO whose paths are offered (the form's own); `fields`: given ones. */
  readonly condition: { readonly def?: string; readonly fields?: readonly WidgetConditionField[] };
  /** `def`: the FQN of the DTO whose paths are offered (the form's own); `leavesOnly`. */
  readonly 'field-path': { readonly def?: string; readonly leavesOnly?: boolean };
  /** `frame` (`fieldset`), `collapsed`, `compact` (with the `inline` frame). */
  readonly group: {
    readonly frame?: 'fieldset' | 'panel' | 'plain' | 'card' | 'inline';
    readonly collapsed?: boolean;
    readonly compact?: boolean;
  };
  /** `item` (`accordion` for a DTO item): how an item is shown; `sortable`: moved by hand. */
  readonly list: { readonly item?: 'accordion' | 'card'; readonly sortable?: boolean };
}

/** The options of one widget: `WidgetOptionsOf<'textarea'>`; none for a widget that reads none, any for an added one. */
export type WidgetOptionsOf<T extends WidgetName> = T extends keyof WidgetOptionsMap
  ? WidgetOptionsMap[T]
  : T extends CustomWidgetType
    ? Readonly<Record<string, unknown>>
    : Readonly<Record<string, never>>;

/**
 * The option keys each widget reads, for a check at run time (`@Widget` refuses another key);
 * `[]` for a widget that reads none.
 */
export const WIDGET_OPTION_KEYS: {
  readonly [T in WidgetType]: readonly (keyof WidgetOptionsOf<T>)[];
} = {
  text: [],
  textarea: ['minRows', 'maxRows', 'showCount'],
  i18n: ['layout', 'isMultiline'],
  number: ['step', 'precision', 'unit', 'grouping'],
  password: ['strength', 'minScore'],
  secret: [],
  email: [],
  link: [],
  toggle: [],
  checkbox: [],
  radio: [],
  'button-toggle': [],
  combo: ['lookup', 'isOpenable', 'isAddable'],
  'multi-combo': ['lookup', 'isOpenable', 'isAddable'],
  checklist: [],
  'auto-suggest': ['lookup', 'isOpenable', 'isAddable'],
  'multi-auto-suggest': ['lookup', 'isOpenable', 'isAddable'],
  tags: ['maxItems'],
  ref: ['lookup', 'isOpenable', 'isAddable'],
  refs: ['lookup', 'isOpenable', 'isAddable'],
  date: [],
  'date-time': [],
  time: ['withSeconds'],
  'date-range': [],
  group: ['frame', 'collapsed', 'compact'],
  list: ['item', 'sortable'],
  'key-value': [],
  file: ['accept', 'maxSizeBytes'],
  'multi-file': ['accept', 'maxSizeBytes', 'maxItems'],
  code: ['language', 'minLines', 'maxLines'],
  mask: ['mask', 'upperCase'],
  phone: [],
  duration: ['seconds'],
  bytes: ['isBinary'],
  tree: ['lookup', 'nodes', 'leavesOnly'],
  'multi-tree': ['lookup', 'nodes', 'leavesOnly'],
  language: ['codes'],
  country: ['codes'],
  currency: ['codes', 'precision'],
  'time-zone': ['codes'],
  cron: ['seconds', 'years'],
  table: ['columns'],
  condition: ['def', 'fields'],
  'field-path': ['def', 'leavesOnly'],
  'secret-ref': ['allowAny'],
  yaml: [],
  markdown: ['minLines', 'maxLines'],
  template: [],
  color: [],
  icon: [],
  slider: ['step', 'unit'],
  'multi-money': ['codes', 'precision'],
  'money-wide': ['selected', 'precision'],
  'unit-wide': ['selected', 'lookup', 'precision'],
  'date-wide': ['selected', 'lookup'],
  'fiscal-wide': ['selected', 'country', 'lookup'],
};

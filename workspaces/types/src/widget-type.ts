// leyyo-define:literal
const ITEMS = [
  'text',
  'textarea',
  'i18n',
  'number',
  'password',
  'secret',
  'email',
  'link',
  'toggle',
  'checkbox',
  'radio',
  'button-toggle',
  'combo',
  'multi-combo',
  'checklist',
  'auto-suggest',
  'multi-auto-suggest',
  'tags',
  'ref',
  'refs',
  'date',
  'date-time',
  'time',
  'date-range',
  'group',
  'list',
  'key-value',
  'file',
  'multi-file',
  'code',
  'mask',
  'phone',
  'duration',
  'bytes',
  'tree',
  'multi-tree',
  'language',
  'country',
  'currency',
  'time-zone',
  'cron',
  'table',
  'condition',
  'field-path',
  'secret-ref',
  'yaml',
  'markdown',
  'template',
  'color',
  'icon',
  'slider',
  'multi-money',
  'money-wide',
  'unit-wide',
  'date-wide',
  'fiscal-wide',
] as const;
/**
 * The widget that edits a field in a form (`@Widget({ type })`, `x-leyyo.widget.type`): a front
 * end maps each name to its own box. `combo` is a drop-down choice, `auto-suggest` a text with
 * suggestions, `tags` free values, `ref` and `refs` records of another entity, `currency` the
 * choice of a currency code, `multi-money` an amount in several currencies; the `multi-` boxes
 * take a list. The `-wide` boxes take one value (`MoneyWide`, `UnitWide`, `DateWide`, `FiscalWide` of `@leyyo/caller-types`)
 * and show beside it the values the backend filled in other currencies, units, time zones or
 * countries' fiscal years; the front end
 * converts nothing. Options of a box (a language of `code`, the types of `file`) go into `options`.
 */
export type WidgetType = (typeof ITEMS)[number];
/** Every widget a field may name. */
export const WidgetTypeItems: readonly [WidgetType, ...WidgetType[]] = ITEMS;

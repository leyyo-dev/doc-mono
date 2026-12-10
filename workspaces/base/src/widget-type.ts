// leyyo-define:literal
const ITEMS = [
  'text',
  'textarea',
  'rich-text',
  'markdown',
  'code',
  'json',
  'password',
  'email',
  'phone',
  'url',
  'number',
  'slider',
  'percent',
  'money',
  'multi-money',
  'currency',
  'checkbox',
  'toggle',
  'radio',
  'select',
  'multi-select',
  'autocomplete',
  'chips',
  'date',
  'time',
  'date-time',
  'date-range',
  'time-zone',
  'country',
  'language',
  'locale',
  'color',
  'icon',
  'file',
  'image',
] as const;
/**
 * The widget that edits a field in a form (`@Widget({ type })`, `x-leyyo.widget.type`): a front
 * end maps each name to its own box. `money` is an amount in one currency, `multi-money` an amount
 * in several currencies, `currency` the choice of a currency code.
 */
export type WidgetType = (typeof ITEMS)[number];
/** Every widget a field may name. */
export const WidgetTypeItems: readonly [WidgetType, ...WidgetType[]] = ITEMS;

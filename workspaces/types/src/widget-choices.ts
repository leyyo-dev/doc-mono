import type { WidgetType } from './widget-type.ts';

/**
 * The widgets a field may be shown with, by the kind of its schema, the first being its default:
 * the fallback for the types that name no widgets of their own (`x-leyyo.widgets`, or
 * `typeWidgets.define` of `@leyyo/doc`). A designer offers only these; `@Widget({ type })` of the
 * DTO fixes the one widget.
 */
export const WIDGET_CHOICES = {
  /** A text. */
  text: [
    'text',
    'textarea',
    'markdown',
    'code',
    'mask',
    'phone',
    'color',
    'icon',
    'template',
    'yaml',
    'cron',
    'time-zone',
    'language',
    'country',
    'currency',
  ],
  /** A text of the format `email`. */
  email: ['email', 'text'],
  /** A text of the format `date-time`. */
  'date-time': ['date-time', 'date'],
  /** A text of the format `date`. */
  date: ['date'],
  /** A text of the format `time`. */
  time: ['time'],
  /** A text of the format `uri` or `url`. */
  link: ['link', 'text'],
  /** A text of the format `duration`. */
  duration: ['duration', 'text'],
  /** A text of the format `password`. */
  password: ['password'],
  /** A write-only text that is not a password. */
  secret: ['secret', 'password'],
  /** One of the values of a literal or an enum. */
  values: ['combo', 'radio', 'button-toggle', 'auto-suggest'],
  /** A list of values of a literal or an enum. */
  'value-list': ['multi-combo', 'checklist', 'multi-auto-suggest'],
  /** A list of texts. */
  'text-list': ['tags', 'list'],
  /** A list of DTOs. */
  'dto-list': ['table', 'list'],
  /** Any other list. */
  list: ['list'],
  /** A DTO. */
  dto: ['group'],
  /** A number. */
  number: ['number', 'slider', 'bytes', 'duration'],
  /** A boolean. */
  boolean: ['checkbox', 'toggle'],
  /** A map of keys and values. */
  map: ['key-value', 'yaml', 'code'],
  /** A relation to one record. */
  ref: ['ref', 'auto-suggest'],
  /** A relation to several records. */
  refs: ['refs', 'multi-auto-suggest'],
} as const satisfies Readonly<Record<string, readonly [WidgetType, ...WidgetType[]]>>;

/** The kind of the schema of a field, a key of `WIDGET_CHOICES`. */
export type WidgetKind = keyof typeof WIDGET_CHOICES;

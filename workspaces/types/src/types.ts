import type { FormLayout } from './form-layout.ts';
import type { WidgetType } from './widget-type.ts';

/**
 * How a form shows a field: written to the field's schema as `x-leyyo.widget`. Every property is
 * optional; a form reads what it knows and falls back to the field's type for the rest.
 */
export interface FieldWidget {
  /** The widget that edits the field (`textarea`, `color`, `multi-money`, ...). */
  readonly type?: WidgetType;
  /** The options of the widget, as JSON (`{ rows: 4 }`). */
  readonly options?: Readonly<Record<string, unknown>>;
  /** The section of the form the field goes into (one of the class's `sectionList`). */
  readonly section?: string;
  /** A short text shown with the field (under it, in the input). */
  readonly hint?: string;
  /** A longer text shown on demand (an info icon). */
  readonly info?: string;
}

/**
 * How a form shows a DTO as a whole: written to the class's (root object) schema as
 * `x-leyyo.widget: { form }`.
 */
export interface FormWidget {
  readonly form: {
    /** How the sections of the fields are shown. */
    readonly sections: FormLayout;
    /** The sections in the order they are shown; the fields name theirs in `section`. */
    readonly sectionList?: readonly string[];
  };
}

/**
 * The `x-leyyo` object of a schema, as `@leyyo/doc` writes it: `widget` of a field or a DTO;
 * other packages add their own properties (`relation` and `filter` of `@leyyo/entity-types`), so
 * it stays open.
 */
export interface LeyyoKeywordObject {
  /** How a form shows the field (`FieldWidget`) or the DTO (`FormWidget`). */
  readonly widget?: FieldWidget | FormWidget;
  /** The properties of the other packages. */
  readonly [key: string]: unknown;
}

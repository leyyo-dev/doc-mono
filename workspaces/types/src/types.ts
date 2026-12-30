import type { CardSlot } from './card-slot.ts';
import type { FormLayout } from './form-layout.ts';
import type { UiAccess } from './ui-access.ts';
import type { UiMode } from './ui-mode.ts';
import type { WidgetType } from './widget-type.ts';
import type { WidgetOptionsOf } from './widget-options.ts';
import type { CustomWidgetType } from './custom-widget.ts';

/**
 * How a form shows a field: written to the field's schema as `x-leyyo.widget`. Every property is
 * optional; a form reads what it knows and falls back to the field's type for the rest. With a
 * `type`, `options` are that widget's (`WidgetOptionsMap`, doc-207): `{ type: 'textarea', options:
 * { minRows: 4 } }`; without one, the widget comes from the field's type and its options are
 * checked when the descriptor is made (`uiOf`).
 */
export type FieldWidget = FieldWidgetBase &
  (
    | {
        readonly type?: undefined;
        /** The options of the widget the field's type gives, as JSON. */
        readonly options?: Readonly<Record<string, unknown>>;
      }
    | {
        [T in WidgetType]: {
          /** The widget that edits the field (`textarea`, `color`, `multi-money`, ...). */
          readonly type: T;
          /** The options of the widget (`WidgetOptionsMap`). */
          readonly options?: WidgetOptionsOf<T>;
        };
      }[WidgetType]
    | {
        /** An added widget (`widgetTypes.define` of `@leyyo/doc`). */
        readonly type: CustomWidgetType;
        /** Its options, of the keys it was defined with. */
        readonly options?: Readonly<Record<string, unknown>>;
      }
  );

/** What `FieldWidget` says besides the widget and its options. */
export interface FieldWidgetBase {
  /** The section of the form the field goes into (one of the class's `sectionList`). */
  readonly section?: string;
  /**
   * The field has a short text shown with it (under it): `property.<field>#hint` in the texts of
   * the DTO (the leyyo `txt` rule); the code never holds the text itself.
   */
  readonly hint?: true;
  /** The field has a longer text shown on demand (an info icon): `property.<field>#info`. */
  readonly info?: true;
  /**
   * The field has a description, the text that says what it holds (doc-206), where the form
   * describes its fields (a help panel, a column's tooltip): `property.<field>#description`.
   */
  readonly description?: true;
  /** The field has a text shown in it while it is empty: `property.<field>#placeholder`. */
  readonly placeholder?: true;
  /**
   * What a mode of the form does with the field, over the default of its schema (a `readOnly`
   * field is hidden in `create` and `clone` and only shown in `edit`; a `writeOnly` one is hidden
   * in `view`; `view` shows the others): `{ edit: 'read-only' }` for a field set once.
   */
  readonly modes?: Readonly<Partial<Record<UiMode, UiAccess>>>;
  /** The place of the field on the card of a list (the list on a small screen). */
  readonly card?: CardSlot;
  /**
   * The form never shows the field but keeps its value and sends it back with the record (a
   * version, an id of another system): every mode is `hidden`, and the field stays in the form.
   */
  readonly isKept?: true;
  /**
   * The backend computes the field (a rollup: the sum of the lines, a count, a total): the form
   * never builds a control for it and never sends it. `create`, `edit` and `clone` are `hidden`,
   * `view` is `read-only`, the list shows it; `modes` still sets a mode. It is read-only (no
   * default); with `isKept` or a `writeOnly` field it is a developer error.
   */
  readonly isDerived?: true;
  /** The field is shown only while another field of the DTO has a value (`UiCondition`). */
  readonly showIf?: UiCondition;
}

/**
 * When a field is shown: while `field`, another field of the same DTO, has a value (neither
 * `undefined`, `null` nor an empty text or list); with `values`, while its value is one of them.
 */
export interface UiCondition {
  readonly field: string;
  readonly values?: readonly (string | number | boolean)[];
}

/**
 * How a form shows a DTO as a whole: written to the class's (root object) schema as
 * `x-leyyo.widget: { form }`.
 */
export interface FormWidget {
  readonly form: {
    /** How the sections of the top are shown. */
    readonly sections: FormLayout;
    /**
     * The sections in the order they are shown, the ones inside other sections too; the fields
     * name theirs in `section`.
     */
    readonly sectionList?: readonly string[];
    /**
     * The sections inside other sections, and how a section shows its own: `{ address: { parent:
     * 'main', layout: 'accordion' } }`. A parent is a section of `sectionList` or of this map; a
     * section inside itself, directly or not, is refused.
     */
    readonly groups?: Readonly<Record<string, FormGroup>>;
    /** The DTO has a description (doc-206): `meta.description` in its texts. */
    readonly description?: true;
  };
}

/** A section of a form inside another one, or one that shows its own sections in a layout. */
export interface FormGroup {
  /** The section it is inside. */
  readonly parent?: string;
  /** How its own sections are shown; `plain` when not given. */
  readonly layout?: FormLayout;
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

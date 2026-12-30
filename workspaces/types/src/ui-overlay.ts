import type { CardSlot } from './card-slot.ts';
import type { FormLayout } from './form-layout.ts';
import type { UiAccess } from './ui-access.ts';
import type { UiText } from './ui.ts';
import type { UiMode } from './ui-mode.ts';
import type { WidgetName } from './custom-widget.ts';

/** What an overlay changes of a field: only how it is shown. */
export interface UiOverlayProperty {
  /** Another widget, one of the field's `widgets`. */
  readonly widget?: WidgetName;
  /** Another group; `null`: the top of the form. */
  readonly group?: string | null;
  /** Another key of its label. */
  readonly title?: UiText;
  /** Another key of its hint; `null`: none. */
  readonly hint?: UiText | null;
  /** Another key of its info; `null`: none. */
  readonly info?: UiText | null;
  /** Another key of its placeholder; `null`: none. */
  readonly placeholder?: UiText | null;
  /** Whether it is a default column of the list. */
  readonly list?: { readonly isDefault?: boolean };
  /** Another place on the card; `null`: not on the card. */
  readonly card?: CardSlot | null;
  /**
   * What a mode does with it; only narrower than the DTO's (`editable` to `read-only` or
   * `hidden`, `read-only` to `hidden`), never wider.
   */
  readonly modes?: Readonly<Partial<Record<UiMode, UiAccess>>>;
}

/** What an overlay changes of a group, or a group it adds. */
export interface UiOverlayGroup {
  /** Another key of its label. */
  readonly title?: UiText;
  /** Its place among the groups of its parent; the others move after it. */
  readonly order?: number;
  /** Another group it is inside; `null`: the top. */
  readonly parent?: string | null;
  /** How its own groups are shown. */
  readonly layout?: FormLayout;
}

/**
 * The changes of a designer to the UI descriptor of a DTO, committed next to its code
 * (`src/assets/leyyo/ui-overlay/<fqn>.json`): `uiOf` puts it on the generated descriptor. It
 * changes only how the DTO is shown (groups, order, widgets, text keys, the list and the card,
 * narrower modes), never what the DTO is (its fields, types, checks, `required`, `readOnly`,
 * relations, filters); a key that would is a developer error.
 */
export interface UiOverlay {
  /** The version of this shape. */
  readonly formatVersion: 1;
  /** The FQN of the DTO. */
  readonly name: string;
  /** Another layout of the groups of the top. */
  readonly layout?: FormLayout;
  /** The fields in the order they are shown; the ones it leaves out follow in their own order. */
  readonly order?: readonly string[];
  /** The groups it changes or adds, by name. */
  readonly groups?: Readonly<Record<string, UiOverlayGroup>>;
  /** The fields it changes, by name. */
  readonly properties?: Readonly<Record<string, UiOverlayProperty>>;
}

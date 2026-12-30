import type { WidgetType } from './widget-type.ts';

/**
 * A widget a package or an application adds with `widgetTypes.define` of `@leyyo/doc`: the
 * namespace of its owner, a dot and its name (`acme.rating`). No widget of leyyo has a dot, so the
 * two never meet, and a mistyped name of leyyo stays a type error.
 */
export type CustomWidgetType = `${string}.${string}`;

/** Every widget a field may name: one of leyyo (`WidgetType`) or an added one. */
export type WidgetName = WidgetType | CustomWidgetType;

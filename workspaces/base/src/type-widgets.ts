import { DeveloperError } from '@leyyo/core';
import type { WidgetName } from '@leyyo/doc-types';
import { widgetTypes } from './widget-types.ts';

/**
 * The widgets of named types (a literal, an enum, a named text type), by the FQN of the type: the
 * first is the default of a field of the type, the others the ones a designer may pick instead.
 * A validator names the widgets of its fields in its schema part instead
 * (`{ 'x-leyyo': { widgets: ['currency', 'combo'] } }`). Types that name none take
 * `WIDGET_CHOICES` of `@leyyo/doc-types` by their kind.
 */
export interface TypeWidgets {
  /**
   * Names the widgets of a type: `typeWidgets.define('leyyo.caller.CurrencyCode', ['currency',
   * 'combo'])`.
   * @throws {DeveloperError} `leyyo.doc.invalid-widget`: no widgets or one that is not a widget.
   */
  define(fqn: string, widgets: readonly [WidgetName, ...WidgetName[]]): void;
  /** The widgets of a type; `undefined` when it names none. */
  of(fqn: string): readonly [WidgetName, ...WidgetName[]] | undefined;
}

class TypeWidgetsImpl implements TypeWidgets {
  private readonly _widgets = new Map<string, readonly [WidgetName, ...WidgetName[]]>();

  define(fqn: string, widgets: readonly [WidgetName, ...WidgetName[]]): void {
    const wrong = (widgets as readonly unknown[]).filter((w) => !widgetTypes.has(w));
    if ((widgets as readonly unknown[]).length === 0 || wrong.length > 0) {
      throw new DeveloperError(
        'leyyo.doc.invalid-widget',
        `The widgets of ${fqn} are not widgets: ${wrong.map(String).join(', ') || '(none)'}`,
        {
          type: fqn,
          hint: 'A type names one widget at least, each one of WidgetTypeItems or defined before with widgetTypes.define; the first is its default.',
          fix: `Name the widgets of ${fqn} from WidgetTypeItems, or define your own first: widgetTypes.define('acme.rating', []).`,
        },
      );
    }
    this._widgets.set(fqn, [...widgets] as unknown as readonly [WidgetName, ...WidgetName[]]);
  }

  of(fqn: string): readonly [WidgetName, ...WidgetName[]] | undefined {
    return this._widgets.get(fqn);
  }
}

/** The widgets of named types. */
export const typeWidgets: TypeWidgets = new TypeWidgetsImpl();

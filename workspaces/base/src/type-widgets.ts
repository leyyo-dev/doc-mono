import { DeveloperError } from '@leyyo/core';
import { WidgetTypeItems, type WidgetType } from '@leyyo/doc-types';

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
  define(fqn: string, widgets: readonly [WidgetType, ...WidgetType[]]): void;
  /** The widgets of a type; `undefined` when it names none. */
  of(fqn: string): readonly [WidgetType, ...WidgetType[]] | undefined;
}

class TypeWidgetsImpl implements TypeWidgets {
  private readonly _widgets = new Map<string, readonly [WidgetType, ...WidgetType[]]>();

  define(fqn: string, widgets: readonly [WidgetType, ...WidgetType[]]): void {
    const wrong = (widgets as readonly unknown[]).filter(
      (w) => !(WidgetTypeItems as readonly unknown[]).includes(w),
    );
    if ((widgets as readonly unknown[]).length === 0 || wrong.length > 0) {
      throw new DeveloperError(
        'leyyo.doc.invalid-widget',
        `The widgets of ${fqn} are not widgets: ${wrong.map(String).join(', ') || '(none)'}`,
        {
          type: fqn,
          hint: 'A type names one widget at least, each one of WidgetTypeItems; the first is its default.',
          fix: `Name the widgets of ${fqn} from WidgetTypeItems.`,
        },
      );
    }
    this._widgets.set(fqn, [...widgets] as unknown as readonly [WidgetType, ...WidgetType[]]);
  }

  of(fqn: string): readonly [WidgetType, ...WidgetType[]] | undefined {
    return this._widgets.get(fqn);
  }
}

/** The widgets of named types. */
export const typeWidgets: TypeWidgets = new TypeWidgetsImpl();

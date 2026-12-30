import { DeveloperError } from '@leyyo/core';
import {
  WIDGET_OPTION_KEYS,
  WidgetTypeItems,
  type CustomWidgetType,
  type WidgetName,
  type WidgetType,
} from '@leyyo/doc-types';

/** The name of an added widget: its owner's namespace, a dot and the name, in kebab-case. */
const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)+$/;

/**
 * The widgets a field may name: those of leyyo (`WidgetTypeItems`) and the ones a package or an
 * application adds. leyyo carries the name and the options to the front end, which draws the box.
 */
export interface WidgetTypes {
  /**
   * Adds a widget with the keys of the options it reads: `widgetTypes.define('acme.rating',
   * ['max', 'icon'])`; `@Widget` refuses another key.
   * It runs before the classes that name the widget load (`@Widget` checks the name at once), so
   * it stands in a file their files import. The same definition again changes nothing.
   * @throws {DeveloperError} `leyyo.doc.invalid-widget`: a name without a namespace or not in
   * kebab-case, one of the namespace `leyyo`, or a widget defined with other options before.
   */
  define(name: CustomWidgetType, options?: readonly string[]): void;
  /** Whether a value is a widget, of leyyo or an added one. */
  has(name: unknown): name is WidgetName;
  /** Whether a value is a widget of leyyo, one every front end of leyyo knows. */
  isOwn(name: unknown): name is WidgetType;
  /** The keys of the options a widget reads; none for one that is not a widget. */
  optionsOf(name: WidgetName): readonly string[];
}

class WidgetTypesImpl implements WidgetTypes {
  /** The added widgets with the keys of their options. */
  private readonly _custom = new Map<string, readonly string[]>();

  define(name: string, options: readonly string[] = []): void {
    if (typeof name !== 'string' || !NAME.test(name) || name.startsWith('leyyo.')) {
      throw this._error(
        `${name} is not the name of an added widget`,
        'An added widget has the namespace of its owner, a dot and a kebab-case name; the namespace leyyo is of leyyo.',
        "Name it after your package or company, e.g. widgetTypes.define('acme.rating', ['max']).",
      );
    }
    const keys = [...new Set(options)].sort();
    const known = this._custom.get(name);
    if (known !== undefined && known.join('\n') !== keys.join('\n')) {
      throw this._error(
        `The widget ${name} is defined twice with other options`,
        `It reads ${known.join(', ') || 'no options'} by the first definition and ${keys.join(', ') || 'none'} by this one.`,
        `Define ${name} once, in one file the DTOs import, or give one of the two another name.`,
      );
    }
    this._custom.set(name, keys);
  }

  has(name: unknown): name is WidgetName {
    return this.isOwn(name) || (typeof name === 'string' && this._custom.has(name));
  }

  isOwn(name: unknown): name is WidgetType {
    return (WidgetTypeItems as readonly unknown[]).includes(name);
  }

  optionsOf(name: WidgetName): readonly string[] {
    return this.isOwn(name) ? WIDGET_OPTION_KEYS[name] : (this._custom.get(name) ?? []);
  }

  private _error(message: string, hint: string, fix: string): DeveloperError {
    return new DeveloperError('leyyo.doc.invalid-widget', message, { hint, fix });
  }
}

/** The widgets a field may name. */
export const widgetTypes: WidgetTypes = new WidgetTypesImpl();

import type { FieldValidator } from '@leyyo/core';
import { WIDGET_CHOICES, type WidgetType } from '@leyyo/doc-types';

/** The widget of a text by the rule that checks it. */
const WIDGETS: Readonly<Record<string, WidgetType>> = {
  'leyyo.rule.IsPhoneNumber': 'phone',
  'leyyo.rule.IsCountry': 'country',
  'leyyo.rule.IsCurrency': 'currency',
  'leyyo.rule.IsLanguage': 'language',
  'leyyo.rule.IsHexColor': 'color',
  'leyyo.rule.IsCronExpression': 'cron',
  'leyyo.rule.IsIsoTime': 'time',
  'leyyo.core.TimeZone': 'time-zone',
  'leyyo.caller.IsTimeZone': 'time-zone',
};
const PASSWORD = 'leyyo.rule.IsPassword';
const COUNTRY = 'leyyo.rule.IsCountry';

/**
 * The widgets of a text whose rule says what it is (`@IsCountry()`: `country`). They stand here and
 * not in the rules (`x-leyyo.widgets`), so a rule package knows no front end and the documents of
 * the API stay as they are; a rule of an application names its own in its schema part.
 */
export interface RuleWidgets {
  /**
   * The widgets of a text field by its validators, the default first and the other ones of a text
   * after it; a password has no other one, so it is never shown. `undefined` when no rule says.
   */
  of(validators: readonly FieldValidator[]): readonly [WidgetType, ...WidgetType[]] | undefined;
}

class RuleWidgetsImpl implements RuleWidgets {
  of(validators: readonly FieldValidator[]): readonly [WidgetType, ...WidgetType[]] | undefined {
    const own = validators.filter((v) => v.scope === 'self');
    if (own.some((v) => v.spec.fqn === PASSWORD)) {
      return WIDGET_CHOICES.password;
    }
    for (const { spec, options } of own) {
      const widget = WIDGETS[spec.fqn];
      // The country box gives two letters; a field of three (`TUR`) stays a text.
      if (widget !== undefined && !(spec.fqn === COUNTRY && this._isAlpha3(options))) {
        return [widget, ...WIDGET_CHOICES.text.filter((w) => w !== widget)];
      }
    }
    return undefined;
  }

  private _isAlpha3(options: unknown): boolean {
    return (options as { readonly alpha?: unknown } | undefined)?.alpha === 3;
  }
}

/** The widgets of a text by its rules. */
export const ruleWidgets: RuleWidgets = new RuleWidgetsImpl();

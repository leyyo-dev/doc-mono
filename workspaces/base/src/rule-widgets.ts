import type { FieldValidator } from '@leyyo/core';
import { WIDGET_CHOICES, type WidgetType } from '@leyyo/doc-types';

/** The widget of a text by the rule that checks it. */
const WIDGETS: Readonly<Record<string, WidgetType>> = {
  'leyyo.rule.IsPhoneNumber': 'phone',
  'leyyo.rule.IsLanguage': 'language',
  'leyyo.rule.IsHexColor': 'color',
  'leyyo.rule.IsCronExpression': 'cron',
  'leyyo.rule.IsIsoTime': 'time',
  'leyyo.core.TimeZone': 'time-zone',
  'leyyo.caller.IsCountry': 'country',
  'leyyo.caller.IsCurrency': 'currency',
  'leyyo.caller.IsTimeZone': 'time-zone',
};
const PASSWORD = 'leyyo.rule.IsPassword';
/** The form of a code its box gives, by rule: a field of another form (`TUR`, `949`) stays a text. */
const CODE_FORMS: Readonly<Record<string, string>> = {
  'leyyo.caller.IsCountry': 'alpha-2',
  'leyyo.caller.IsCurrency': 'alpha-3',
};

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
      if (widget !== undefined && this._isBoxForm(spec.fqn, options)) {
        return [widget, ...WIDGET_CHOICES.text.filter((w) => w !== widget)];
      }
    }
    return undefined;
  }

  /** Whether the field takes the form of the code its box gives, the default one of the rule. */
  private _isBoxForm(rule: string, options: unknown): boolean {
    const form = (options as { readonly code?: unknown } | undefined)?.code;
    return form === undefined || CODE_FORMS[rule] === undefined || form === CODE_FORMS[rule];
  }
}

/** The widgets of a text by its rules. */
export const ruleWidgets: RuleWidgets = new RuleWidgetsImpl();

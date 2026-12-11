import {
  builtin,
  Deprecated as CoreDeprecated,
  deprecations,
  DeveloperError,
  Fqn,
  registry,
  type AnyClass,
  type DecoratorDef,
  type UniversalDecorator,
} from '@leyyo/core';
import {
  CardSlotItems,
  FormLayoutItems,
  WIDGET_OPTION_KEYS,
  type WidgetType,
  UiAccessItems,
  UiModeItems,
  WidgetTypeItems,
  type FieldWidget,
  type FormWidget,
} from '@leyyo/doc-types';

/** Category of the doc decorators: they describe, they never change what runs. */
export const DOC_CATEGORY = 'doc';

registry.defineCategory(DOC_CATEGORY);

const summaryDef = builtin('leyyo.doc.Summary', () =>
  registry.define<string>({
    fqn: 'leyyo.doc.Summary',
    targets: ['method'],
    category: DOC_CATEGORY,
  }),
);

const descriptionDef = builtin('leyyo.doc.Description', () =>
  registry.define<string>({
    fqn: 'leyyo.doc.Description',
    targets: ['class', 'method', 'field', 'accessor'],
    category: DOC_CATEGORY,
  }),
);

const exampleDef = builtin('leyyo.doc.Example', () =>
  registry.define<{ readonly value: unknown }>({
    fqn: 'leyyo.doc.Example',
    targets: ['class', 'field', 'accessor'],
    repeat: 'multiple',
    // A subclass's examples of a field replace the parent's.
    inherit: 'override',
    category: DOC_CATEGORY,
  }),
);

const deprecatedDef = builtin('leyyo.doc.Deprecated', () =>
  registry.define<string | undefined>({
    fqn: 'leyyo.doc.Deprecated',
    targets: ['class', 'method', 'field', 'accessor'],
    category: DOC_CATEGORY,
  }),
);

const tagDef = builtin('leyyo.doc.Tag', () =>
  registry.define<readonly string[]>({
    fqn: 'leyyo.doc.Tag',
    targets: ['class', 'method'],
    category: DOC_CATEGORY,
  }),
);

/** The options of `@Widget`: `FieldWidget` on a field, `FormWidget` on a class. */
export type WidgetOptions = FieldWidget | FormWidget;

/** The keys `@Widget` takes on a field. */
const FIELD_WIDGET_KEYS: readonly string[] = [
  'type',
  'options',
  'section',
  'hint',
  'info',
  'description',
  'placeholder',
  'modes',
  'card',
  'isKept',
  'isDerived',
  'showIf',
];

/** The keys of `@Widget` on a field that only say the field has a text (`true`). */
const TEXT_FLAGS: readonly string[] = ['hint', 'info', 'description', 'placeholder'];

/** The option keys of the widgets (`WIDGET_OPTION_KEYS`), checked by `@Widget` and `uiOf` (doc-207). */
class WidgetOptionCheck {
  /** The keys of `options` the widget does not read; none without options. */
  unknownOf(type: WidgetType, options: unknown): string[] {
    if (typeof options !== 'object' || options === null) {
      return [];
    }
    const known: readonly string[] = WIDGET_OPTION_KEYS[type];
    return Object.keys(options).filter((k) => !known.includes(k));
  }

  /** The fix that names what the widget reads. */
  fixOf(type: WidgetType): string {
    const known: readonly string[] = WIDGET_OPTION_KEYS[type];
    return known.length === 0
      ? `Leave options out: the ${type} widget reads none.`
      : `Use only ${known.join(', ')} in the options of the ${type} widget (WidgetOptionsMap of @leyyo/doc-types).`;
  }
}

/** @internal */
export const widgetOptions = new WidgetOptionCheck();

/** The developer error of wrong `@Widget` options. */
function widgetError(message: string, fix: string): DeveloperError {
  return new DeveloperError('leyyo.doc.invalid-widget', message, {
    hint: '@Widget takes { type, options, section, hint, info, placeholder, modes, card, isKept, isDerived, showIf } on a field (type one of WidgetTypeItems; hint, info and placeholder true, their texts in the texts of the DTO) and { form: { sections, sectionList, groups } } on a class.',
    fix,
  });
}

/** Whether a value is one of a list. */
function isOneOf(list: readonly string[], value: unknown): boolean {
  return (list as readonly unknown[]).includes(value);
}

/** Checks the options of `@Widget` when the factory is called. */
class WidgetCheck {
  /** Checks the options of a field or a class. */
  check(o: WidgetOptions): void {
    if (typeof o !== 'object' || (o as unknown) === null) {
      throw widgetError('The options of @Widget are an object', 'Pass an object.');
    }
    if ('form' in o) {
      this._form(o.form);
    } else {
      this._field(o);
    }
  }

  private _form(form: Partial<FormWidget['form']>): void {
    const { sections, sectionList, groups } = form;
    if (
      (form as Readonly<Record<string, unknown>>)['description'] !== undefined &&
      form.description !== true
    ) {
      throw widgetError(
        'form.description of @Widget says that the DTO has the text, so it is true',
        'Write form: { description: true } and put the text in the texts of the DTO (meta.description in src/assets/i18n/en.json).',
      );
    }
    if (!isOneOf(FormLayoutItems, sections)) {
      throw widgetError(
        `The sections of a form are one of ${FormLayoutItems.join(', ')}, not ${String(sections)}`,
        `Set form.sections to one of ${FormLayoutItems.join(', ')}.`,
      );
    }
    if (
      sectionList !== undefined &&
      (!Array.isArray(sectionList) || sectionList.some((i) => typeof i !== 'string'))
    ) {
      throw widgetError(
        'The sectionList of a form is a list of section names',
        "Set form.sectionList to the names of the sections, e.g. ['main', 'address'].",
      );
    }
    if (groups === undefined) {
      return;
    }
    const listed: readonly string[] = form.sectionList ?? [];
    const known = new Set([...listed, ...Object.keys(groups)]);
    for (const [name, group] of Object.entries(groups)) {
      if (group.layout !== undefined && !isOneOf(FormLayoutItems, group.layout)) {
        throw widgetError(
          `The layout of the section ${name} is one of ${FormLayoutItems.join(', ')}, not ${group.layout}`,
          `Set form.groups.${name}.layout to one of ${FormLayoutItems.join(', ')}.`,
        );
      }
      if (group.parent !== undefined && !known.has(group.parent)) {
        throw widgetError(
          `The section ${name} is inside ${group.parent}, which the form does not have`,
          `Add ${group.parent} to form.sectionList, or set the parent of ${name} to a section of the form.`,
        );
      }
      // Up the parents: a section met again is inside itself.
      const seen = new Set([name]);
      for (let parent = group.parent; parent !== undefined; parent = groups[parent]?.parent) {
        if (seen.has(parent)) {
          throw widgetError(
            `The section ${name} is inside itself (${[...seen, parent].join(' > ')})`,
            'Give the sections a parent each that does not lead back to them.',
          );
        }
        seen.add(parent);
      }
    }
  }

  /** Whether a `showIf` is a field name with, if any, a list of plain values. */
  private _isCondition(given: unknown): boolean {
    if (typeof given !== 'object' || given === null) {
      return false;
    }
    const { field, values, ...rest } = given as Record<string, unknown>;
    return (
      typeof field === 'string' &&
      field !== '' &&
      Object.keys(rest).length === 0 &&
      (values === undefined ||
        (Array.isArray(values) &&
          values.every((v) => ['string', 'number', 'boolean'].includes(typeof v))))
    );
  }

  private _field(o: FieldWidget): void {
    const unknown = Object.keys(o).filter((k) => !FIELD_WIDGET_KEYS.includes(k));
    if (unknown.length > 0) {
      throw widgetError(
        `@Widget does not know ${unknown.join(', ')}`,
        `Use only ${FIELD_WIDGET_KEYS.join(', ')} on a field, or form on a class.`,
      );
    }
    if (o.type !== undefined && !isOneOf(WidgetTypeItems, o.type)) {
      throw widgetError(
        `${o.type} is not a widget`,
        `Set type to one of ${WidgetTypeItems.join(', ')}.`,
      );
    }
    if (o.type !== undefined) {
      const extra = widgetOptions.unknownOf(o.type, o.options);
      if (extra.length > 0) {
        throw widgetError(
          `The ${o.type} widget reads no option ${extra.join(', ')}`,
          widgetOptions.fixOf(o.type),
        );
      }
    }
    const record = o as Readonly<Record<string, unknown>>;
    const texts = TEXT_FLAGS.filter((k) => record[k] !== undefined && record[k] !== true);
    if (texts.length > 0) {
      throw widgetError(
        `${texts.join(', ')} of @Widget say that the field has the text, so they are true`,
        `Write ${texts.map((k) => `${k}: true`).join(', ')} and put the texts in the texts of the DTO (property.<field>#${texts[0] ?? 'hint'} in src/assets/i18n/en.json).`,
      );
    }
    if (o.card !== undefined && !isOneOf(CardSlotItems, o.card)) {
      throw widgetError(
        `${o.card} is not a place on a card`,
        `Set card to one of ${CardSlotItems.join(', ')}.`,
      );
    }
    if (record['isKept'] !== undefined && record['isKept'] !== true) {
      throw widgetError('isKept of @Widget is a flag', 'Write isKept: true, or leave it out.');
    }
    if (record['isDerived'] !== undefined && record['isDerived'] !== true) {
      throw widgetError(
        'isDerived of @Widget is a flag',
        'Write isDerived: true, or leave it out.',
      );
    }
    if (record['isDerived'] === true && record['isKept'] === true) {
      throw widgetError(
        'isDerived and isKept of @Widget contradict: a derived field is shown in view, a kept one never, and a kept one is sent back',
        'Keep isDerived for a value the backend computes, or isKept for one the form sends back unseen.',
      );
    }
    const showIf: unknown = record['showIf'];
    if (showIf !== undefined && !this._isCondition(showIf)) {
      throw widgetError(
        'showIf of @Widget names a field and, if any, the values it shows the field for',
        "Write showIf: { field: 'kind' } or showIf: { field: 'kind', values: ['company'] }.",
      );
    }
    for (const [mode, access] of Object.entries(o.modes ?? {})) {
      if (!isOneOf(UiModeItems, mode) || !isOneOf(UiAccessItems, access)) {
        throw widgetError(
          `modes.${mode} = ${access} is not a mode and an access of a field`,
          `Use the modes ${UiModeItems.join(', ')} with ${UiAccessItems.join(', ')}.`,
        );
      }
    }
  }
}

const widgetCheck = new WidgetCheck();

const widgetDef = builtin('leyyo.doc.Widget', () =>
  registry.define<WidgetOptions>({
    fqn: 'leyyo.doc.Widget',
    targets: ['class', 'field', 'accessor'],
    category: DOC_CATEGORY,
    validate: (o) => {
      widgetCheck.check(o);
    },
  }),
);

/** A one-line summary of an endpoint: `@Summary('Lists the orders of the caller')`. */
export const Summary = summaryDef.factory((text: string) => summaryDef.decorate(text));

/** A longer text of a class, an endpoint or a field; Markdown is allowed. */
export const Description = descriptionDef.factory((text: string) => descriptionDef.decorate(text));

/**
 * An example value of a field, or of a DTO class as a whole; repeat it for several:
 * `@Example('TR') @Example('DE')`. The samples of a document take it as it is, before anything
 * they make themselves; on an array field, values that are not arrays are its items. An object
 * example of a class may leave fields out; the samples fill them. Never put real personal data
 * here, also not on a `@Pii` field: documents are shared.
 * @see GDPR
 */
export const Example = exampleDef.factory((value: unknown) => exampleDef.decorate({ value }));

/**
 * The holder of the deprecated decorators of the package: core's `@Deprecated` needs a class
 * member, and the FQN `leyyo.doc` makes the member `leyyo.doc.Deprecated` in
 * `deprecations.list()` and in the warning, the FQN of the decorator itself (doc-152).
 */
@Fqn('leyyo.doc')
class DocDecorators {
  // The member is named like the decorator it stands for, so the warning names `@Deprecated`.
  /** @deprecated Since 2.0.17, removed in 3.0: use `@Deprecated` of `@leyyo/core`. */
  @CoreDeprecated({ since: '2.0.17', removeIn: '3.0', use: '@Deprecated of @leyyo/core' })
  static Deprecated(reason?: string): ReturnType<typeof deprecatedDef.decorate> {
    return deprecatedDef.decorate(reason);
  }
}

/**
 * Marks a class, an endpoint or a field as deprecated, optionally with what to use instead.
 * Every use is the `DeveloperWarning` `leyyo.core.deprecated.used` (once per process).
 * @deprecated Since 2.0.17, removed in 3.0: use `@Deprecated({ since, removeIn, use })` of
 * `@leyyo/core`, which also warns about every use of what it marks and sends the deprecation
 * headers of a route.
 */
export const Deprecated = deprecatedDef.factory((reason?: string) =>
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- the deprecated export itself delegates to its marked holder
  DocDecorators.Deprecated(reason),
);

/** Groups endpoints in the document: on a class for all its endpoints, on a method for one. */
export const Tag = tagDef.factory((...names: string[]) => tagDef.decorate(names));

/**
 * How a form shows a field or a DTO, written to its JSON Schema as `x-leyyo.widget`: on a field
 * `@Widget({ type: 'textarea', section: 'main', hint: true, modes: { edit: 'read-only' } })`
 * (the hint's text is `property.<field>#hint` in the texts of the DTO), on a DTO class
 * `@Widget({ form: { sections: 'tabs', sectionList: ['main', 'address'], groups: { address:
 * { parent: 'main' } } } })`. It describes only;
 * nothing that runs reads it.
 * @throws {DeveloperError} `leyyo.doc.invalid-widget`: `form` on a field, field options on a
 * class, an unknown key, layout, mode, access or card place, a text given instead of `true`, or
 * a section inside an unknown one or inside itself.
 */
export const Widget = widgetDef.factory((options: WidgetOptions): UniversalDecorator => {
  // Made at once, so wrong options fail when the factory is called.
  const decorate = widgetDef.decorate(options);
  return (value, context) => {
    const isForm = 'form' in options;
    if (isForm !== (context.kind === 'class')) {
      throw widgetError(
        isForm
          ? `@Widget({ form }) describes a DTO class, not the ${context.kind} ${String(context.name)}`
          : `@Widget on the class ${String(context.name)} takes { form }`,
        isForm
          ? 'Put @Widget({ form: { sections } }) on the class, and the field options on its fields.'
          : "Write @Widget({ form: { sections: 'tabs' } }) on the class.",
      );
    }
    decorate(value, context);
  };
});

/** What the doc decorators say about a class or one of its members. */
export interface DocInfo {
  readonly summary?: string;
  readonly description?: string;
  readonly examples: readonly unknown[];
  /**
   * `true`, or the reason given to `@Deprecated` of this package; `true` too for `@Deprecated` of
   * `@leyyo/core` (on the class itself, or on the member or the parent's member), so the schemas
   * and documents mark a deprecated DTO, field or handler `deprecated: true`.
   */
  readonly deprecated?: string | true;
  readonly tags: readonly string[];
  /** What `@Widget` says: `FieldWidget` of a member, `FormWidget` of a class. */
  readonly widget?: WidgetOptions;
}

function optionsOf<O>(
  cls: AnyClass,
  def: DecoratorDef<O>,
  member: string | undefined,
): readonly O[] {
  return registry
    .decoratorsOf(cls, { def })
    .filter((e) => e.member === member)
    .map((e) => e.options as O);
}

/**
 * What the doc decorators say about a class (`member` left out) or one of its members; empty
 * when they say nothing.
 */
export function docOf(cls: AnyClass, member?: string): DocInfo {
  const [summary] = optionsOf(cls, summaryDef, member);
  const [description] = optionsOf(cls, descriptionDef, member);
  const [widget] = optionsOf(cls, widgetDef, member);
  const deprecated = optionsOf(cls, deprecatedDef, member);
  const core = member === undefined ? deprecations.of(cls) : deprecations.of(cls, member);
  return {
    ...(summary === undefined ? {} : { summary }),
    ...(description === undefined ? {} : { description }),
    // TC39 applies the decorators of one member bottom-up; examples keep their written order.
    examples: optionsOf(cls, exampleDef, member)
      .map((o) => o.value)
      .reverse(),
    ...(deprecated.length > 0
      ? { deprecated: deprecated[0] ?? true }
      : core === undefined
        ? {}
        : { deprecated: true }),
    tags: optionsOf(cls, tagDef, member).flat(),
    ...(widget === undefined ? {} : { widget }),
  };
}

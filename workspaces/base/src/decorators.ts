import {
  builtin,
  Deprecated as CoreDeprecated,
  deprecations,
  Fqn,
  registry,
  type AnyClass,
  type DecoratorDef,
} from '@leyyo/core';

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
  };
}

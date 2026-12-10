import type { JsonSchema } from './schema.ts';

/**
 * The one custom keyword leyyo writes in JSON Schema, OpenAPI and AsyncAPI: an open object whose
 * camelCase properties say what the standard keywords cannot (`rules`, `pipes`, `relation`,
 * `stateMachine`, `stateMachines`, `deprecatedValues`, `widget`, `group`, `messageType`, ...).
 * An unknown keyword is an annotation in JSON Schema 2020-12 and an `x-` extension in OpenAPI 3.1
 * and AsyncAPI 3.0, so readers that do not know it ignore it. Several packages add to the same
 * object, so they merge into it (`leyyoKeyword.add`), never replace it.
 * @see JSON Schema 2020-12
 * @see OpenAPI 3.1 4.9
 * @see AsyncAPI 3.0 Specification Extensions
 */
export const LEYYO_KEYWORD = 'x-leyyo';

/** Reads and writes the `x-leyyo` object of a schema or a document object. */
export interface LeyyoKeyword {
  /** The `x-leyyo` object of a schema; empty when it has none (or one that is not an object). */
  of(schema: JsonSchema | undefined): Readonly<Record<string, unknown>>;
  /**
   * A copy of `schema` with `properties` merged into its `x-leyyo` object: a property given wins
   * over the one already there, the others stay; a property whose value is `undefined` is left
   * out. The schema as it is when nothing is added.
   */
  add(schema: JsonSchema, properties: Readonly<Record<string, unknown>>): JsonSchema;
}

class LeyyoKeywordImpl implements LeyyoKeyword {
  of(schema: JsonSchema | undefined): Readonly<Record<string, unknown>> {
    const value = schema?.[LEYYO_KEYWORD];
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Readonly<Record<string, unknown>>)
      : {};
  }

  add(schema: JsonSchema, properties: Readonly<Record<string, unknown>>): JsonSchema {
    const given = Object.entries(properties).filter(([, v]) => v !== undefined);
    if (given.length === 0) {
      return schema;
    }
    return { ...schema, [LEYYO_KEYWORD]: { ...this.of(schema), ...Object.fromEntries(given) } };
  }
}

/** Reads and merges the `x-leyyo` object; every package that adds to it goes through here. */
export const leyyoKeyword: LeyyoKeyword = new LeyyoKeywordImpl();

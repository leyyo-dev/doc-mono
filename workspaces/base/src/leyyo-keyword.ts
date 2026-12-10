import { LEYYO_KEYWORD } from '@leyyo/doc-types';
import type { JsonSchema } from './schema.ts';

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

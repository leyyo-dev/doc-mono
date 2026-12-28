import fs from 'node:fs';
import { getFqn } from '@leyyo/core';
import type { CliRequest } from './api-doc-cli.ts';
import { builtClasses } from './built-classes.ts';
import { schemaOf, type JsonSchema } from './schema.ts';

/** A DTO or an entity as `leyyo sync schema` registers it. */
interface SchemaDefinition {
  /** `dto` or `entity`. */
  readonly kind: string;
  readonly schema: JsonSchema;
}

/**
 * The kind `schema` of `leyyo sync`: the JSON Schemas of a project's DTOs and entities by the FQN of the
 * class. Each schema stands alone (`$defs`) and has the fields of both sides, marked `readOnly` and
 * `writeOnly`. A class without an FQN has no name others could refer to and is left out.
 */
export interface SchemaDocument {
  /** Writes the definitions to the file `result` of the request. */
  run(request: CliRequest & { readonly result: string }): Promise<void>;
  /** The definitions of the request's classes by FQN, in the order of the names. */
  of(request: CliRequest): Promise<Readonly<Record<string, SchemaDefinition>>>;
}

class SchemaDocumentImpl implements SchemaDocument {
  async run(request: CliRequest & { readonly result: string }): Promise<void> {
    fs.writeFileSync(request.result, JSON.stringify(await this.of(request)));
  }

  async of(request: CliRequest): Promise<Readonly<Record<string, SchemaDefinition>>> {
    const schemas = (await builtClasses.loadKinds(request)).flatMap(({ kind, cls }) => {
      const fqn = getFqn(cls);
      return fqn === undefined
        ? []
        : [[fqn, { kind, schema: schemaOf(cls, { keepOtherSide: true }) }] as const];
    });
    return Object.fromEntries(schemas.sort(([a], [b]) => (a < b ? -1 : 1)));
  }
}

/** The kind `schema` of `leyyo sync`. */
export const schemaDocument: SchemaDocument = new SchemaDocumentImpl();

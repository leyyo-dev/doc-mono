import { getFqn } from '@leyyo/core';
import { apiDocCli, type CliRequest } from './api-doc-cli.ts';
import { builtClasses } from './built-classes.ts';
import { schemaOf, type JsonSchema } from './schema.ts';

/**
 * Writes the JSON Schemas of a project's DTOs and entities as one JSON object, a schema by the FQN
 * of its class (`leyyo schemas`), to `--out` or to stdout. Each schema stands alone (`$defs`) and
 * has the fields of both sides, marked `readOnly` and `writeOnly`. A class without an FQN has no
 * name others could refer to and is left out.
 */
export interface SchemaDocument {
  /** Runs the command of the request. */
  run(request: CliRequest): Promise<void>;
  /** The schemas of the request's classes by FQN, in the order of the names. */
  of(request: CliRequest): Promise<Readonly<Record<string, JsonSchema>>>;
}

class SchemaDocumentImpl implements SchemaDocument {
  async run(request: CliRequest): Promise<void> {
    apiDocCli.write(request, await this.of(request));
  }

  async of(request: CliRequest): Promise<Readonly<Record<string, JsonSchema>>> {
    const schemas = (await builtClasses.load(request)).flatMap((cls) => {
      const fqn = getFqn(cls);
      return fqn === undefined ? [] : [[fqn, schemaOf(cls, { keepOtherSide: true })] as const];
    });
    return Object.fromEntries(schemas.sort(([a], [b]) => (a < b ? -1 : 1)));
  }
}

/** The document of `leyyo schemas`. */
export const schemaDocument: SchemaDocument = new SchemaDocumentImpl();

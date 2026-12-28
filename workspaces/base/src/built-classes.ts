import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DeveloperError, type AnyClass } from '@leyyo/core';
import type { CliRequest } from './api-doc-cli.ts';

/** The kinds of definitions that are described: DTOs and entities. */
const KINDS: readonly string[] = ['dto', 'entity'];

/** A class with its kind: `dto` or `entity`. */
interface BuiltClass {
  readonly kind: string;
  readonly cls: AnyClass;
}

/** Loads the DTO and entity classes a command of this package describes. */
export interface BuiltClasses {
  /**
   * The exported DTOs and entities of the request's definitions, from their built files (`dist/`
   * for `src/`), each once.
   * @throws {DeveloperError} `leyyo.doc.cli.not-built` when a file has no built copy.
   */
  load(request: CliRequest): Promise<readonly AnyClass[]>;
  /**
   * The same classes with the kind of each.
   * @throws {DeveloperError} `leyyo.doc.cli.not-built` when a file has no built copy.
   */
  loadKinds(request: CliRequest): Promise<readonly BuiltClass[]>;
}

class BuiltClassesImpl implements BuiltClasses {
  async load(request: CliRequest): Promise<readonly AnyClass[]> {
    return (await this.loadKinds(request)).map((c) => c.cls);
  }

  async loadKinds(request: CliRequest): Promise<readonly BuiltClass[]> {
    const classes: BuiltClass[] = [];
    const missing: string[] = [];
    for (const d of request.definitions.filter((i) => KINDS.includes(i.kind))) {
      const file = path.join(d.dir, d.file.replace(/^src\//, 'dist/').replace(/\.ts$/, '.js'));
      if (!fs.existsSync(file)) {
        missing.push(file);
        continue;
      }
      const loaded = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
      const cls = loaded[d.name];
      if (typeof cls === 'function' && !classes.some((c) => c.cls === cls)) {
        classes.push({ kind: d.kind, cls: cls as AnyClass });
      }
    }
    if (missing.length > 0) {
      throw new DeveloperError('leyyo.doc.cli.not-built', 'Some of the DTOs are not built', {
        files: missing,
        hint: 'The DTOs are described by the same code as at run time, so their built files (dist/) are loaded.',
        fix: 'Build the project first: leyyo build.',
      });
    }
    return classes;
  }
}

/** Loads the built DTOs and entities of a project. */
export const builtClasses: BuiltClasses = new BuiltClassesImpl();

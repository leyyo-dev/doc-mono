import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DeveloperError } from '@leyyo/core';
import { apiDocServing } from './serving.ts';

/**
 * One definition of the project as the leyyo CLI found it in the sources (an entry of a manifest
 * of `@leyyo/build`): what it is, its name and its file.
 */
export interface CliDefinition {
  /** The stereotype: `controller`, `contract`, `listener`, `producer`, `ws-controller`... */
  readonly kind: string;
  readonly name: string;
  /** The folder of its package. */
  readonly dir: string;
  /** Its file, relative to its package: `src/order.controller.ts`. */
  readonly file: string;
}

/**
 * What the leyyo CLI gives the CLI entry of a package (`prd.4.2`): the `CliRequest` and `CliSyncRequest`
 * of the contract in `@leyyo/cli-manifest`, which stays out of the dependencies here.
 */
export interface CliRequest {
  /** The version of the contract between the CLI and the entry: 1. */
  readonly contract: number;
  /** The command: `openapi`; `sync` for a kind of it. */
  readonly command: string;
  /** The kind of `leyyo sync` the entry makes definitions of: `schema`. */
  readonly kind?: string;
  /** The words that followed the command. */
  readonly words: readonly string[];
  /** The options, checked by the CLI: a text, or `true` for one without a value. */
  readonly options: Readonly<Record<string, string | true>>;
  /** The file a kind writes its definitions to. */
  readonly result?: string;
  /** The definitions of the project's packages, read from their sources. */
  readonly definitions: readonly CliDefinition[];
  /**
   * The application the document is about, from its package.json: the entry runs as a process of
   * its own, whose `systemInfo` would name the documentation package instead.
   */
  readonly project: {
    readonly name?: string;
    readonly version?: string;
    readonly description?: string;
  };
}

/**
 * The CLI entry of a documentation package (`@leyyo/doc-openapi/cli`, `@leyyo/doc-asyncapi/cli`),
 * run by the leyyo CLI in a process of its own in the project's folder, so the project's own
 * `@leyyo/core` holds the registry (the leyyo rule `prd.4.2`). The request comes in a JSON file
 * the CLI wrote, named by the first argument of the entry.
 */
export interface ApiDocCli {
  /**
   * The request of the leyyo CLI: the JSON file named by the first argument of the entry
   * (`process.argv`), never an environment variable (the leyyo rule env.1.2).
   * @throws {DeveloperError} `leyyo.doc.cli.no-request` when the entry was not started by it.
   */
  request(argv?: readonly string[]): CliRequest;
  /**
   * Imports the built files of the definitions of the kinds (`dist/` for `src/`), so their
   * decorators fill the registry; nothing starts and no connection opens.
   * @throws {DeveloperError} `leyyo.doc.cli.not-built` when a file has no built copy.
   */
  load(request: CliRequest, kinds: readonly string[]): Promise<number>;
  /** The value of an option of the request; `undefined` without it. */
  flag(request: CliRequest, name: string): string | undefined;
  /**
   * The options of `.doc(...)` for the request: the project's name, version and description, each
   * replaced by its flag (`--title`, `--version`, `--description`); never served.
   */
  docOptions(request: CliRequest): {
    readonly path: false;
    readonly title?: string;
    readonly version?: string;
    readonly description?: string;
  };
  /** Writes a document as JSON to `--out`, else to stdout. */
  write(request: CliRequest, document: Readonly<Record<string, unknown>>): void;
}

class ApiDocCliImpl implements ApiDocCli {
  request(argv: readonly string[] = process.argv.slice(2)): CliRequest {
    const [file] = argv;
    if (file === undefined || !fs.existsSync(file)) {
      throw new DeveloperError(
        'leyyo.doc.cli.no-request',
        'The CLI entry of a documentation package runs only through the leyyo CLI',
        {
          hint: 'The leyyo CLI reads the sources of the project and hands the entry what it found in a file named by its first argument.',
          fix: 'Run the command through the CLI in the project: leyyo openapi, leyyo asyncapi.',
        },
      );
    }
    return JSON.parse(fs.readFileSync(file, 'utf8')) as CliRequest;
  }

  async load(request: CliRequest, kinds: readonly string[]): Promise<number> {
    const files = [
      ...new Set(
        request.definitions
          .filter((d) => kinds.includes(d.kind))
          .map((d) => path.join(d.dir, d.file.replace(/^src\//, 'dist/').replace(/\.ts$/, '.js'))),
      ),
    ];
    const missing = files.filter((f) => !fs.existsSync(f));
    if (missing.length > 0) {
      throw new DeveloperError(
        'leyyo.doc.cli.not-built',
        'The document is made from the built code, and some of it is not built',
        {
          files: missing,
          hint: 'The document is made by the same code as at run time, so it loads the built files (dist/) of the classes it describes.',
          fix: 'Build the project first (npm run build), or let the CLI do it: leyyo openapi --build.',
        },
      );
    }
    for (const file of files) {
      await import(pathToFileURL(file).href);
    }
    return files.length;
  }

  flag(request: CliRequest, name: string): string | undefined {
    const value = request.options[name];
    return typeof value === 'string' ? value : undefined;
  }

  docOptions(request: CliRequest): {
    readonly path: false;
    readonly title?: string;
    readonly version?: string;
    readonly description?: string;
  } {
    const title = this.flag(request, 'title') ?? request.project.name;
    const version = this.flag(request, 'version') ?? request.project.version;
    const description = this.flag(request, 'description') ?? request.project.description;
    return {
      path: false,
      ...(title === undefined ? {} : { title }),
      ...(version === undefined ? {} : { version }),
      ...(description === undefined ? {} : { description }),
    };
  }

  write(request: CliRequest, document: Readonly<Record<string, unknown>>): void {
    const text = `${apiDocServing.text(document, this.flag(request, 'out') ?? '(stdout)', 2)}\n`;
    const out = this.flag(request, 'out');
    if (out === undefined) {
      process.stdout.write(text);
    } else {
      fs.writeFileSync(path.resolve(out), text);
    }
  }
}

/** The CLI entries of the documentation packages. */
export const apiDocCli: ApiDocCli = new ApiDocCliImpl();

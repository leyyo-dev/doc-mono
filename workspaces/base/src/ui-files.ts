import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DeveloperError, getFqn, logger, type AnyClass } from '@leyyo/core';
import type { UiOverlay } from '@leyyo/doc-types';
import { apiDocCli, type CliRequest } from './api-doc-cli.ts';
import { uiOf } from './ui.ts';
import { FQN } from './leyyo/namespace.ts';

/** The kinds of definitions that are described: DTOs and entities. */
const KINDS: readonly string[] = ['dto', 'entity'];

/** The folder of the descriptors below `src/assets` of their package. */
const FOLDER = path.join('src', 'assets', 'leyyo', 'ui');

/** The folder of the overlays of a designer below a package, next to its code. */
const OVERLAY_FOLDER = path.join('src', 'assets', 'leyyo', 'ui-overlay');

/** The index file of the folder. */
const INDEX = 'index.json';

const log = logger.named(FQN.of('UiFiles'));

/**
 * Writes the UI descriptors of a project's DTOs (`leyyo ui`): one `<fqn>.json` per DTO and an
 * `index.json`, into `workspaces/types/src/assets/leyyo/ui/` of a monorepo (the `{name}-types`
 * package front ends depend on), else into `src/assets/leyyo/ui/` of the project; `--out` gives
 * another folder. Files of DTOs that are gone (listed in the index of the last run) are removed;
 * files the command did not write stay. The overlays of a designer
 * (`src/assets/leyyo/ui-overlay/<fqn>.json` of the package of the DTO) go on top. With `--check` nothing is written and
 * an out-of-date folder is the developer error `leyyo.doc.ui.out-of-date`.
 */
export interface UiFiles {
  /** Runs the command of the request. */
  run(request: CliRequest): Promise<void>;
  /** The folder the descriptors go into, for the project at `root`. */
  folderOf(root: string, out: string | undefined): string;
  /**
   * The files of the folder by name, their text: one per class and the index, with the overlays
   * of the designer on top.
   */
  filesOf(
    classes: readonly AnyClass[],
    overlays?: Readonly<Record<string, UiOverlay>>,
  ): ReadonlyMap<string, string>;
  /**
   * The overlays of a designer in the packages at `dirs` (`src/assets/leyyo/ui-overlay/<fqn>.json`),
   * by the FQN of their DTO.
   * @throws {DeveloperError} `leyyo.doc.ui-overlay`: a file that is not JSON or is named after
   * another DTO than it holds.
   */
  overlaysOf(dirs: readonly string[]): Readonly<Record<string, UiOverlay>>;
}

class UiFilesImpl implements UiFiles {
  async run(request: CliRequest): Promise<void> {
    const root = process.cwd();
    const folder = this.folderOf(root, apiDocCli.flag(request, 'out'));
    const isCheck = request.args.includes('--check');
    const classes = await this._load(request);
    const overlays = this.overlaysOf([...new Set(request.definitions.map((d) => d.dir))]);
    const described = new Set(
      classes.map((c) => getFqn(c)).filter((n): n is string => n !== undefined),
    );
    const orphans = Object.keys(overlays).filter((n) => !described.has(n));
    if (orphans.length > 0) {
      log.warn('overlays of DTOs the project does not have; left out', {
        dtos: orphans,
        fix: `Remove their files from ${OVERLAY_FOLDER}.`,
      });
    }
    const files = this.filesOf(classes, overlays);
    const stale = this._stale(folder, files);
    if (isCheck) {
      if (stale.length > 0) {
        throw new DeveloperError('leyyo.doc.ui.out-of-date', 'The UI descriptors are out of date', {
          folder: path.relative(root, folder),
          files: stale,
          hint: 'Front ends show the forms and lists from these files; an old one shows old fields or checks.',
          fix: 'Run leyyo ui and commit the folder.',
        });
      }
      log.info('up to date', { folder: path.relative(root, folder), count: files.size - 1 });
      return;
    }
    this._warnExport(root, folder);
    fs.mkdirSync(folder, { recursive: true });
    for (const name of stale) {
      const text = files.get(name);
      if (text === undefined) {
        fs.rmSync(path.join(folder, name), { force: true });
        log.info('removed', { file: path.relative(root, path.join(folder, name)) });
      } else {
        fs.writeFileSync(path.join(folder, name), text);
        log.info('written', { file: path.relative(root, path.join(folder, name)) });
      }
    }
  }

  folderOf(root: string, out: string | undefined): string {
    if (out !== undefined) {
      return path.resolve(root, out);
    }
    const types = path.join(root, 'workspaces', 'types');
    return fs.existsSync(path.join(types, 'package.json'))
      ? path.join(types, FOLDER)
      : path.join(root, FOLDER);
  }

  overlaysOf(dirs: readonly string[]): Readonly<Record<string, UiOverlay>> {
    const overlays: Record<string, UiOverlay> = {};
    for (const dir of dirs) {
      const folder = path.join(dir, OVERLAY_FOLDER);
      if (!fs.existsSync(folder)) {
        continue;
      }
      for (const file of fs
        .readdirSync(folder)
        .filter((f) => f.endsWith('.json'))
        .sort()) {
        const name = file.slice(0, -'.json'.length);
        const where = path.join(folder, file);
        let overlay: UiOverlay;
        try {
          overlay = JSON.parse(fs.readFileSync(where, 'utf8')) as UiOverlay;
        } catch (e) {
          throw new DeveloperError('leyyo.doc.ui-overlay', `${where} is not JSON`, {
            file: where,
            cause: e,
            fix: 'Correct the file, or open the DTO in the designer again.',
          });
        }
        if (overlay.name !== name) {
          throw new DeveloperError(
            'leyyo.doc.ui-overlay',
            `${where} holds the overlay of ${overlay.name}`,
            {
              file: where,
              fix: `Name the file ${overlay.name}.json, or correct its name.`,
            },
          );
        }
        overlays[name] = overlay;
      }
    }
    return overlays;
  }

  filesOf(
    classes: readonly AnyClass[],
    overlays: Readonly<Record<string, UiOverlay>> = {},
  ): ReadonlyMap<string, string> {
    const files = new Map<string, string>();
    const items: { name: string; hash: string; file: string }[] = [];
    for (const cls of classes) {
      const ui = uiOf(cls, { overlays });
      const file = `${ui.name}.json`;
      files.set(file, `${JSON.stringify(ui, null, 2)}\n`);
      items.push({ name: ui.name, hash: ui.hash, file });
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    files.set(INDEX, `${JSON.stringify({ formatVersion: 1, items }, null, 2)}\n`);
    return files;
  }

  /**
   * Warns when the package of the folder (one that is published) does not export it, so a front end cannot import a
   * descriptor (`@velo/order-types/ui/velo.order.Order.json`).
   */
  private _warnExport(root: string, folder: string): void {
    const dir = path.resolve(folder, '..', '..', '..', '..');
    const file = path.join(dir, 'package.json');
    if (path.relative(dir, folder) !== FOLDER || !fs.existsSync(file)) {
      return;
    }
    const json = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      exports?: unknown;
      private?: unknown;
    };
    const exports = json.exports;
    // An application is never imported, so it needs no export.
    if (
      json.private === true ||
      (typeof exports === 'object' && exports !== null && './ui/*' in exports)
    ) {
      return;
    }
    log.warn('the package does not export its UI descriptors', {
      file: path.relative(root, file),
      fix: 'Add "./ui/*": "./dist/assets/leyyo/ui/*" to its exports.',
    });
  }

  /** The DTO classes of the request's definitions, from their built files. */
  private async _load(request: CliRequest): Promise<readonly AnyClass[]> {
    const classes: AnyClass[] = [];
    const missing: string[] = [];
    for (const d of request.definitions.filter((i) => KINDS.includes(i.kind))) {
      const file = path.join(d.dir, d.file.replace(/^src\//, 'dist/').replace(/\.ts$/, '.js'));
      if (!fs.existsSync(file)) {
        missing.push(file);
        continue;
      }
      const loaded = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
      const cls = loaded[d.name];
      if (typeof cls === 'function' && !classes.includes(cls as AnyClass)) {
        classes.push(cls as AnyClass);
      }
    }
    if (missing.length > 0) {
      throw new DeveloperError('leyyo.doc.cli.not-built', 'Some of the DTOs are not built', {
        files: missing,
        hint: 'The descriptors are made by the same code as at run time, so they load the built files (dist/) of the DTOs.',
        fix: 'Build the project first (npm run build), or let the CLI do it: leyyo ui --build.',
      });
    }
    return classes;
  }

  /**
   * The descriptors the command wrote into the folder before: those its index lists. Any other file
   * there (a `package.json` of `--out .`, a hand-written one) is not its own and stays.
   * @throws {DeveloperError} `leyyo.doc.ui.foreign-index`: the `index.json` is not one of the command.
   */
  private _written(folder: string): ReadonlySet<string> {
    const where = path.join(folder, INDEX);
    if (!fs.existsSync(where)) {
      return new Set();
    }
    let index: unknown;
    try {
      index = JSON.parse(fs.readFileSync(where, 'utf8'));
    } catch {
      // A merge left its marks in it: it is written again, and nothing is removed.
      return new Set();
    }
    const items = (index as { readonly items?: unknown } | null)?.items;
    if (!Array.isArray(items)) {
      throw new DeveloperError(
        'leyyo.doc.ui.foreign-index',
        'The folder has an index.json of something else',
        {
          file: where,
          hint: 'leyyo ui writes an index.json next to the descriptors and would replace this one.',
          fix: 'Give a folder of its own: leyyo ui --out src/assets/leyyo/ui.',
        },
      );
    }
    return new Set(
      items.map((i: unknown) => String((i as { readonly file?: unknown } | null)?.file)),
    );
  }

  /** The names of the files that differ from the folder: new, changed or gone. */
  private _stale(folder: string, files: ReadonlyMap<string, string>): readonly string[] {
    const present = fs.existsSync(folder)
      ? fs.readdirSync(folder).filter((f) => f.endsWith('.json'))
      : [];
    const changed = [...files].filter(([name, text]) => {
      const file = path.join(folder, name);
      return !fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text;
    });
    const own = this._written(folder);
    const gone = present.filter((f) => own.has(f) && !files.has(f));
    return [...changed.map(([name]) => name), ...gone].sort();
  }
}

/** The files of `leyyo ui`. */
export const uiFiles: UiFiles = new UiFilesImpl();

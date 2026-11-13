import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { DeveloperError, Injectable, OnReady, provider, setupError } from '@leyyo/core';
import { joinPath } from '@leyyo/common-http';
import { AsyncApiProvider } from '@leyyo/doc-asyncapi';
import { HttpServerHost, HttpServerProvider, type HttpReply } from '@leyyo/server';

/** Where the page is served by default, below the context path, next to `/infra/asyncapi.json`. */
export const ASYNCAPI_UI_DEFAULT_PATH = '/infra/asyncapi';

/** The files of `@asyncapi/react-component` the page loads: published path, file, media type. */
const FILES: readonly (readonly [string, string, string])[] = [
  ['asyncapi.js', 'browser/standalone/index.js', 'text/javascript; charset=utf-8'],
  ['asyncapi.css', 'styles/default.min.css', 'text/css; charset=utf-8'],
];

const PATH = /^(\/[A-Za-z0-9._~-]+)+$/;

/** Options of `asyncApiUi.configure(...)`. */
export interface AsyncApiUiOptions {
  /** Where the page is served, below the context path; `/infra/asyncapi` by default. */
  readonly path?: string;
}

/**
 * The AsyncAPI viewer for the AsyncAPI documents the application serves: `AsyncApiUiHost` (in
 * the container next to `HttpServerHost` and `AsyncApiHost`) serves the page at `/infra/asyncapi`
 * and its files below it, from the npm package `@asyncapi/react-component` (its standalone
 * bundle, which needs no React of the application), never from a CDN. With several documents the
 * page lets the reader pick one. It has no inline script or style of its own (its settings are
 * `/infra/asyncapi/init.js`). Like the probes, it runs no checks of the application: the rule in
 * front of the service closes all of `/infra`.
 */
export interface AsyncApiUi {
  /** Where the page is served, below the context path. */
  readonly path: string;
  /**
   * Sets where the page is served, before the application starts.
   * @throws {DeveloperError} `leyyo.doc.invalid-path`.
   */
  configure(options: AsyncApiUiOptions): void;
  /** Forgets the options. Only for tests. */
  $testReset(): void;
}

class AsyncApiUiImpl implements AsyncApiUi {
  private _path = ASYNCAPI_UI_DEFAULT_PATH;

  get path(): string {
    return this._path;
  }

  configure(options: AsyncApiUiOptions): void {
    const given = options.path ?? ASYNCAPI_UI_DEFAULT_PATH;
    if (!PATH.test(given)) {
      throw new DeveloperError(
        'leyyo.doc.invalid-path',
        `The path of the AsyncAPI viewer is such as '/infra/asyncapi', not '${given}'`,
        {
          path: given,
          hint: 'The page is served at this path below the context path of the HTTP server, and its files below it; it is one or more URL segments that start with /.',
          fix: "Give a path such as asyncApiUi.configure({ path: '/events' }), or leave it out for /infra/asyncapi.",
        },
      );
    }
    this._path = given;
  }

  $testReset(): void {
    this._path = ASYNCAPI_UI_DEFAULT_PATH;
  }
}

/** The AsyncAPI viewer for the served documents. */
export const asyncApiUi: AsyncApiUi = new AsyncApiUiImpl();

/** The folder of `@asyncapi/react-component`. */
function packageFolder(): string {
  return path.dirname(
    createRequire(import.meta.url).resolve('@asyncapi/react-component/package.json'),
  );
}

/** An answer of text, never cached by proxies in front of the service. */
function answer(contentType: string, body: string | Uint8Array): HttpReply {
  return { status: 200, headers: { 'Cache-Control': 'no-cache' }, body, contentType };
}

/**
 * Serves the AsyncAPI viewer through the attached HTTP server: the page, its settings
 * (`init.js`) and the files of `@asyncapi/react-component`, for every AsyncAPI document that is
 * served. Add it to the container next to `HttpServerHost` and `AsyncApiHost`.
 */
@Injectable()
export class AsyncApiUiHost {
  /**
   * Adds the routes of the page when the application gets ready: after the bootstrap hooks, which
   * attach the server and the documents, and before `HttpServerHost` listens.
   * @throws {DeveloperError} `leyyo.doc.no-server` without an HTTP server,
   * `leyyo.doc.asyncapi-ui.no-document` when no AsyncAPI document is served.
   */
  @OnReady({ before: [HttpServerHost] })
  serve(): void {
    const server = provider.find(HttpServerProvider);
    if (server === undefined) {
      throw setupError(
        'leyyo.doc.no-server',
        'The AsyncAPI viewer is served by the HTTP server, and there is none; attach one',
        {
          hint: 'The page and its files are GET routes of the HTTP server, next to the AsyncAPI document.',
          fix: 'Attach an HTTP server at startup (e.g. NodeHttpProvider.create().http({ port: 8040 }).attach() of @leyyo/server-node), or leave AsyncApiUiHost out of the container.',
        },
      );
    }
    const docs = provider
      .list()
      .filter((p): p is AsyncApiProvider => p instanceof AsyncApiProvider && p.path !== undefined);
    if (docs.length === 0) {
      throw setupError(
        'leyyo.doc.asyncapi-ui.no-document',
        'The AsyncAPI viewer shows the served AsyncAPI documents, and none is served',
        {
          hint: 'The page reads a document from its path; a document with path: false is only built, and without an AsyncApiProvider there is none.',
          fix: 'Attach AsyncApiProvider.create().attach() (served at /infra/asyncapi.json) and add AsyncApiHost to the container, or leave AsyncApiUiHost out.',
        },
      );
    }
    const base = joinPath(server.contextPath, asyncApiUi.path);
    const urls = docs.map((d) => ({
      url: joinPath(server.contextPath, d.path ?? ''),
      name: d.title,
    }));
    const page = this._page(base);
    const init = this._init(urls);
    const cache = new Map<string, Uint8Array>();
    const route = (at: string, reply: () => HttpReply): void => {
      server.addRoute({ method: 'GET', path: at, handle: () => Promise.resolve(reply()) });
    };
    route(base, () => answer('text/html; charset=utf-8', page));
    route(`${base}/init.js`, () => answer('text/javascript; charset=utf-8', init));
    for (const [published, file, type] of FILES) {
      route(`${base}/${published}`, () => {
        let content = cache.get(published);
        if (content === undefined) {
          content = fs.readFileSync(path.join(packageFolder(), file));
          cache.set(published, content);
        }
        return answer(type, content);
      });
    }
  }

  /** The page: the files of the package by their full paths, no inline script or style. */
  private _page(base: string): string {
    return [
      '<!doctype html>',
      '<html lang="en">',
      '<head>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<title>AsyncAPI</title>',
      `<link rel="stylesheet" href="${base}/asyncapi.css">`,
      '</head>',
      '<body>',
      '<select id="asyncapi-documents" aria-label="Document" hidden></select>',
      '<div id="asyncapi"></div>',
      `<script src="${base}/asyncapi.js"></script>`,
      `<script src="${base}/init.js"></script>`,
      '</body>',
      '</html>',
      '',
    ].join('\n');
  }

  /** The settings of the page: the documents, and a picker when there are several. */
  private _init(urls: readonly { readonly url: string; readonly name: string }[]): string {
    return [
      `var documents = ${JSON.stringify(urls)};`,
      "var target = document.getElementById('asyncapi');",
      'function show(url) {',
      '  AsyncApiStandalone.render(',
      '    { schema: { url: url, options: { method: "GET" } }, config: { show: { sidebar: true } } },',
      '    target',
      '  );',
      '}',
      'if (documents.length > 1) {',
      "  var picker = document.getElementById('asyncapi-documents');",
      '  documents.forEach(function (d) {',
      "    var option = document.createElement('option');",
      '    option.value = d.url;',
      '    option.textContent = d.name;',
      '    picker.appendChild(option);',
      '  });',
      '  picker.hidden = false;',
      "  picker.addEventListener('change', function () { show(picker.value); });",
      '}',
      'show(documents[0].url);',
      '',
    ].join('\n');
  }
}

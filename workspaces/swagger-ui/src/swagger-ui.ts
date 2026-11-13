import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { DeveloperError, Injectable, OnReady, provider, setupError } from '@leyyo/core';
import { joinPath } from '@leyyo/common-http';
import { OpenApiProvider } from '@leyyo/doc-openapi';
import { HttpServerHost, HttpServerProvider, type HttpReply } from '@leyyo/server';

/** Where the page is served by default, below the context path, next to `/infra/openapi.json`. */
export const SWAGGER_UI_DEFAULT_PATH = '/infra/openapi';

/** The files of `swagger-ui-dist` the page loads, with their media types. */
const FILES: Readonly<Record<string, string>> = {
  'swagger-ui.css': 'text/css; charset=utf-8',
  'index.css': 'text/css; charset=utf-8',
  'swagger-ui-bundle.js': 'text/javascript; charset=utf-8',
  'swagger-ui-standalone-preset.js': 'text/javascript; charset=utf-8',
  'favicon-32x32.png': 'image/png',
  'favicon-16x16.png': 'image/png',
};

const PATH = /^(\/[A-Za-z0-9._~-]+)+$/;

/** Options of `swaggerUi.configure(...)`. */
export interface SwaggerUiOptions {
  /** Where the page is served, below the context path; `/infra/openapi` by default. */
  readonly path?: string;
}

/**
 * Swagger UI for the OpenAPI documents the application serves: `SwaggerUiHost` (in the container
 * next to `HttpServerHost` and `OpenApiHost`) serves the page at `/infra/openapi` and its files
 * below it (`/infra/openapi/swagger-ui.css`, ...), from the npm package `swagger-ui-dist`, never
 * from a CDN. The page reads the served documents; with several it lets the reader pick one. It
 * has no inline script or style of its own (its settings are `/infra/openapi/init.js`), so a
 * Content-Security-Policy of `'self'` lets it run. Like the probes, it runs no checks of the
 * application: the rule in front of the service closes all of `/infra`.
 */
export interface SwaggerUi {
  /** Where the page is served, below the context path. */
  readonly path: string;
  /**
   * Sets where the page is served, before the application starts.
   * @throws {DeveloperError} `leyyo.doc.invalid-path`.
   */
  configure(options: SwaggerUiOptions): void;
  /** Forgets the options. Only for tests. */
  $testReset(): void;
}

class SwaggerUiImpl implements SwaggerUi {
  private _path = SWAGGER_UI_DEFAULT_PATH;

  get path(): string {
    return this._path;
  }

  configure(options: SwaggerUiOptions): void {
    const given = options.path ?? SWAGGER_UI_DEFAULT_PATH;
    if (!PATH.test(given)) {
      throw new DeveloperError(
        'leyyo.doc.invalid-path',
        `The path of Swagger UI is such as '/infra/openapi', not '${given}'`,
        {
          path: given,
          hint: 'The page is served at this path below the context path of the HTTP server, and its files below it; it is one or more URL segments that start with /.',
          fix: "Give a path such as swaggerUi.configure({ path: '/docs' }), or leave it out for /infra/openapi.",
        },
      );
    }
    this._path = given;
  }

  $testReset(): void {
    this._path = SWAGGER_UI_DEFAULT_PATH;
  }
}

/** Swagger UI for the served OpenAPI documents. */
export const swaggerUi: SwaggerUi = new SwaggerUiImpl();

/** The folder of `swagger-ui-dist`. */
function distFolder(): string {
  return path.dirname(createRequire(import.meta.url).resolve('swagger-ui-dist/package.json'));
}

/** An answer of text or bytes, never cached by proxies in front of the service. */
function answer(contentType: string, body: string | Uint8Array): HttpReply {
  return { status: 200, headers: { 'Cache-Control': 'no-cache' }, body, contentType };
}

/**
 * Serves Swagger UI through the attached HTTP server: the page, its settings (`init.js`) and the
 * files of `swagger-ui-dist`, for every OpenAPI document that is served. Add it to the container
 * next to `HttpServerHost` and `OpenApiHost`.
 */
@Injectable()
export class SwaggerUiHost {
  /**
   * Adds the routes of the page when the application gets ready: after the bootstrap hooks, which
   * attach the server and the documents, and before `HttpServerHost` listens.
   * @throws {DeveloperError} `leyyo.doc.no-server` without an HTTP server,
   * `leyyo.doc.swagger-ui.no-document` when no OpenAPI document is served.
   */
  @OnReady({ before: [HttpServerHost] })
  serve(): void {
    const server = provider.find(HttpServerProvider);
    if (server === undefined) {
      throw setupError(
        'leyyo.doc.no-server',
        'Swagger UI is served by the HTTP server, and there is none; attach one',
        {
          hint: 'The page and its files are GET routes of the HTTP server, next to the OpenAPI document.',
          fix: 'Attach an HTTP server at startup (e.g. NodeHttpProvider.create().http({ port: 8040 }).attach() of @leyyo/server-node), or leave SwaggerUiHost out of the container.',
        },
      );
    }
    const docs = provider
      .list()
      .filter((p): p is OpenApiProvider => p instanceof OpenApiProvider && p.path !== undefined);
    if (docs.length === 0) {
      throw setupError(
        'leyyo.doc.swagger-ui.no-document',
        'Swagger UI shows the served OpenAPI documents, and none is served',
        {
          hint: 'The page reads a document from its path; a document with path: false is only built, and without an OpenApiProvider there is none.',
          fix: 'Attach OpenApiProvider.create().attach() (served at /infra/openapi.json) and add OpenApiHost to the container, or leave SwaggerUiHost out.',
        },
      );
    }
    const base = joinPath(server.contextPath, swaggerUi.path);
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
    for (const [file, type] of Object.entries(FILES)) {
      route(`${base}/${file}`, () => {
        let content = cache.get(file);
        if (content === undefined) {
          content = fs.readFileSync(path.join(distFolder(), file));
          cache.set(file, content);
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
      '<title>Swagger UI</title>',
      `<link rel="stylesheet" href="${base}/swagger-ui.css">`,
      `<link rel="stylesheet" href="${base}/index.css">`,
      `<link rel="icon" type="image/png" href="${base}/favicon-32x32.png" sizes="32x32">`,
      `<link rel="icon" type="image/png" href="${base}/favicon-16x16.png" sizes="16x16">`,
      '</head>',
      '<body>',
      '<div id="swagger-ui"></div>',
      `<script src="${base}/swagger-ui-bundle.js"></script>`,
      `<script src="${base}/swagger-ui-standalone-preset.js"></script>`,
      `<script src="${base}/init.js"></script>`,
      '</body>',
      '</html>',
      '',
    ].join('\n');
  }

  /** The settings of the page: one document by `url`, several by `urls` with a picker. */
  private _init(urls: readonly { readonly url: string; readonly name: string }[]): string {
    const [only] = urls;
    const source =
      urls.length === 1 && only !== undefined
        ? { url: only.url }
        : { urls, 'urls.primaryName': urls[0]?.name };
    return [
      'window.onload = function () {',
      '  window.ui = SwaggerUIBundle(Object.assign(' + JSON.stringify(source) + ', {',
      "    dom_id: '#swagger-ui',",
      '    deepLinking: true,',
      '    presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],',
      '    plugins: [SwaggerUIBundle.plugins.DownloadUrl],',
      "    layout: 'StandaloneLayout',",
      '  }));',
      '};',
      '',
    ].join('\n');
  }
}

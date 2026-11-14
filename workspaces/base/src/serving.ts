import fs from 'node:fs';

/** An answer of a served document or viewer file; an `HttpReply` of leyyo/server. */
export interface ApiDocReply {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
  readonly contentType?: string;
}

/** A GET route of a document or a viewer; an `HttpProviderRoute` of leyyo/server. */
export interface ApiDocRoute {
  readonly method: 'GET';
  /** The full path, context path included. */
  readonly path: string;
  handle(): Promise<ApiDocReply>;
}

/** A file of a viewer, served below its page. */
export interface ApiDocViewerFile {
  /** The path below the page: `swagger-ui.css`. */
  readonly published: string;
  /** Where the file is read from, when it is first asked for. */
  readonly source: () => string;
  /** Its media type. */
  readonly contentType: string;
}

/** What a viewer of the documents serves (Swagger UI, the AsyncAPI viewer). */
export interface ApiDocViewer {
  /** The full path of the page, context path included. */
  readonly base: string;
  /** The HTML of the page. */
  readonly page: string;
  /** The script of its settings, served at `{base}/init.js`. */
  readonly init: string;
  /** The files of the package that draws the page, served below it. */
  readonly files: readonly ApiDocViewerFile[];
}

/**
 * The parts the providers of the area and their viewers share when they serve: the path rule, the
 * route of a document and the routes of a viewer. The routes are handed to the HTTP server by the
 * caller, so this package needs no server. Only the packages of leyyo/doc-mono call it.
 * @internal
 */
export interface ApiDocServing {
  /** Whether `path` is one or more URL segments that start with `/` (`/infra/openapi.json`). */
  isPath(path: string): boolean;
  /** The route of a document at `path`: built at the first request, then answered as it is. */
  document(path: string, build: () => Readonly<Record<string, unknown>>): ApiDocRoute;
  /**
   * The routes of a viewer: the page, its settings and its files, each read once; never cached by
   * proxies in front of the service.
   */
  viewer(viewer: ApiDocViewer): readonly ApiDocRoute[];
}

const PATH = /^(\/[A-Za-z0-9._~-]+)+$/;

class ApiDocServingImpl implements ApiDocServing {
  isPath(path: string): boolean {
    return PATH.test(path);
  }

  document(path: string, build: () => Readonly<Record<string, unknown>>): ApiDocRoute {
    let built: Readonly<Record<string, unknown>> | undefined;
    return {
      method: 'GET',
      path,
      handle: () => {
        built ??= build();
        return Promise.resolve({ status: 200, headers: {}, body: built });
      },
    };
  }

  viewer(viewer: ApiDocViewer): readonly ApiDocRoute[] {
    const routes: ApiDocRoute[] = [
      this._route(viewer.base, 'text/html; charset=utf-8', () => viewer.page),
      this._route(`${viewer.base}/init.js`, 'text/javascript; charset=utf-8', () => viewer.init),
    ];
    for (const file of viewer.files) {
      let content: Uint8Array | undefined;
      routes.push(
        this._route(`${viewer.base}/${file.published}`, file.contentType, () => {
          content ??= fs.readFileSync(file.source());
          return content;
        }),
      );
    }
    return routes;
  }

  /** A GET route answering text or bytes, never cached by proxies in front of the service. */
  private _route(path: string, contentType: string, body: () => string | Uint8Array): ApiDocRoute {
    return {
      method: 'GET',
      path,
      handle: () =>
        Promise.resolve({
          status: 200,
          headers: { 'Cache-Control': 'no-cache' },
          body: body(),
          contentType,
        }),
    };
  }
}

/**
 * The shared serving parts of the api-doc area; only the packages of leyyo/doc-mono call it.
 * @internal
 */
export const apiDocServing: ApiDocServing = new ApiDocServingImpl();

import type { HandlerContext } from '@leyyo/core';
import {
  builtin,
  CALL_REQUEST,
  type CallRequest,
  CommonConfig,
  compileHandler,
  config,
  defineEndpoint,
  defineHost,
  deployment,
  DeveloperError,
  Fqn,
  type HandlerPlan,
  Output,
  packageAssets,
  RawInput,
  token,
} from '@leyyo/core';
import { ApiDocConfig } from './config/api-doc.config.ts';
import { FQN } from './leyyo/namespace.ts';

/** An answer of a served document or viewer file; an `HttpReply` of leyyo/server. */
export interface ApiDocReply {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
  readonly contentType?: string;
}

/** A document as the route of `apiDocServing.document` built it. */
export interface ApiDocBuild {
  readonly document: Readonly<Record<string, unknown>>;
  /**
   * A part of the document could not be built now (a lazy controller that failed to load), so it
   * answers this request but is not kept: the next request builds it again.
   */
  readonly isPartial?: boolean;
}

/** A GET route of a document or a viewer; an `HttpProviderRoute` of leyyo/server. */
export interface ApiDocRoute<R extends CallRequest = CallRequest> {
  readonly method: 'GET';
  /** The full path, context path included. */
  readonly path: string;
  /**
   * Answers the request after the application's `http` middleware (authentication, caller checks)
   * let it through; their error answer otherwise.
   */
  handle(request: R): Promise<ApiDocReply>;
}

/**
 * Puts what the transport gives into the handler context of a call before the middleware runs
 * (the `HTTP_REQUEST` of leyyo/server); `CALL_REQUEST` is always set.
 */
export type ApiDocPrepare<R extends CallRequest = CallRequest> = (
  ctx: HandlerContext,
  request: R,
) => void;

/** A file of a viewer, served below its page. */
export interface ApiDocViewerFile {
  /** The path below the page: `swagger-ui.css`. */
  readonly published: string;
  /**
   * Where the file is read from, when it is first asked for: a location of the asset source of
   * `packageAssets` (a path on Node.js, a key of the bundle on an edge runtime), as
   * `apiDocServing.installedFile` gives it.
   */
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
  /**
   * Whether the documents and the viewers are served: `API_DOC_IS_SERVED` of `ApiDocConfig`; when
   * it is left out, only on a developer machine (`IS_LOCAL`) or in `development` (`DEPLOY_ENV`).
   */
  isServed(): boolean;
  /**
   * The document as JSON text, `indent` spaces deep (none by default), as the HTTP server and the
   * CLI write it.
   * @throws {DeveloperError} `leyyo.doc.invalid-document` for a value JSON cannot write (a bigint
   * of an `@Example`, a cycle), naming the document.
   */
  text(document: Readonly<Record<string, unknown>>, name: string, indent?: number): string;
  /**
   * The route of a document at `path`: built at the first request, then answered as it is. Every
   * request runs through the application's `http` middleware first. A build that fails (or a
   * document JSON cannot write) fails that request only, and a partial one answers it only; the
   * next one builds it again.
   */
  document<R extends CallRequest>(
    path: string,
    build: () => ApiDocBuild | Promise<ApiDocBuild>,
    prepare?: ApiDocPrepare<R>,
  ): ApiDocRoute<R>;
  /**
   * The routes of a viewer: the page, its settings and its files, each read once; never cached by
   * proxies in front of the service. Every request runs through the application's `http`
   * middleware first.
   */
  viewer<R extends CallRequest>(
    viewer: ApiDocViewer,
    prepare?: ApiDocPrepare<R>,
  ): readonly ApiDocRoute<R>[];
  /**
   * The location of `file` of the package `name` installed for the module at `from`
   * (`import.meta.url` of the viewer), found by the asset source of `packageAssets`: on Node.js
   * `node_modules/<name>` next to the module or above it, on an edge runtime the package's files
   * in the bundle.
   * @throws {DeveloperError} `leyyo.doc.viewer.not-installed` when the package is not installed.
   */
  installedFile(name: string, from: string, file: string): string;
  /** Forgets the compiled handler of the routes, so the next request compiles it again. Only for tests. */
  $testReset(): void;
}

/** The answer of one call, made by the handler once the middleware let the call through. */
interface ApiDocCall {
  readonly answer: () => Promise<ApiDocReply>;
  reply?: ApiDocReply;
}

const CALL = token<ApiDocCall>(FQN.of('ApiDocCall'));

const hostDef = builtin(FQN.of('ApiDocHost'), () =>
  defineHost({ fqn: FQN.of('ApiDocHost'), context: 'http' }),
);

const endpointDef = builtin(FQN.of('ApiDocEndpoint'), () =>
  defineEndpoint({ fqn: FQN.of('ApiDocEndpoint'), context: 'http' }),
);

/**
 * The handler of every document and viewer route: an `http` endpoint, so the application's `http`
 * middleware (authentication, caller checks) runs before it, as for a controller's route.
 */
@Fqn(FQN)
@hostDef.decorate()
class ApiDocCalls {
  @endpointDef.decorate()
  @RawInput()
  @Output('undefined')
  async answer(_input: unknown, ctx?: HandlerContext): Promise<void> {
    const call = ctx?.find(CALL);
    if (call !== undefined) {
      call.reply = await call.answer();
    }
  }
}

const PATH = /^(\/[A-Za-z0-9._~-]+)+$/;

class ApiDocServingImpl implements ApiDocServing {
  private _plan: HandlerPlan | undefined;

  isPath(path: string): boolean {
    return PATH.test(path);
  }

  isServed(): boolean {
    // Before the config is loaded (a host called on its own), the defaults of the classes.
    const given = (config.isLoaded ? config.get(ApiDocConfig) : new ApiDocConfig()).isServed;
    if (given !== undefined) {
      return given;
    }
    // A stated development environment only: an unstated one is production (deployment of core).
    const common = config.isLoaded ? config.get(CommonConfig) : new CommonConfig();
    return common.isLocal || deployment.environment === 'development';
  }

  document<R extends CallRequest>(
    path: string,
    build: () => ApiDocBuild | Promise<ApiDocBuild>,
    prepare?: ApiDocPrepare<R>,
  ): ApiDocRoute<R> {
    let built: Readonly<Record<string, unknown>> | undefined;
    return this._guarded(path, prepare, async () => {
      if (built !== undefined) {
        return { status: 200, headers: {}, body: built };
      }
      // Checked here, so the server's serializer never meets a value it cannot write; a failed or
      // partial build is not kept.
      const { document, isPartial } = await build();
      this.text(document, path);
      if (isPartial !== true) {
        built = document;
      }
      return { status: 200, headers: {}, body: document };
    });
  }

  text(document: Readonly<Record<string, unknown>>, name: string, indent?: number): string {
    try {
      return JSON.stringify(document, null, indent);
    } catch (e) {
      throw DeveloperError.from(e, `The API document ${name} holds a value JSON cannot write`, {
        $code: 'leyyo.doc.invalid-document',
        document: name,
        hint: 'An API document is JSON; a bigint, a cycle or a class with a throwing toJSON (often in an @Example) cannot be written.',
        fix: "Give examples and rule options as JSON values: @Example('10') or @Example(10), not @Example(10n).",
      });
    }
  }

  viewer<R extends CallRequest>(
    viewer: ApiDocViewer,
    prepare?: ApiDocPrepare<R>,
  ): readonly ApiDocRoute<R>[] {
    const routes: ApiDocRoute<R>[] = [
      this._route(viewer.base, 'text/html; charset=utf-8', prepare, () => viewer.page),
      this._route(
        `${viewer.base}/init.js`,
        'text/javascript; charset=utf-8',
        prepare,
        () => viewer.init,
      ),
    ];
    for (const file of viewer.files) {
      let content: Uint8Array | undefined;
      routes.push(
        this._route(`${viewer.base}/${file.published}`, file.contentType, prepare, () => {
          content ??= this._read(file.source());
          return content;
        }),
      );
    }
    return routes;
  }

  installedFile(name: string, from: string, file: string): string {
    const source = packageAssets.source;
    const found = source.installed(name, from);
    if (found === undefined) {
      throw new DeveloperError(
        'leyyo.doc.viewer.not-installed',
        `The viewer of the API documents needs ${name}, which is not installed`,
        {
          package: name,
          hint: 'A viewer serves the files of the package that draws its page; the package is a dependency of the viewer package and is read from where it is installed (on an edge runtime, from the bundle).',
          fix: `Install it next to the viewer: npm install ${name}; for a bundle (leyyo-build assets --module), list the files the viewer serves in leyyo.bundleFiles of the package.json of the viewer package or of the application: { "leyyo": { "bundleFiles": { "${name}": ["<file>"] } } }.`,
        },
      );
    }
    return source.join(found.location, ...file.split('/'));
  }

  /**
   * The bytes of a viewer's file.
   * @throws {DeveloperError} `leyyo.doc.viewer.missing-file` when the file is not there.
   */
  private _read(location: string): Uint8Array {
    const content = packageAssets.source.readBytes(location);
    if (content === undefined) {
      throw new DeveloperError(
        'leyyo.doc.viewer.missing-file',
        `A file of the viewer of the API documents is missing: ${location}`,
        {
          location,
          hint: 'The viewer serves the files of its package as they are installed; a version of the package without this file, or a bundle without it, cannot draw the page.',
          fix: 'Install the version of the package the viewer package depends on (npm install), or include the file in the bundle.',
        },
      );
    }
    return content;
  }

  /** A GET route answering text or bytes, never cached by proxies in front of the service. */
  private _route<R extends CallRequest>(
    path: string,
    contentType: string,
    prepare: ApiDocPrepare<R> | undefined,
    body: () => string | Uint8Array,
  ): ApiDocRoute<R> {
    return this._guarded(path, prepare, () =>
      Promise.resolve({
        status: 200,
        headers: { 'Cache-Control': 'no-cache' },
        body: body(),
        contentType,
      }),
    );
  }

  /**
   * A GET route whose `answer` runs as the handler of `ApiDocCalls`, after the application's
   * `http` middleware; a refusal of the middleware is its error answer.
   */
  private _guarded<R extends CallRequest>(
    path: string,
    prepare: ApiDocPrepare<R> | undefined,
    answer: () => Promise<ApiDocReply>,
  ): ApiDocRoute<R> {
    return {
      method: 'GET',
      path,
      handle: async (request) => {
        // Compiled at the first request, once the application's middleware is set.
        this._plan ??= compileHandler(ApiDocCalls, 'answer');
        const call: ApiDocCall = { answer };
        const result = await this._plan.invoke(undefined, (ctx) => {
          ctx.setLocal(CALL_REQUEST, request);
          prepare?.(ctx, request);
          ctx.setLocal(CALL, call);
        });
        if (!result.ok) {
          return { status: result.status, headers: {}, body: result.body };
        }
        if (call.reply === undefined) {
          throw new DeveloperError('leyyo.doc.no-answer', `The route ${path} gave no answer`, {
            path,
            hint: 'The handler of the API document routes answers every call the middleware lets through; an interceptor that skipped it left the call without an answer.',
            fix: 'Let the interceptors of the http context call the handler of leyyo.doc.ApiDocCalls, or leave them off its routes.',
          });
        }
        return call.reply;
      },
    };
  }

  $testReset(): void {
    this._plan = undefined;
  }
}

/**
 * The shared serving parts of the api-doc area; only the packages of leyyo/doc-mono call it.
 * @internal
 */
export const apiDocServing: ApiDocServing = new ApiDocServingImpl();

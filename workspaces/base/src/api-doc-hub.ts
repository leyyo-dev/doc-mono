import { hub, provider, systemInfo, type HubArea } from '@leyyo/core';
import { ApiDocProvider } from './provider.ts';

/** One document of the service as it goes up the hub. */
export interface DeclaredApiDoc {
  /** The name of the provider: `openapi`, `asyncapi`, or the one it was given. */
  readonly name: string;
  /** The format: `openapi`, `asyncapi`. */
  readonly tech: string;
  readonly mediaType: string;
  /** Where the service serves it, below its context path; `undefined` when it is only built. */
  readonly path: string | undefined;
  readonly document: Readonly<Record<string, unknown>>;
}

/**
 * The `api-doc` area of the hub of `@leyyo/core`: at start it declares every API document of the
 * service upstream (`api-doc.declared`, `{ service, documents }`), so the central application
 * shows the HTTP routes and the events of every service in one place, and who writes and who
 * reads a topic across them. Joined by the application at startup, like the areas of
 * `@leyyo/app-hub`; a service whose documents are large (many DTOs) checks the message size of
 * its hub transport (a Kafka message is 1 MB by default).
 *
 * ```ts
 * apiDocHub.join();
 * ```
 */
export interface ApiDocHub {
  /**
   * Registers the area on the hub, once.
   * @throws {DeveloperError} `leyyo.core.hub.area-taken` when another package has the area.
   */
  join(): void;
  /** The area as it is registered; for tests and for a hub of another kind. */
  area(): HubArea;
  /** Forgets that the area was joined. Only for tests. */
  $testReset(): void;
}

class ApiDocHubImpl implements ApiDocHub {
  private _isJoined = false;

  join(): void {
    if (!this._isJoined) {
      hub.area(this.area());
      this._isJoined = true;
    }
  }

  area(): HubArea {
    return {
      name: 'api-doc',
      // The lazy classes are loaded first, so the declared document describes them too (doc-146).
      declare: async () => {
        const providers = provider
          .list()
          .filter((p): p is ApiDocProvider => p instanceof ApiDocProvider);
        const documents: DeclaredApiDoc[] = [];
        for (const p of providers) {
          await p.prepare();
          documents.push({
            name: p.name,
            tech: p.tech,
            mediaType: p.mediaType,
            path: p.path,
            document: p.document(),
          });
        }
        return documents.length === 0
          ? undefined
          : { service: systemInfo.serviceName ?? 'unknown', documents };
      },
    };
  }

  $testReset(): void {
    this._isJoined = false;
  }
}

/** The `api-doc` area of the hub. */
export const apiDocHub: ApiDocHub = new ApiDocHubImpl();

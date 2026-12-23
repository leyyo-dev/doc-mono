import { DeveloperError, testResets } from '@leyyo/core';
import type { ApiDocProvider } from './provider.ts';

/**
 * Tells the hosts that serve the API documents of a document attached after their ready hook
 * added the routes (inside a ready hook that runs after it, or while the application runs), so
 * one that would never be served is refused where it is attached (record-39). Only the hosts of
 * leyyo/doc-mono use it.
 * @internal
 */
export interface ApiDocAttachWatch {
  /**
   * Adds who is told of a document attached from now on; a host, at its ready hook. The area holds
   * a document per format, each served by the host of its format, so several watch at a time.
   */
  watch(listener: (doc: ApiDocProvider) => void): void;
  /** Ends the watch of a listener; its host at shutdown. */
  unwatch(listener: (doc: ApiDocProvider) => void): void;
  /** Tells the listeners of an attached document; the area calls it. Nothing without one. */
  added(doc: ApiDocProvider): void;
  /**
   * The refusal of a document with a path attached after `host` added the routes: it would have
   * no route and no viewer would list it.
   */
  late(doc: ApiDocProvider, host: string): DeveloperError;
  /** Ends every watch. Only for tests. */
  $testReset(): void;
}

class ApiDocAttachWatchImpl implements ApiDocAttachWatch {
  private _listeners: ((doc: ApiDocProvider) => void)[] = [];

  watch(listener: (doc: ApiDocProvider) => void): void {
    if (!this._listeners.includes(listener)) {
      this._listeners.push(listener);
    }
  }

  unwatch(listener: (doc: ApiDocProvider) => void): void {
    this._listeners = this._listeners.filter((l) => l !== listener);
  }

  added(doc: ApiDocProvider): void {
    for (const listener of this._listeners) {
      listener(doc);
    }
  }

  late(doc: ApiDocProvider, host: string): DeveloperError {
    const setup = `${doc.constructor.name}.create()`;
    return new DeveloperError(
      'leyyo.doc.late-document',
      `The API document ${doc.label} is attached after ${host} added the routes of the documents; it would never be served at ${String(doc.path)}`,
      {
        doc: doc.label,
        path: doc.path,
        host,
        hint: 'The routes of the served documents are handed to the HTTP server once, when the application gets ready, before the server mounts its routes and listens; a document attached later gets no route, and no viewer lists it.',
        fix: `Attach it before the application starts or in a bootstrap hook: ${setup}.attach(); or only build it, without a route: ${setup}.doc({ path: false }).attach().`,
      },
    );
  }

  $testReset(): void {
    this._listeners = [];
  }
}

/**
 * The watch of a document attached after the hosts added the routes.
 * @internal
 */
export const apiDocAttachWatch: ApiDocAttachWatch = new ApiDocAttachWatchImpl();

// Back to the start in a test: a host of an earlier test never refuses what a later one attaches.
testResets.register('leyyo.doc.attach-watch', () => {
  apiDocAttachWatch.$testReset();
});

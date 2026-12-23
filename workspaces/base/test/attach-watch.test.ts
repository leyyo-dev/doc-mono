import { afterEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { provider, type ProviderFactory, testResets } from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import {
  apiDocAttachWatch,
  ApiDocProvider,
  ApiDocSetup,
  type ApiDocSetupOptions,
} from '@leyyo/doc';

/** A document of a format of this file. */
class WatchedDocProvider extends ApiDocProvider<undefined> {
  readonly native = undefined;
  readonly mediaType = 'application/json';

  static create(name?: string): ApiDocSetup<WatchedDocProvider> {
    const factory: ProviderFactory<WatchedDocProvider, ApiDocSetupOptions> = (o, n) =>
      new WatchedDocProvider(n, o);
    return new ApiDocSetup(name, factory);
  }

  protected constructor(name: string | undefined, options: Readonly<ApiDocSetupOptions>) {
    super('watched', name, options.doc, '/infra/watched.json');
  }

  document(): Readonly<Record<string, unknown>> {
    return { title: this.title };
  }
}

afterEach(async () => {
  await testResets.$testRun();
  provider.$testClear('api-doc');
  provider.$testForgetPending();
});

describe('the watch of attached documents (record-39)', () => {
  test('[doc-t252] every listener is told of an attach until it unwatches or a test reset; what one throws reaches the attach, the document stays in the area; the refusal names the host and both fixes', async () => {
    const first: string[] = [];
    const second: string[] = [];
    const tellFirst = (doc: ApiDocProvider): void => {
      first.push(doc.name);
    };
    const tellSecond = (doc: ApiDocProvider): void => {
      second.push(doc.name);
    };
    apiDocAttachWatch.watch(tellFirst);
    apiDocAttachWatch.watch(tellFirst);
    apiDocAttachWatch.watch(tellSecond);
    WatchedDocProvider.create('a').attach();
    apiDocAttachWatch.unwatch(tellFirst);
    WatchedDocProvider.create('b').attach();
    await testResets.$testRun();
    WatchedDocProvider.create('c').attach();
    testMatch.same(first, ['a']);
    testMatch.same(second, ['a', 'b']);

    const refuse = (doc: ApiDocProvider): void => {
      throw apiDocAttachWatch.late(doc, 'WatchedDocHost');
    };
    apiDocAttachWatch.watch(refuse);
    const error = testTool.errorOf(() => WatchedDocProvider.create('late').attach());
    testMatch.error({ code: 'leyyo.doc.late-document' })(error);
    testMatch.like((error as { params: unknown }).params, {
      doc: 'watched:late',
      path: '/infra/watched.json',
      host: 'WatchedDocHost',
      fix: testMatch.text(/WatchedDocProvider\.create\(\)\.attach\(\).*path: false/),
    });
    assert.ok(provider.list().some((p) => p.name === 'late'));
  });
});

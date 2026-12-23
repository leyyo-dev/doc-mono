import { afterEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import {
  config,
  type DeveloperError,
  Injectable,
  OnReady,
  provider,
  testResets,
} from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import { AsyncApiHost, AsyncApiProvider } from '@leyyo/doc-asyncapi';
import { httpServer, HttpServerHost, MemoryHttpProvider } from '@leyyo/server';

/** What the application's ready hook of a test does; set by the test before the start. */
const steps: { ready: () => void } = { ready: () => undefined };

/** An application class whose ready hook runs after the hosts'. */
@Injectable()
class AppSetup {
  @OnReady({ after: [AsyncApiHost, HttpServerHost] })
  use(): void {
    steps.ready();
  }
}

afterEach(async () => {
  await testResets.$testRun();
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
  config.$testReset();
  steps.ready = () => undefined;
});

describe('an AsyncAPI document attached after the host added the routes (record-39)', () => {
  test('[doc-t251] one with a path is refused in its attach, in a ready hook after the host and while the application runs; one with path: false is attached', async () => {
    config.load({ sources: [testTool.source({ DEPLOY_ENV: 'development' })] });
    MemoryHttpProvider.create().attach();
    steps.ready = () => {
      AsyncApiProvider.create().attach();
    };
    const failing = testTool.lifecycle([HttpServerHost, AsyncApiHost, AppSetup]);
    const error = (await testTool.rejectionOf(failing.start())) as DeveloperError;
    assert.equal(error.code, 'leyyo.doc.late-document');
    testMatch.like(error.params, {
      doc: 'asyncapi',
      path: '/infra/asyncapi.json',
      host: 'AsyncApiHost',
      fix: testMatch.text(/AsyncApiProvider\.create\(\)\.attach\(\).*path: false/),
    });
    await testResets.$testRun();
    httpServer.$testReset();
    provider.$testClear('api-doc');
    steps.ready = () => undefined;
    config.$testReset();
    config.load({ sources: [testTool.source({ DEPLOY_ENV: 'development' })] });

    const lifecycle = testTool.lifecycle([HttpServerHost, AsyncApiHost, AppSetup]);
    await lifecycle.start();
    try {
      assert.equal(
        testTool.codeOf(() => AsyncApiProvider.create().attach()),
        'leyyo.doc.late-document',
      );
      provider.$testClear('api-doc');
      assert.equal(AsyncApiProvider.create().doc({ path: false }).attach().path, undefined);
    } finally {
      await lifecycle.stop();
    }
    provider.$testClear('api-doc');
    assert.equal(AsyncApiProvider.create().attach().path, '/infra/asyncapi.json');
  });
});

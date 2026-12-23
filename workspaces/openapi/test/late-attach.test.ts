import { afterEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import {
  config,
  type DeveloperError,
  Injectable,
  OnBootstrap,
  OnReady,
  provider,
  type ProviderFactory,
  testResets,
} from '@leyyo/core';
import { testMatch, testTool } from '@leyyo/core/testing';
import { ApiDocProvider, ApiDocSetup, type ApiDocSetupOptions } from '@leyyo/doc';
import { OpenApiHost, OpenApiProvider } from '@leyyo/doc-openapi';
import { answerLinks, httpServer, HttpServerHost, MemoryHttpProvider } from '@leyyo/server';
import { startLifecycle } from '../../../test/support.ts';

/** A document of another format, which `OpenApiHost` does not serve. */
class OtherDocProvider extends ApiDocProvider<undefined> {
  readonly native = undefined;
  readonly mediaType = 'application/json';

  static create(): ApiDocSetup<OtherDocProvider> {
    const factory: ProviderFactory<OtherDocProvider, ApiDocSetupOptions> = (o, n) =>
      new OtherDocProvider(n, o);
    return new ApiDocSetup(undefined, factory);
  }

  protected constructor(name: string | undefined, options: Readonly<ApiDocSetupOptions>) {
    super('other', name, options.doc, '/infra/other.json');
  }

  document(): Readonly<Record<string, unknown>> {
    return { title: this.title };
  }
}

/** What the application's hooks of a test do; set by the test before the start. */
const steps: { bootstrap: () => void; ready: () => void } = {
  bootstrap: () => undefined,
  ready: () => undefined,
};

/** An application class whose ready hook runs after the hosts'. */
@Injectable()
class AppSetup {
  @OnBootstrap()
  attach(): void {
    steps.bootstrap();
  }

  @OnReady({ after: [OpenApiHost, HttpServerHost] })
  use(): void {
    steps.ready();
  }
}

const HOSTS = [HttpServerHost, OpenApiHost, AppSetup];
const PATH = '/orders-api/infra/openapi.json';

/** Loads a config in which the documents are served, or not. */
function load(env: 'development' | 'production'): void {
  config.load({ sources: [testTool.source({ DEPLOY_ENV: env })] });
}

afterEach(async () => {
  await testResets.$testRun();
  answerLinks.$testReset();
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
  config.$testReset();
  steps.bootstrap = () => undefined;
  steps.ready = () => undefined;
});

describe('a document attached after the host added the routes (record-39)', () => {
  test('[doc-t247] a document attached in a bootstrap hook is served: the host adds the routes at ready, and has no bootstrap hook to miss it', async () => {
    load('development');
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    steps.bootstrap = () => {
      OpenApiProvider.create().attach();
    };
    await startLifecycle(HOSTS);
    const reply = await memory.inject({ method: 'GET', path: PATH });
    assert.equal(reply.status, 200);
  });

  test('[doc-t248] a document with a path attached in a ready hook after the host is refused in its attach, and the start fails with that error', async () => {
    load('development');
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    steps.ready = () => {
      OpenApiProvider.create().attach();
    };
    const lifecycle = testTool.lifecycle(HOSTS);
    const error = (await testTool.rejectionOf(lifecycle.start())) as DeveloperError;
    assert.equal(error.code, 'leyyo.doc.late-document');
    testMatch.like(error.params, {
      doc: 'openapi',
      path: '/infra/openapi.json',
      host: 'OpenApiHost',
      fix: testMatch.text(/OpenApiProvider\.create\(\)\.attach\(\).*path: false/),
    });
    assert.equal(lifecycle.state, 'failed');
    assert.equal((await memory.inject({ method: 'GET', path: PATH })).status, 404);
  });

  test('[doc-t249] while the application runs a document with a path is refused; one with path: false, or of a format the host does not serve, is attached and built; after the stop nothing is refused', async () => {
    load('development');
    MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    const lifecycle = testTool.lifecycle(HOSTS);
    await lifecycle.start();
    try {
      assert.equal(
        testTool.codeOf(() => OpenApiProvider.create().doc({ path: '/openapi.json' }).attach()),
        'leyyo.doc.late-document',
      );
      const built = OpenApiProvider.create('built').doc({ path: false, title: 'orders' }).attach();
      testMatch.like(built.document(), { info: { title: 'orders' } });
      assert.equal(OtherDocProvider.create().attach().path, '/infra/other.json');
    } finally {
      await lifecycle.stop();
    }
    provider.$testClear('api-doc');
    assert.equal(OpenApiProvider.create().attach().path, '/infra/openapi.json');
  });

  test('[doc-t250] nothing is refused where the documents are not served; a host by hand refuses from its serve to its stop, and a test reset ends the refusal', async () => {
    load('production');
    MemoryHttpProvider.create().attach();
    const lifecycle = testTool.lifecycle(HOSTS);
    await lifecycle.start();
    try {
      // Not served here (API_DOC_IS_SERVED), attached in time or not: nothing is lost.
      assert.equal(OpenApiProvider.create().attach().path, '/infra/openapi.json');
    } finally {
      await lifecycle.stop();
    }
    provider.$testClear('api-doc');
    config.$testReset();

    load('development');
    const host = new OpenApiHost();
    host.serve();
    assert.equal(
      testTool.codeOf(() => OpenApiProvider.create().attach()),
      'leyyo.doc.late-document',
    );
    host.stop();
    provider.$testClear('api-doc');
    assert.equal(OpenApiProvider.create().attach().path, '/infra/openapi.json');
    provider.$testClear('api-doc');

    // Attached in time, the host adds its route and refuses the next one.
    OpenApiProvider.create().attach();
    host.serve();
    assert.equal(
      testTool.codeOf(() =>
        OpenApiProvider.create('second').doc({ path: '/second.json' }).attach(),
      ),
      'leyyo.doc.late-document',
    );
    await testResets.$testRun();
    provider.$testClear('api-doc');
    assert.equal(OpenApiProvider.create().attach().path, '/infra/openapi.json');
  });
});

import { afterEach, describe, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import { packageGuard, provider, type DeveloperError, type Lifecycle } from '@leyyo/core';
import { testTool } from '@leyyo/core/testing';
import { AsyncApiHost, AsyncApiProvider } from '@leyyo/doc-asyncapi';
import { ASYNCAPI_UI_DEFAULT_PATH, asyncApiUi, AsyncApiUiHost } from '@leyyo/doc-asyncapi-ui';
import { httpServer, HttpServerHost, MemoryHttpProvider } from '@leyyo/server';
import { startLifecycle } from '../../../test/support.ts';

afterEach(() => {
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
  asyncApiUi.$testReset();
});

/** Starts the server with the hosts of the documents and of the page. */
const start = (): Promise<Lifecycle> =>
  startLifecycle([HttpServerHost, AsyncApiHost, AsyncApiUiHost]);

describe('[1.1] page', () => {
  test('[1.1.1] serves the page at /infra/asyncapi, pointing at the document, with its files', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    AsyncApiProvider.create().attach();
    await start();
    assert.equal(ASYNCAPI_UI_DEFAULT_PATH, '/infra/asyncapi');
    const page = await memory.inject({ method: 'GET', path: '/orders-api/infra/asyncapi' });
    assert.equal(page.status, 200);
    assert.ok(page.contentType?.includes('text/html'));
    const html = String(page.body);
    assert.ok(html.includes('/orders-api/infra/asyncapi/asyncapi.js'));
    assert.ok(html.includes('/orders-api/infra/asyncapi/init.js'));
    assert.doesNotMatch(html, /<script>[^<]/);
    const init = await memory.inject({
      method: 'GET',
      path: '/orders-api/infra/asyncapi/init.js',
    });
    assert.ok(String(init.body).includes('"url":"/orders-api/infra/asyncapi.json"'));
    for (const file of ['asyncapi.js', 'asyncapi.css']) {
      const reply = await memory.inject({
        method: 'GET',
        path: `/orders-api/infra/asyncapi/${file}`,
      });
      assert.equal(reply.status, 200, file);
    }
  });

  test('[1.1.2] several documents get a picker; the page may move', async () => {
    const memory = MemoryHttpProvider.create().http({}).attach();
    AsyncApiProvider.create().doc({ title: 'events' }).attach();
    AsyncApiProvider.create('admin')
      .doc({ title: 'admin', path: '/infra/admin-events.json' })
      .attach();
    asyncApiUi.configure({ path: '/events' });
    await start();
    const init = String((await memory.inject({ method: 'GET', path: '/events/init.js' })).body);
    assert.ok(
      init.includes(
        '[{"url":"/infra/asyncapi.json","name":"events"},{"url":"/infra/admin-events.json","name":"admin"}]',
      ),
    );
  });

  test('[1.1.3] without a served document, a server or a valid path it is a developer error', () => {
    const host = new AsyncApiUiHost();
    assert.equal(
      testTool.codeOf(() => {
        host.serve();
      }),
      'leyyo.doc.no-server',
    );
    MemoryHttpProvider.create().http({}).attach();
    AsyncApiProvider.create().doc({ path: false }).attach();
    assert.equal(
      testTool.codeOf(() => {
        host.serve();
      }),
      'leyyo.doc.asyncapi-ui.no-document',
    );
    assert.equal(
      testTool.codeOf(() => {
        asyncApiUi.configure({ path: 'events' });
      }),
      'leyyo.doc.invalid-path',
    );
  });
});

describe('[1.2] package', () => {
  test('[1.2.1] registers itself once per process', async () => {
    assert.equal(packageGuard.has('@leyyo/doc-asyncapi-ui'), true);
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    const error = await testTool.rejectionOf(import('@leyyo/doc-asyncapi-ui'));
    assert.equal((error as DeveloperError).code, 'leyyo.core.package.duplicate');
  });
});

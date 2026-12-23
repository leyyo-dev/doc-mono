import fs from 'node:fs';
import { afterEach, describe, test, vi } from 'vitest';
import { apiDocAttachWatch, apiDocServing } from '@leyyo/doc';
import { strict as assert } from 'node:assert';
import { packageGuard, provider, type DeveloperError, type Lifecycle } from '@leyyo/core';
import { testTool } from '@leyyo/core/testing';
import { AsyncApiHost, AsyncApiProvider } from '@leyyo/doc-asyncapi';
import { ASYNCAPI_UI_DEFAULT_PATH, asyncApiUi, AsyncApiUiHost } from '@leyyo/doc-asyncapi-ui';
import { httpServer, HttpServerHost, MemoryHttpProvider } from '@leyyo/server';
import { startLifecycle } from '../../../test/support.ts';

afterEach(() => {
  apiDocAttachWatch.$testReset();
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
  asyncApiUi.$testReset();
});

/** Starts the server with the hosts of the documents and of the page. */
const start = (): Promise<Lifecycle> =>
  startLifecycle([HttpServerHost, AsyncApiHost, AsyncApiUiHost]);

describe('page', () => {
  test('[doc-t23] serves the page at /infra/asyncapi, pointing at the document, with its files', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    const doc = AsyncApiProvider.create().attach();
    await start();
    assert.equal(ASYNCAPI_UI_DEFAULT_PATH, '/infra/asyncapi');
    // The document names its page, context path included (doc-150).
    assert.deepEqual(doc.pages, ['/orders-api/infra/asyncapi']);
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

  test('[doc-t244] leyyo.bundleFiles of the package names the files the page loads, for a bundle', async () => {
    const json = JSON.parse(
      fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { leyyo?: { bundleFiles?: Record<string, string[]> } };
    const listed = json.leyyo?.bundleFiles?.['@asyncapi/react-component'] ?? [];
    const memory = MemoryHttpProvider.create().http({}).attach();
    AsyncApiProvider.create().attach();
    await start();
    const html = String((await memory.inject({ method: 'GET', path: '/infra/asyncapi' })).body);
    const loaded = [...html.matchAll(/\b(?:src|href)="\/infra\/asyncapi\/([^"]*)"/g)]
      .map((m) => m[1] ?? '')
      .filter((f) => f !== 'init.js');
    // The page publishes the files under its own names, so only their number is compared.
    assert.equal(listed.length, loaded.length);
    for (const file of listed) {
      const location = apiDocServing.installedFile(
        '@asyncapi/react-component',
        new URL('../src/asyncapi-ui.ts', import.meta.url).href,
        file,
      );
      assert.equal(fs.existsSync(location), true, file);
    }
  });

  test('[doc-t171] the page and its start script load nothing from another host (never a CDN)', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    AsyncApiProvider.create().attach();
    await start();
    const html = String(
      (await memory.inject({ method: 'GET', path: '/orders-api/infra/asyncapi' })).body,
    );
    const links = [...html.matchAll(/\b(?:src|href)="([^"]*)"/g)].map((m) => m[1] ?? '');
    assert.ok(links.length > 0);
    assert.ok(
      links.every((l) => l.startsWith('/orders-api/infra/asyncapi/')),
      links.join(', '),
    );
    const init = await memory.inject({ method: 'GET', path: '/orders-api/infra/asyncapi/init.js' });
    assert.doesNotMatch(String(init.body), /(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}\//i);
  });

  test('[doc-t24] several documents get a picker; the page may move', async () => {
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

  test('[doc-t25] without a served document, a server or a valid path it is a developer error', () => {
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

describe('package', () => {
  test('[doc-t26] registers itself once per process', async () => {
    assert.equal(packageGuard.has('@leyyo/doc-asyncapi-ui'), true);
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    const error = await testTool.rejectionOf(import('@leyyo/doc-asyncapi-ui'));
    assert.equal((error as DeveloperError).code, 'leyyo.core.package.duplicate');
  });
});

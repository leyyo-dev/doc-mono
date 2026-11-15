import { afterEach, describe, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import type { DeveloperError } from '@leyyo/core';
import { Injectable, OnBootstrap, packageGuard, provider, type Lifecycle } from '@leyyo/core';
import { testTool } from '@leyyo/core/testing';
import { OpenApiHost, OpenApiProvider } from '@leyyo/doc-openapi';
import { SWAGGER_UI_DEFAULT_PATH, swaggerUi, SwaggerUiHost } from '@leyyo/doc-swagger-ui';
import { httpServer, HttpServerHost, MemoryHttpProvider } from '@leyyo/server';
import { startLifecycle } from '../../../test/support.ts';

afterEach(() => {
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
  swaggerUi.$testReset();
});

/** Starts the server with the hosts of the documents and of the page. */
const start = (): Promise<Lifecycle> =>
  startLifecycle([HttpServerHost, OpenApiHost, SwaggerUiHost]);

describe('[1.1] page', () => {
  test('[1.1.1] serves the page at /infra/openapi, pointing at the document, with its files', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    OpenApiProvider.create().attach();
    await start();
    assert.equal(SWAGGER_UI_DEFAULT_PATH, '/infra/openapi');
    const page = await memory.inject({ method: 'GET', path: '/orders-api/infra/openapi' });
    assert.equal(page.status, 200);
    assert.ok(page.contentType?.includes('text/html'));
    const html = String(page.body);
    assert.ok(html.includes('/orders-api/infra/openapi/swagger-ui-bundle.js'));
    assert.ok(html.includes('/orders-api/infra/openapi/init.js'));
    // No inline script: a Content-Security-Policy of 'self' lets it run.
    assert.doesNotMatch(html, /<script>[^<]/);
    const init = await memory.inject({
      method: 'GET',
      path: '/orders-api/infra/openapi/init.js',
    });
    assert.ok(String(init.body).includes('"url":"/orders-api/infra/openapi.json"'));
    for (const file of ['swagger-ui.css', 'swagger-ui-bundle.js', 'favicon-32x32.png']) {
      const reply = await memory.inject({
        method: 'GET',
        path: `/orders-api/infra/openapi/${file}`,
      });
      assert.equal(reply.status, 200, file);
    }
    const doc = await memory.inject({ method: 'GET', path: '/orders-api/infra/openapi.json' });
    assert.equal(doc.status, 200);
  });

  test('[1.1.2] several documents get a picker; the page may move', async () => {
    const memory = MemoryHttpProvider.create().http({}).attach();
    OpenApiProvider.create().doc({ title: 'public' }).attach();
    OpenApiProvider.create('admin').doc({ title: 'admin', path: '/infra/admin.json' }).attach();
    OpenApiProvider.create('built').doc({ path: false }).attach();
    swaggerUi.configure({ path: '/docs' });
    await start();
    const init = String((await memory.inject({ method: 'GET', path: '/docs/init.js' })).body);
    assert.ok(
      init.includes(
        '"urls":[{"url":"/infra/openapi.json","name":"public"},{"url":"/infra/admin.json","name":"admin"}]',
      ),
    );
    assert.equal((await memory.inject({ method: 'GET', path: '/infra/openapi' })).status, 404);
  });

  test('[1.1.3] without a served document, a server or a valid path it is a developer error', () => {
    const host = new SwaggerUiHost();
    assert.equal(
      testTool.codeOf(() => {
        host.serve();
      }),
      'leyyo.doc.no-server',
    );
    MemoryHttpProvider.create().http({}).attach();
    OpenApiProvider.create().doc({ path: false }).attach();
    assert.equal(
      testTool.codeOf(() => {
        host.serve();
      }),
      'leyyo.doc.swagger-ui.no-document',
    );
    assert.equal(
      testTool.codeOf(() => {
        swaggerUi.configure({ path: 'docs' });
      }),
      'leyyo.doc.invalid-path',
    );
  });

  test('[1.1.4] an application that attaches the server and the document at bootstrap is served', async () => {
    let memory: MemoryHttpProvider | undefined;
    @Injectable()
    class AppSetup {
      @OnBootstrap() attach(): void {
        memory = MemoryHttpProvider.create().http({}).attach();
        OpenApiProvider.create().attach();
      }
    }
    await startLifecycle([HttpServerHost, SwaggerUiHost, OpenApiHost, AppSetup]);
    const page = await memory?.inject({ method: 'GET', path: '/infra/openapi' });
    assert.equal(page?.status, 200);
    const doc = await memory?.inject({ method: 'GET', path: '/infra/openapi.json' });
    assert.equal(doc?.status, 200);
  });
});

describe('[1.2] package', () => {
  test('[1.2.1] registers itself once per process', async () => {
    assert.equal(packageGuard.has('@leyyo/doc-swagger-ui'), true);
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    const error = await testTool.rejectionOf(import('@leyyo/doc-swagger-ui'));
    assert.equal((error as DeveloperError).code, 'leyyo.core.package.duplicate');
  });
});

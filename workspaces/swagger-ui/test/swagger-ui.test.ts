import fs from 'node:fs';
import { afterEach, describe, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import type { DeveloperError } from '@leyyo/core';
import {
  CALL_REQUEST,
  config,
  defineCheck,
  ForbiddenError,
  Injectable,
  OnBootstrap,
  packageGuard,
  pipeline,
  provider,
  type Lifecycle,
} from '@leyyo/core';
import { apiDocAttachWatch, apiDocServing } from '@leyyo/doc';
import { testMatch, testTool } from '@leyyo/core/testing';
import { OpenApiHost, OpenApiProvider } from '@leyyo/doc-openapi';
import { SWAGGER_UI_DEFAULT_PATH, swaggerUi, SwaggerUiHost } from '@leyyo/doc-swagger-ui';
import { httpServer, HttpServerHost, MemoryHttpProvider } from '@leyyo/server';
import { startLifecycle } from '../../../test/support.ts';

afterEach(() => {
  apiDocAttachWatch.$testReset();
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
  swaggerUi.$testReset();
});

/** An application check of every HTTP call: only callers of the internal network. */
const internalDef = defineCheck({
  fqn: 'com.test.swagger.Internal',
  contexts: ['http'],
  tags: ['security'],
  failure: ForbiddenError,
});
internalDef.setCallback((ctx) => ctx.find(CALL_REQUEST)?.headers['x-internal'] === 'yes');

/** Starts the server with the hosts of the documents and of the page. */
const start = (): Promise<Lifecycle> =>
  startLifecycle([HttpServerHost, OpenApiHost, SwaggerUiHost]);

describe('page', () => {
  test('[doc-t104] serves the page at /infra/openapi, pointing at the document, with its files', async () => {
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

  test('[doc-t243] leyyo.bundleFiles of the package names the files the page loads, for a bundle', async () => {
    const json = JSON.parse(
      fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as { leyyo?: { bundleFiles?: Record<string, string[]> } };
    const listed = json.leyyo?.bundleFiles?.['swagger-ui-dist'] ?? [];
    const memory = MemoryHttpProvider.create().http({}).attach();
    OpenApiProvider.create().attach();
    await start();
    const html = String((await memory.inject({ method: 'GET', path: '/infra/openapi' })).body);
    const loaded = [...html.matchAll(/\b(?:src|href)="\/infra\/openapi\/([^"]*)"/g)]
      .map((m) => m[1] ?? '')
      .filter((f) => f !== 'init.js');
    assert.deepEqual([...listed].sort(), [...loaded].sort());
    for (const file of listed) {
      const reply = await memory.inject({ method: 'GET', path: `/infra/openapi/${file}` });
      assert.equal(reply.status, 200, file);
    }
  });

  test('[doc-t172] the page and its start script load nothing from another host (never a CDN)', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    OpenApiProvider.create().attach();
    await start();
    const html = String(
      (await memory.inject({ method: 'GET', path: '/orders-api/infra/openapi' })).body,
    );
    const links = [...html.matchAll(/\b(?:src|href)="([^"]*)"/g)].map((m) => m[1] ?? '');
    assert.ok(links.length > 0);
    assert.ok(
      links.every((l) => l.startsWith('/orders-api/infra/openapi/')),
      links.join(', '),
    );
    const init = await memory.inject({ method: 'GET', path: '/orders-api/infra/openapi/init.js' });
    assert.doesNotMatch(String(init.body), /(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}\//i);
  });

  test('[doc-t105] several documents get a picker; the page may move', async () => {
    const memory = MemoryHttpProvider.create().http({}).attach();
    const shown = OpenApiProvider.create().doc({ title: 'public' }).attach();
    OpenApiProvider.create('admin').doc({ title: 'admin', path: '/infra/admin.json' }).attach();
    const built = OpenApiProvider.create('built').doc({ path: false }).attach();
    swaggerUi.configure({ path: '/docs' });
    await start();
    // Each served document names its page, for the API catalog of @leyyo/app-web (doc-150).
    testMatch.same(shown.pages, ['/docs']);
    testMatch.same(built.pages, []);
    const init = String((await memory.inject({ method: 'GET', path: '/docs/init.js' })).body);
    assert.ok(
      init.includes(
        '"urls":[{"url":"/infra/openapi.json","name":"public"},{"url":"/infra/admin.json","name":"admin"}]',
      ),
    );
    assert.equal((await memory.inject({ method: 'GET', path: '/infra/openapi' })).status, 404);
  });

  test('[doc-t106] without a served document, a server or a valid path it is a developer error', () => {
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

  test('[doc-t107] an application that attaches the server and the document at bootstrap is served', async () => {
    let memory: MemoryHttpProvider | undefined;
    @Injectable()
    class AppSetup {
      @OnBootstrap()
      attach(): void {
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

  test("[doc-t108] the page and its files run the application's http middleware; off outside development", async () => {
    const memory = MemoryHttpProvider.create().http({}).attach();
    OpenApiProvider.create().attach();
    apiDocServing.$testReset();
    pipeline.use(internalDef);
    try {
      await start();
      for (const path of [
        '/infra/openapi',
        '/infra/openapi/init.js',
        '/infra/openapi/swagger-ui.css',
      ]) {
        assert.equal((await memory.inject({ method: 'GET', path })).status, 403, path);
        const reply = await memory.inject({
          method: 'GET',
          path,
          headers: { 'x-internal': 'yes' },
        });
        assert.equal(reply.status, 200, path);
      }
    } finally {
      pipeline.$testReset();
      apiDocServing.$testReset();
    }
    // Outside development nothing is served, so the page needs neither a server nor a document.
    httpServer.$testReset();
    provider.$testClear('http-server');
    provider.$testClear('api-doc');
    config.load({ sources: [testTool.source({ DEPLOY_ENV: 'production' })] });
    try {
      new SwaggerUiHost().serve();
      assert.equal(httpServer.routes.length, 0);
    } finally {
      config.$testReset();
    }
  });
});

describe('package', () => {
  test('[doc-t109] registers itself once per process', async () => {
    assert.equal(packageGuard.has('@leyyo/doc-swagger-ui'), true);
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    const error = await testTool.rejectionOf(import('@leyyo/doc-swagger-ui'));
    assert.equal((error as DeveloperError).code, 'leyyo.core.package.duplicate');
  });
});

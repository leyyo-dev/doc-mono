import { afterEach, describe, expect, it, vi } from 'vitest';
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
  it('[1.1.1] serves the page at /infra/openapi, pointing at the document, with its files', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    OpenApiProvider.create().attach();
    await start();
    expect(SWAGGER_UI_DEFAULT_PATH).toBe('/infra/openapi');
    const page = await memory.inject({ method: 'GET', path: '/orders-api/infra/openapi' });
    expect(page.status).toBe(200);
    expect(page.contentType).toContain('text/html');
    const html = String(page.body);
    expect(html).toContain('/orders-api/infra/openapi/swagger-ui-bundle.js');
    expect(html).toContain('/orders-api/infra/openapi/init.js');
    // No inline script: a Content-Security-Policy of 'self' lets it run.
    expect(html).not.toMatch(/<script>[^<]/);
    const init = await memory.inject({
      method: 'GET',
      path: '/orders-api/infra/openapi/init.js',
    });
    expect(String(init.body)).toContain('"url":"/orders-api/infra/openapi.json"');
    for (const file of ['swagger-ui.css', 'swagger-ui-bundle.js', 'favicon-32x32.png']) {
      const reply = await memory.inject({
        method: 'GET',
        path: `/orders-api/infra/openapi/${file}`,
      });
      expect(reply.status, file).toBe(200);
    }
    const doc = await memory.inject({ method: 'GET', path: '/orders-api/infra/openapi.json' });
    expect(doc.status).toBe(200);
  });

  it('[1.1.2] several documents get a picker; the page may move', async () => {
    const memory = MemoryHttpProvider.create().http({}).attach();
    OpenApiProvider.create().doc({ title: 'public' }).attach();
    OpenApiProvider.create('admin').doc({ title: 'admin', path: '/infra/admin.json' }).attach();
    OpenApiProvider.create('built').doc({ path: false }).attach();
    swaggerUi.configure({ path: '/docs' });
    await start();
    const init = String((await memory.inject({ method: 'GET', path: '/docs/init.js' })).body);
    expect(init).toContain(
      '"urls":[{"url":"/infra/openapi.json","name":"public"},{"url":"/infra/admin.json","name":"admin"}]',
    );
    expect((await memory.inject({ method: 'GET', path: '/infra/openapi' })).status).toBe(404);
  });

  it('[1.1.3] without a served document, a server or a valid path it is a developer error', () => {
    const host = new SwaggerUiHost();
    expect(
      testTool.codeOf(() => {
        host.serve();
      }),
    ).toBe('leyyo.doc.no-server');
    MemoryHttpProvider.create().http({}).attach();
    OpenApiProvider.create().doc({ path: false }).attach();
    expect(
      testTool.codeOf(() => {
        host.serve();
      }),
    ).toBe('leyyo.doc.swagger-ui.no-document');
    expect(
      testTool.codeOf(() => {
        swaggerUi.configure({ path: 'docs' });
      }),
    ).toBe('leyyo.doc.invalid-path');
  });

  it('[1.1.4] an application that attaches the server and the document at bootstrap is served', async () => {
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
    expect(page?.status).toBe(200);
    const doc = await memory?.inject({ method: 'GET', path: '/infra/openapi.json' });
    expect(doc?.status).toBe(200);
  });
});

describe('[1.2] package', () => {
  it('[1.2.1] registers itself once per process', async () => {
    expect(packageGuard.has('@leyyo/doc-swagger-ui')).toBe(true);
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    const error = await testTool.rejectionOf(import('@leyyo/doc-swagger-ui'));
    expect((error as DeveloperError).code).toBe('leyyo.core.package.duplicate');
  });
});

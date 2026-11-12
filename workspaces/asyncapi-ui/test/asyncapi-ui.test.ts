import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Container,
  DeveloperError,
  Lifecycle,
  packageGuard,
  provider,
  Registry,
} from '@leyyo/core';
import { AsyncApiHost, AsyncApiProvider } from '@leyyo/doc-asyncapi';
import { ASYNCAPI_UI_DEFAULT_PATH, asyncApiUi, AsyncApiUiHost } from '@leyyo/doc-asyncapi-ui';
import { httpServer, HttpServerHost, MemoryHttpProvider } from '@leyyo/server';

afterEach(() => {
  httpServer.$testReset();
  provider.$testClear('http-server');
  provider.$testClear('api-doc');
  provider.$testForgetPending();
  asyncApiUi.$testReset();
});

/** Starts the server with the hosts of the documents and of the page. */
async function start(): Promise<Lifecycle> {
  const lifecycle = new Lifecycle({
    container: new Container({ classes: [HttpServerHost, AsyncApiHost, AsyncApiUiHost] }),
    registry: new Registry(),
  });
  await lifecycle.start();
  return lifecycle;
}

const codeOf = (call: () => unknown): string | undefined => {
  try {
    call();
  } catch (e) {
    return e instanceof DeveloperError ? e.code : String(e);
  }
  return undefined;
};

describe('[1.1] page', () => {
  it('[1.1.1] serves the page at /infra/asyncapi, pointing at the document, with its files', async () => {
    const memory = MemoryHttpProvider.create().http({ contextPath: 'orders-api' }).attach();
    AsyncApiProvider.create().attach();
    const lifecycle = await start();
    try {
      expect(ASYNCAPI_UI_DEFAULT_PATH).toBe('/infra/asyncapi');
      const page = await memory.inject({ method: 'GET', path: '/orders-api/infra/asyncapi' });
      expect(page.status).toBe(200);
      expect(page.contentType).toContain('text/html');
      const html = String(page.body);
      expect(html).toContain('/orders-api/infra/asyncapi/asyncapi.js');
      expect(html).toContain('/orders-api/infra/asyncapi/init.js');
      expect(html).not.toMatch(/<script>[^<]/);
      const init = await memory.inject({
        method: 'GET',
        path: '/orders-api/infra/asyncapi/init.js',
      });
      expect(String(init.body)).toContain('"url":"/orders-api/infra/asyncapi.json"');
      for (const file of ['asyncapi.js', 'asyncapi.css']) {
        const reply = await memory.inject({
          method: 'GET',
          path: `/orders-api/infra/asyncapi/${file}`,
        });
        expect(reply.status, file).toBe(200);
      }
    } finally {
      await lifecycle.stop();
    }
  });

  it('[1.1.2] several documents get a picker; the page may move', async () => {
    const memory = MemoryHttpProvider.create().http({}).attach();
    AsyncApiProvider.create().doc({ title: 'events' }).attach();
    AsyncApiProvider.create('admin')
      .doc({ title: 'admin', path: '/infra/admin-events.json' })
      .attach();
    asyncApiUi.configure({ path: '/events' });
    const lifecycle = await start();
    try {
      const init = String((await memory.inject({ method: 'GET', path: '/events/init.js' })).body);
      expect(init).toContain(
        '[{"url":"/infra/asyncapi.json","name":"events"},{"url":"/infra/admin-events.json","name":"admin"}]',
      );
    } finally {
      await lifecycle.stop();
    }
  });

  it('[1.1.3] without a served document, a server or a valid path it is a developer error', () => {
    const host = new AsyncApiUiHost();
    expect(
      codeOf(() => {
        host.serve();
      }),
    ).toBe('leyyo.doc.no-server');
    MemoryHttpProvider.create().http({}).attach();
    AsyncApiProvider.create().doc({ path: false }).attach();
    expect(
      codeOf(() => {
        host.serve();
      }),
    ).toBe('leyyo.doc.asyncapi-ui.no-document');
    expect(
      codeOf(() => {
        asyncApiUi.configure({ path: 'events' });
      }),
    ).toBe('leyyo.doc.invalid-path');
  });
});

describe('[1.2] package', () => {
  it('[1.2.1] registers itself once per process', async () => {
    expect(packageGuard.has('@leyyo/doc-asyncapi-ui')).toBe(true);
    vi.resetModules();
    packageGuard.$testReset('@leyyo/core');
    const error = await import('@leyyo/doc-asyncapi-ui').then(
      () => undefined,
      (e: unknown) => e,
    );
    expect((error as DeveloperError).code).toBe('leyyo.core.package.duplicate');
  });
});

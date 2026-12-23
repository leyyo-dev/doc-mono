<!-- prettier-ignore-start -->
<!-- banner:start -->
```text
       ░██
       ░██
 ░████████ ░███████  ░███████
░██    ░██░██    ░██░██    ░██
░██    ░██░██    ░██░██
░██   ░███░██    ░██░██    ░██
 ░█████░██ ░███████  ░███████

 ░███████░██    ░██    ░██░██████  ░████████ ░████████ ░███████ ░██░████
░██      ░██    ░██    ░██     ░██░██    ░██░██    ░██░██    ░██░███
 ░███████ ░██  ░████  ░██ ░███████░██    ░██░██    ░██░█████████░██
       ░██ ░██░██ ░██░██ ░██   ░██░██   ░███░██   ░███░██       ░██
 ░███████   ░███   ░███   ░█████░██░█████░██ ░█████░██ ░███████ ░██
                                         ░██       ░██
                                   ░███████  ░███████

          ░██

░██    ░██░██
░██    ░██░██
░██    ░██░██
░██   ░███░██
 ░█████░██░██
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 doc
🟩 openapi
🟩 swagger
🟩 swagger-ui
🟩 experimental

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

Stability: experimental, no stability promise yet.

# @leyyo/doc-swagger-ui

Swagger UI for the OpenAPI documents of `@leyyo/doc-openapi`: the page and its files, served by
the HTTP server next to the documents, from the npm package `swagger-ui-dist` (never a CDN; some
networks block them; doc-t172).

On a runtime without a file system the files come from the bundle: the package names them in
`leyyo.bundleFiles` of its package.json, so `leyyo-build assets <file> --module` of the application
includes them (doc-t243).

```bash
npm install @leyyo/doc-swagger-ui @leyyo/doc-openapi @leyyo/doc @leyyo/common-http @leyyo/server @leyyo/core
```

```ts
import { OpenApiHost, OpenApiProvider } from '@leyyo/doc-openapi';
import { SwaggerUiHost } from '@leyyo/doc-swagger-ui';
import { HttpServerHost } from '@leyyo/server';

OpenApiProvider.create().attach(); // served at /infra/openapi.json
// In the container: HttpServerHost, OpenApiHost, SwaggerUiHost.
```

- The page is at `/infra/openapi` below the context path (`SWAGGER_UI_DEFAULT_PATH`), its files
  below it (`/infra/openapi/swagger-ui.css`, ...); `swaggerUi.configure({ path: '/docs' })` moves
  it before the start.
- It shows every served OpenAPI document: one by its path, several with a picker (by their
  titles). A document with `path: false` is only built and not shown.
- Each document it shows names the page in its `pages`; `@leyyo/app-web` lists them in the API
  catalog (`service-doc`) and in `llms.txt` (doc-150).
- Its settings are a file of their own (`/infra/openapi/init.js`), so the page has no inline
  script or style of its own and a Content-Security-Policy of `'self'` lets it run.
- Like the documents, it is served only when `API_DOC_IS_SERVED` of `@leyyo/doc` is on (by
  default only on a developer machine or in `development`; otherwise the host adds nothing and
  needs neither a server nor a document), and every request of the page and its files runs the
  application's `http` middleware like a controller's route. The rule in front of the service
  may still close all of `/infra`.
- `SwaggerUiHost` without an HTTP server is the developer error `leyyo.doc.no-server`; without a
  served document `leyyo.doc.swagger-ui.no-document`; a path that is not one
  `leyyo.doc.invalid-path`.

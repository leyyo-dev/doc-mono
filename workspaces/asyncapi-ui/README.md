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

                                                                     ░██

 ░██████  ░███████ ░██    ░██░████████  ░███████  ░██████  ░████████ ░██
      ░██░██       ░██    ░██░██    ░██░██    ░██      ░██ ░██    ░██░██
 ░███████ ░███████ ░██    ░██░██    ░██░██        ░███████ ░██    ░██░██
░██   ░██       ░██░██   ░███░██    ░██░██    ░██░██   ░██ ░███   ░██░██
 ░█████░██░███████  ░█████░██░██    ░██ ░███████  ░█████░██░██░█████ ░██
                          ░██                              ░██
                    ░███████                               ░██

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
🟩 asyncapi
🟩 events
🟩 experimental

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

Stability: experimental, no stability promise yet.

# @leyyo/doc-asyncapi-ui

The AsyncAPI viewer for the AsyncAPI documents of `@leyyo/doc-asyncapi`: the page and its files,
served by the HTTP server next to the documents, from the standalone bundle of the npm package
`@asyncapi/react-component` (it needs no React of the application; never a CDN, some networks
block them; doc-t171).

On a runtime without a file system the files come from the bundle: the package names them in
`leyyo.bundleFiles` of its package.json, so `leyyo-build assets <file> --module` of the application
includes them (doc-t244).

```bash
npm install @leyyo/doc-asyncapi-ui @leyyo/doc-asyncapi @leyyo/doc @leyyo/common-http @leyyo/server @leyyo/core
```

```ts
import { AsyncApiHost, AsyncApiProvider } from '@leyyo/doc-asyncapi';
import { AsyncApiUiHost } from '@leyyo/doc-asyncapi-ui';

AsyncApiProvider.create().attach(); // served at /infra/asyncapi.json
// In the container: HttpServerHost, AsyncApiHost, AsyncApiUiHost.
```

- The page is at `/infra/asyncapi` below the context path (`ASYNCAPI_UI_DEFAULT_PATH`), its
  files below it (`/infra/asyncapi/asyncapi.js`, `asyncapi.css`);
  `asyncApiUi.configure({ path: '/events' })` moves it before the start.
- It shows every served AsyncAPI document: one, or several with a picker (by their titles).
- Each document it shows names the page in its `pages`; `@leyyo/app-web` lists them in the API
  catalog (`service-doc`) and in `llms.txt` (doc-150).
- Its settings are a file of their own (`/infra/asyncapi/init.js`), so the page has no inline
  script of its own.
- Like the documents, it is served only when `API_DOC_IS_SERVED` of `@leyyo/doc` is on (by
  default only on a developer machine or in `development`; otherwise the host adds nothing and
  needs neither a server nor a document), and every request of the page and its files runs the
  application's `http` middleware like a controller's route. The rule in front of the service
  may still close all of `/infra`.
- `AsyncApiUiHost` without an HTTP server is the developer error `leyyo.doc.no-server`; without a
  served document `leyyo.doc.asyncapi-ui.no-document`; a path that is not one
  `leyyo.doc.invalid-path`.

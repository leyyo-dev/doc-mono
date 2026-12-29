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

░█████████████  ░███████ ░████████  ░███████
░██   ░██   ░██░██    ░██░██    ░██░██    ░██
░██   ░██   ░██░██    ░██░██    ░██░██    ░██
░██   ░██   ░██░██    ░██░██    ░██░██    ░██
░██   ░██   ░██ ░███████ ░██    ░██ ░███████
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

_Providers that generate API documentation and schemas from types and DTOs._

🟩 leyyo
🟩 monorepo

🟦 typescript

🟥 x-monorepo

# @leyyo/doc-mono

The API documents of the Leyyo platform for Node.js: the `api-doc` area, the JSON Schema of types
and DTOs (`@leyyo/doc`) and the providers that write a document of a format. The core
(`@leyyo/core`) and the HTTP contract (`@leyyo/common-http`) live in leyyo/common-mono, the HTTP
server (`@leyyo/server`) in leyyo/server-mono; all are installed from the registry. Each workspace versions on its own.

| Workspace                                                                             | Package                                                                          | What it is                                                                                                                                   |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| [base](https://github.com/leyyo-dev/doc-mono/tree/main/workspaces/base)               | [`@leyyo/doc`](https://www.npmjs.com/package/@leyyo/doc)                         | the `api-doc` area, the doc decorators, JSON Schema (`x-be-component`)                                                                       |
| [openapi](https://github.com/leyyo-dev/doc-mono/tree/main/workspaces/openapi)         | [`@leyyo/doc-openapi`](https://www.npmjs.com/package/@leyyo/doc-openapi)         | the OpenAPI 3.1 document of the HTTP routes (`x-be-component`)                                                                               |
| [swagger-ui](https://github.com/leyyo-dev/doc-mono/tree/main/workspaces/swagger-ui)   | [`@leyyo/doc-swagger-ui`](https://www.npmjs.com/package/@leyyo/doc-swagger-ui)   | Swagger UI of the served OpenAPI documents (`x-be-component`)                                                                                |
| [asyncapi](https://github.com/leyyo-dev/doc-mono/tree/main/workspaces/asyncapi)       | [`@leyyo/doc-asyncapi`](https://www.npmjs.com/package/@leyyo/doc-asyncapi)       | the AsyncAPI 3.0 document of the event contracts (`x-be-component`)                                                                          |
| [asyncapi-ui](https://github.com/leyyo-dev/doc-mono/tree/main/workspaces/asyncapi-ui) | [`@leyyo/doc-asyncapi-ui`](https://www.npmjs.com/package/@leyyo/doc-asyncapi-ui) | the AsyncAPI viewer of the served AsyncAPI documents (`x-be-component`)                                                                      |
| [types](https://github.com/leyyo-dev/doc-mono/tree/main/workspaces/types)             | [`@leyyo/doc-types`](https://www.npmjs.com/package/@leyyo/doc-types)             | Types of the Leyyo API documents, for Node.js and front ends alike: the x-leyyo keyword of JSON Schema, the widgets and the layouts of forms |

**Breaking (security default):** the documents and the viewers are served only on a developer
machine or in `development` unless `API_DOC_IS_SERVED=true`, and every request of them runs the
application's `http` middleware (see "Serving" in `workspaces/base/README.md`).

## Commands

| Command             | What it does                                      |
| ------------------- | ------------------------------------------------- |
| `npm run check`     | typecheck, lint, format check, knip and the tests |
| `npm run build`     | builds every workspace into its `dist/`           |
| `npm test`          | runs the tests of every workspace                 |
| `npm run test:dist` | runs the tests against the built `dist/` output   |
| `npm run fix`       | formats and fixes lint problems                   |

Versions, commits, publishing and the README banners come from the global leyyo CLI
(`npm i -g @leyyo/cli-runner`): `leyyo bump` raises the version of every workspace,
`leyyo commit "<message>"` commits, `leyyo publish` publishes every workspace that is not in the
registry yet, `leyyo banner` writes the banners. The pre-commit hook runs `leyyo guard`.

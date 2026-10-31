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

🟩 leyyo
🟩 monorepo

🟦 typescript

🟥 x-monorepo

# @leyyo/doc-mono

The API documents of the Leyyo platform for Node.js: the `api-doc` area, the JSON Schema of types
and DTOs (`@leyyo/doc`) and the providers that write a document of a format. The core
(`@leyyo/core`) and the HTTP contract (`@leyyo/common-http`) live in leyyo/common-mono, the HTTP
server (`@leyyo/server`) in leyyo/server-mono; all are installed from the registry. All workspaces share one version.

| Workspace | Folder               | Package              | What it is                                                             |
| --------- | -------------------- | -------------------- | ---------------------------------------------------------------------- |
| base      | `workspaces/base`    | `@leyyo/doc`         | the `api-doc` area, the doc decorators, JSON Schema (`x-be-component`) |
| openapi   | `workspaces/openapi` | `@leyyo/doc-openapi` | the OpenAPI 3.1 document of the HTTP routes (`x-be-component`)         |

## Commands

| Command                     | What it does                                              |
| --------------------------- | --------------------------------------------------------- |
| `npm run check`             | typecheck, lint, format check, knip and the tests         |
| `npm run build`             | builds every workspace into its `dist/`                   |
| `npm test`                  | runs the tests of every workspace                         |
| `npm run test:dist`         | runs the tests against the built `dist/` output           |
| `npm run fix`               | formats and fixes lint problems                           |
| `npm run version:bump`      | raises the version of every workspace (the last number)   |
| `npm run publish:verdaccio` | publishes every workspace that is not in the registry yet |

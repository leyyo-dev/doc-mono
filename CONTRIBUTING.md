# Contributing

Leyyo monorepo of the API documents (the leyyo `prv` and `mon` rules). The base package of the
`api-doc` area, `@leyyo/doc` (the area, the doc decorators and the JSON Schema of types and
DTOs), lives in `workspaces/base`; every provider lives in `workspaces/{role}` and is published as
`@leyyo/doc-{role}` (`workspaces/openapi` is `@leyyo/doc-openapi`). The root `workspaces` field
lists them in build order. Versions, commits and publishing go through the global leyyo CLI
(`@leyyo/cli-runner`).

## Dependencies

- `@leyyo/core` and `@leyyo/common-http` come from the registry (leyyo/common-mono publishes
  them), `@leyyo/server` too (leyyo/server-mono). Routes, field sources and lists come from
  `@leyyo/common-http`; only controllers and the server provider from `@leyyo/server`. They and `@leyyo/doc` are peer dependencies of every provider, and dev
  dependencies for its own tests; `@leyyo/doc` is linked from `workspaces/base` (`"*"`).
- Inside this repository packages resolve to their source through the `@leyyo/doc-mono`
  condition (tsconfig `customConditions`, Vitest `resolve.conditions`), in builds to `dist/`.
  Every Leyyo monorepo has its own condition, so packages of another one resolve to their `dist/`.

## Code

The code rules of leyyo/common-mono's `CONTRIBUTING.md` apply here as they are: English, JSDoc on
every export, `.ts` extensions in relative imports, `import type`, full strictness, no `any`,
standard TC39 decorators, `@leyyo/core` imported first.

- "Define once": the schema comes from what runs (`@Field`, validators, `@Pii`, `@Exclude`); the
  doc decorators (`@Summary`, `@Description`, `@Example`, `@Deprecated`, `@Tag`, category `doc`)
  only add what types cannot say and never change what runs.
- `@Deprecated` of `@leyyo/core` on a handler method or its controller class (the method's wins,
  as on the server) also makes the OpenAPI operation `deprecated: true`; with days, every answer
  of it describes the headers the server sends (`deprecations.toHeaders`: `Deprecation`, `Sunset`,
  `Link`), each with its value as the example (common-230, decided 2026-11-28).
- A merged versioned operation (`mergeVersions`) is `deprecated: true` only when every version
  is; otherwise `x-leyyo.versions` marks the deprecated versions and the description names them.
  An answer's headers are per status, not per media type, so a deprecation header that only some
  versions send says so in its description (`; sent by version 1 only`) and gives each version's
  value in `examples` (doc-152, 2026-11-28).
- `@Deprecated` of `@leyyo/doc` is deprecated by core's (`leyyo.doc.Deprecated`, since 2.0.17,
  removed in 3.0): it still marks what it decorates and warns once per process (doc-152).
- Deprecated values of a literal or an enum (`defineLiteral(..., { deprecated })`) are listed
  next to its `enum` in `x-leyyo.deprecatedValues` (`{ value, since, removeIn, use? }`) and in a line of
  its description; JSON Schema has no `deprecated` for one value. Samples never pick them
  (common-230).
- Leyyo writes one custom keyword only, `x-leyyo`, an open object with camelCase properties
  (`LEYYO_KEYWORD`), in JSON Schema, OpenAPI and AsyncAPI; never a keyword of its own per fact
  (`x-leyyo-rules`, `x-deprecated-values`). Every package that adds to it merges through
  `leyyoKeyword.add` (or writes `{ 'x-leyyo': { ... } }` as a rule part, which `SchemaBuilder`
  merges), so no package replaces another's properties (doc-174, decided 2026-12-10).
- `@Widget` (category `doc`) says how a form shows a field (`{ type, options, section, hint,
info }`) or a DTO (`{ form: { sections, sectionList } }`); written as `x-leyyo.widget`
  (doc-174).
- Every package registers itself with `packageGuard` in `src/leyyo/guard.ts`, the first import of its
  `index.ts`.
- The serving parts the providers and the viewers share (the path rule, the route of a document,
  the routes of a viewer) are `apiDocServing` of `@leyyo/doc` (`@internal`); it builds routes and
  never needs `@leyyo/server`, which the caller hands them to.
- A document attached after its host added the routes (record-39) is refused, not served late:
  `onAttach` of the area tells `apiDocAttachWatch` of `@leyyo/doc` (`@internal`), which the host
  of a format watches from its `serve` to its `stop` (`@OnShutdown`) and where it throws
  `apiDocAttachWatch.late(doc, host)` for a document of its format with a path (`docs/design.md`,
  2026-12-23). A new host of a format does the same; a viewer needs nothing. A test that calls a
  host by hand ends the watch (`apiDocAttachWatch.$testReset()`, or `testResets.$testRun()`).
- The served OpenAPI document is built at its first request after `httpServer.loadLazy()`, so the
  lazy controllers (`@Lazy() @Controller`) are loaded and described (`OpenApiHost._controllersOf`
  adds the loaded ones, whose classes no container was given). A load that fails leaves its
  controller out (logged by the server) and the build is partial (`ApiDocBuild.isPartial`): it
  answers that request only and the next request builds again. `document()` itself, the hub area
  and the CLI stay synchronous and see only the classes loaded by then.

- The design and its decisions are in `docs/design.md` (the samples of the documents), the later
  phases in `docs/todo.md` of leyyo/common-mono.

## Tests

- Vitest; tests live in each package's `test/` folder as `*.test.ts`, named by their id
  (`[doc-t12] ...`, numbers from `commands/next-id.cjs` of leyyo/common-mono).
- `describe`/`test` are imported from `vitest` (never `it`); assertions use `node:assert`
  (`import { strict as assert } from 'node:assert'`), and `testMatch` of `@leyyo/core/testing`
  where it has no form (`same`, `like`, `error`, `anyOf`, `text`, `someOf`). Never Vitest's
  `expect`; ESLint asks for `test` and for an assertion in every test.
- `startLifecycle`, which stops the lifecycle when the test finishes, lives in the root's
  `test/support.ts`; the common helpers come from the registry: `testTool` of `@leyyo/core/testing`
  (`codeOf`, `rejectionOf`, config sources, `lifecycle`) and `vitestKit.tempFolder` of
  `@leyyo/test/vitest`.
- Test runs are quiet: console output shows only for failing tests, and test workers write
  nothing to stdout (`vitest.setup.ts`).
- Each test file runs in a temp folder of its own (`leyyo-test-doc-mono-XXXXXX`, made by
  `vitestKit.useTempRoot` of `@leyyo/test` in `vitest.setup.ts`, set as `TMPDIR`), removed with everything
  in it when the file ends. A run cut short (Ctrl-C, a crashed worker) leaves its folder behind; the
  next run removes the folders of this repository nothing changed for a day. Nothing else of the
  machine's temp folder is touched.

## Before committing

`npm run check` must pass. Packages version on their own: every commit raises the version of each
package it changes and leaves the others as they are. Stage the files (`git add`), then
`leyyo commit "<message>"` raises the build number of the changed packages when needed
(`leyyo bump minor -w <workspace>` and the like for a bigger step). The pre-commit hook
(`leyyo guard`) refuses a commit that leaves a changed package at its version in `HEAD` or moves the
version of a package that did not change.

## Notes from the todo (2026-11-09)

- Merging the `json-schema` parts of the rules: a keyword a rule gives wins over the field's own;
  the same keyword from two rules goes into `allOf` (except `x-leyyo`, whose objects are merged);
  a validator without keywords goes into `x-leyyo.rules`. `readOnly` and `writeOnly` together are the developer error
  `leyyo.doc.read-write-conflict`. The mapping of leyyo/rule-mono's rules is in
  `docs/mfu-mapping.md`.
- GraphQL: no `graphql` named properties. leyyo/graphql-mono reads each field's schema from
  `SchemaBuilder` (by side) and shows it in the SDL (decided 2026-11-06, its `docs/design.md`,
  "Rules and documents").
- List answers are `{ items, pagination }` (the global `pag` rule); `HttpList` and
  `HttpPagination` are DTOs the document describes like any other. Their schemas are
  `leyyo.http.HttpList_<item>` and `leyyo.http.HttpPagination` (FQNs since leyyo/server 4.1.11).

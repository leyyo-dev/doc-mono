# Todo

## Schema hooks of leyyo/core

Waiting for leyyo/core; `schema.ts` reads the hooks through a local type until then.

- Validators (and pipes) carry named properties, one set per consumer, asked by name:
  `def.getNamedProperties('open-api', options, ctx)` gives the keywords of that decorator for
  that consumer (`@MinItems(5)` → `{ minItems: 5 }`), `undefined` when it has none for the name.
  What each one gives is decided inside the decorator; the document only knows the base keywords
  itself (like NestJS) and never a list of decorators. The keywords of every earlier mfu validator
  and pipe are in `mfu-mapping.md`.
  - Open: the name. OpenAPI 3.1 and AsyncAPI both use JSON Schema, so `json-schema` would serve
    both; `open-api` only when OpenAPI needs something of its own.
  - `ctx` carries the field's type and the direction (input or answer): `NotEmpty` is `minLength`
    on a string and `minItems` on an array; pipes such as `CropMax` only touch the answer.
  - Another package may add a name to an existing decorator (a GraphQL package adding `graphql`
    to the core validators), so a name is not tied to the package that defined the decorator.
- Done: the validators are merged last; `readOnly` and `writeOnly` together (a validator against
  `@Exclude` / `@Secret`) is the developer error `leyyo.doc.read-write-conflict`.
- Merge: a keyword the validator gives wins over the one the type or the field already has; a
  keyword the validator does not give keeps the field's own value.
- Later phase, when GraphQL comes: the same named properties under `graphql`, for the GraphQL
  schema (SDL), e.g. a non-null type, a custom scalar or a directive for a limit. Same merge.
- Types describe themselves the same way (`TypeDef`), with the schemas of their generic arguments.
- Make `classOfNode` public, then drop the `registry.classesBy(Field)` lookup of classes without
  an FQN (it misses mapped-type classes such as `PartialType`).
- Then: tests for the built-in types (`integer`, `text`, `date`, `Map`, `Record`, enums,
  literals) and the built-in validators (`Port`, `Url`, `Email`, `Host`).

## Keys of records and maps

- Rules on the property names of an object: `Record<LanguageCode, string>` (product names by
  language, `{ en: 'Apple', tr: 'Elma' }`) is an object whose keys are a literal (or an enum) and
  whose values are strings:
  `{ type: 'object', propertyNames: { enum: ['en', 'tr', ...] }, additionalProperties: { type: 'string' } }`.
- The same for `Map<K, V>` and for keys with a pattern or a format (`propertyNames` takes any
  schema of a string).
- Decide whether every key is required (closed list: `properties` + `required`) or only allowed
  (`propertyNames`); a type of a translation probably allows missing languages.

## Later

- AsyncAPI provider (`@leyyo/doc-asyncapi`) for the event contracts.
- A UI for the document (Swagger UI or Scalar), served next to it.
- `@leyyo/build` (Phase 4) reuses `SchemaBuilder` at build time.

## List answers

- Decided: a list answer is always `{ items, pagination }` (the global `pag` rule), never a plain
  array with `Total-Count` / `Result-Offset` headers. The document already writes the envelope,
  with `leyyo.http.Pagination` as a shared schema.
- Waiting for leyyo/server-mono: `HttpList` still sends the array and the headers; until it
  changes, the document and the server disagree on list routes.

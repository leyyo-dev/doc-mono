# Todo

## Named properties of leyyo/core

Done with leyyo/core 4.1.15: types, validators and pipes give their `json-schema` part;
`schema.ts` adds the schemas of the arguments of `Array`, `List`, `Set`, `Map` and `Record`, and
merges the rules' parts by scope (`items`, `propertyNames`, `additionalProperties`). The rules of
leyyo/rule-mono give theirs since 4.1.14 (the mapping is in `mfu-mapping.md`).

- Merge: a keyword a rule gives wins over the field's own; the same keyword from two rules goes
  into `allOf`; a validator without keywords goes into `x-leyyo-rules`. `readOnly` and
  `writeOnly` together are the developer error `leyyo.doc.read-write-conflict`.
- Open: a class whose input and answer differ needs two definitions. `SchemaBuilder` takes a
  `direction`, but the OpenAPI document uses one builder (`input`) for requests and answers;
  answers need their own definitions (`OrderDto` and `OrderDto.Response`) when a pipe or a
  default makes them differ.
- GraphQL: no `graphql` named properties. leyyo/graphql-mono reads each field's schema from
  `SchemaBuilder` (by side) and shows it in the SDL (decided 2026-11-06, its `docs/design.md`,
  "Rules and documents").
- Done: `Url` (`format: uri`, its protocols as a `pattern`), `Email` (`format: email`) and `Host`
  (`anyOf` of `hostname`, `ipv4`, `ipv6`) from leyyo/core, checked in the schema tests.

## Keys of records and maps

- Done: `Record<LanguageCode, text>` writes `propertyNames` from the key type; `@Rule.keys(...)`
  adds to it.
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

- Done: a list answer is `{ items, pagination }` (the global `pag` rule); leyyo/server 4.1.10
  sends it so, and `HttpList` and `HttpPagination` are DTOs the document describes like any other.
- Their schemas are `leyyo.http.HttpList_<item>` and `leyyo.http.HttpPagination` (FQNs since
  leyyo/server 4.1.11).

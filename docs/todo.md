# Todo

## Named properties of leyyo/core

- [1][mid] Give a class whose input and answer differ two definitions. `SchemaBuilder` takes a
  `direction`, but the OpenAPI document uses one builder (`input`) for requests and answers;
  answers need their own definitions (`OrderDto` and `OrderDto.Response`) when a pipe or a default
  makes them differ.

## Keys of records and maps

- [2][low] Add rules on the property names of an object beyond `Record<LanguageCode, text>`
  (which writes `propertyNames` from the key type; `@Rule.keys(...)` adds to it):
  - `Record<LanguageCode, string>` (product names by language, `{ en: 'Apple', tr: 'Elma' }`) is an
    object whose keys are a literal (or an enum) and whose values are strings:
    `{ type: 'object', propertyNames: { enum: ['en', 'tr', ...] }, additionalProperties: { type: 'string' } }`.
  - The same for `Map<K, V>` and for keys with a pattern or a format (`propertyNames` takes any
    schema of a string).
  - Decide whether every key is required (closed list: `properties` + `required`) or only allowed
    (`propertyNames`); a type of a translation probably allows missing languages.

## Later

- [3][low] Add an AsyncAPI provider (`@leyyo/doc-asyncapi`) for the event contracts.
- [4][mid] Add a UI for the document (Swagger UI or Scalar), served next to it.
- [5][low] Let `@leyyo/build` (Phase 4) reuse `SchemaBuilder` at build time.

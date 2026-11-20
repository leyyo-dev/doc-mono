# Todo

## Later

## From the notes (user, 2026-11-17)

- [6][low] Read `LEYYO_CLI_REQUEST` through the env of `@leyyo/core`, not `process.env`
  (`api-doc-cli.ts`, y:env.1.2).

## Docs out of date (user, 2026-11-17)

Found while writing `docs/use-cases.md`; the code is right, the docs follow it.

- [7][mid] The `CustomerDto` example of `workspaces/base/README.md` still writes `@Field('text')` /
  `@Field('integer')`.

## From the validator page (user, 2026-11-20)

- [8][mid] Read the class-level rules of a DTO (`classRulesOf` of `@leyyo/core`) in `SchemaBuilder`
  of `@leyyo/doc`: today it reads the rules of fields only, so `RequiresAny`, `RequiresEvery`,
  `BanKeysAny` and `BanKeysEvery` on a DTO class never reach the OpenAPI document (their
  `json-schema` part, e.g. `anyOf: [{ required: ['email'] }, ...]`, belongs on the object's schema).
  When fixed, the JSON Schema box of the cross-field cards of the site changes (leyyo/site
  `npm run validators:generate`).

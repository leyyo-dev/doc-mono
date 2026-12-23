# Design

## Samples (2026-11-13)

The documents show a sample value for every parameter (path, query, header), every request body
and every JSON answer: OpenAPI's `example` of the Parameter Object and of the Media Type Object.
The samples are made by `SampleBuilder` of `@leyyo/doc` from the JSON Schema that `SchemaBuilder`
writes, so every provider (OpenAPI, AsyncAPI) can use them.

### Where a value comes from

The first that gives one wins:

1. **The developer's example.** `@Example(...)` on the field, or on the DTO class for the whole
   object. Used as it is, never checked against the field's rules. An object example of a class
   is laid over a generated object, so the fields it leaves out are still filled.
2. **The validator's or type's samples.** A validator or a type gives candidate values through
   its named property `sample`, next to `json-schema`:
   ```ts
   properties: {
     'json-schema': () => ({ pattern: '^[A-Z]{2}[0-9]{2}' }),
     sample: () => ({ values: ['TR330006100519786457841326', 'DE89370400440532013000'] }),
   }
   ```
   `RuleProperty` of `@leyyo/core` returns a record, so the values come in `values`; a validator
   that cannot give a fixed value gives none. A validator's tests check that its own samples
   pass it.
3. **The standard format** of the schema: `uuid`, `email`, `date-time`, `date`, `time`,
   `duration`, `hostname`, `ipv4`, `ipv6`, `uri`, `regex`.
4. **The keywords:** `const`, `enum`, then the type with its limits (below).
5. **Nothing known** (`{}`, an unbound type parameter): a string, a number or a boolean.

### Seeded, not random

A value looks random but is the same in every build: it is picked by a generator seeded with
the place of the value (`com.test.Order.items[1].id`). So the document only changes when the
schema does, while two fields, two items of an array or two branches of a union get different
values. A DTO behind a `$ref` is seeded by its definition name (and its item index), so it shows
the same sample wherever it is used. `seed: 'random'` gives new values on every build, for mock
servers and test data, not for documents.

### Types and limits

| Schema                        | Sample                                                                                                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `enum` / `const`              | one of the values (of an enum, the wire value, never the key); `not: { enum }` is left out                                                                                                             |
| `anyOf`, `oneOf`, a type list | one branch, then a value of it; a `null` branch only when there is no other                                                                                                                            |
| `allOf`                       | the members' keywords together                                                                                                                                                                         |
| `integer`, `number`           | inside `minimum` / `maximum` and the exclusive ones, on `multipleOf`; `[min, min + 1000]` with only a minimum, `[max - 1000, max]` with only a maximum, `1..1000` with none; numbers with two decimals |
| `string`                      | a length inside `minLength` / `maxLength`, 8-24 otherwise; a format or validator sample that does not fit the length is skipped for a plain text of the right length                                   |
| `boolean`                     | `true` or `false`                                                                                                                                                                                      |
| `array`                       | 1 or 2 items, inside `minItems` / `maxItems`; tuples (`prefixItems`) item by item; `uniqueItems` keeps the items apart                                                                                 |
| `object`                      | every property; a map (`additionalProperties`) gets 1 or 2 keys, from `propertyNames` when it has an `enum`; inside `minProperties` / `maxProperties`                                                  |
| `$ref`                        | the definition; a class met again inside itself gives no value, so the field is left out                                                                                                               |

`@Example` on an array field: when its values are arrays they are whole values, otherwise they
are items (`@Example('a') @Example('b')` gives `['a', 'b']`).

### Personal data and secrets

- Generated samples are visibly fake: reserved domains (`example.com`, RFC 2606), test card
  numbers, test IBANs. Each validator's `sample` follows this. `@Example` on a `@Pii` field must
  not hold real data; the JSDoc of `@Example` says so.
- A `@Secret` field is written with `format: 'password'` (OpenAPI's hint, Swagger UI masks the
  input), and its sample is `****`: four stars, or `minLength` of them, at most `maxLength`.
- Each side has only its own fields (2026-11-26): an answer (`direction: 'output'`) leaves out
  the `writeOnly` fields (`@Exclude`, `@Secret`) from its schema, `required`, the class's object
  examples and the sample; a request leaves out the `readOnly` ones. Leaving them out, rather than
  keeping them marked, keeps client generators and the samples from showing a password the
  server never sends. AsyncAPI keeps both (`keepOtherSide`): a message goes both ways.

### Where the samples go

- OpenAPI: `example` of each parameter, of the request body's media type and of the JSON answer.
  `.openapi({ samples: false })` turns them off; `samples: { seed }` changes the seed.
- AsyncAPI: one Message Example Object per message (`examples`): the headers the areas write
  (`correlation-id`, `data-version`, `content-type`) and a sample of the payload, seeded with the
  message name. A message with neither headers nor a payload type gets none (AsyncAPI needs one
  of them). `.asyncapi({ samples: false })` and `{ samples: { seed } }` as in OpenAPI.
- The schemas themselves are not changed: no `examples` keyword is added to them except the
  developer's own (`@Example`).

### Not yet

- The rules that JSON Schema cannot say (`MinDate`, `After`, `MinWords`, `IsAlpha`, ...) are not
  read; a validator of them gives its own `sample` instead.
- The bound of a type parameter (`T extends string | number`) is not in the type node; an
  unbound one gives a plain value.

## Versions (2026-11-13)

A route may come in several versions of one method and path (`@Version(n)` of
`@leyyo/common-http`; its README has the rules: the version travels in `Accept` and
`Content-Type`, `application/json; version=2`, and no version is 1). OpenAPI has one operation
per method and path, so the versions are one operation:

- The media types tell the versions apart: the request body and every answer have one media type
  per version, `application/json` for version 1 (never written, as the server answers it) and
  `application/json; version=2` from 2; an event stream `text/event-stream; version=2`.
- The operation is the latest version's (its `operationId`, summary, tags); its parameters are
  those of every version, the latest's first when two have the same name and place.
- `x-leyyo.versions` lists each version with its `operationId` and `deprecated`, since a media
  type cannot be marked deprecated.
- The operation stands for every version, so it is `deprecated: true` only when every version is
  (doc-152, 2026-11-28). The latest version's flag alone would hide a deprecated version 1 behind a
  current version 2, and marking the operation when any version is would tell the clients of
  version 2 that their route goes away. When only some are, the description gets a line
  (`Deprecated: version 1.`), as viewers show the description and not the extension.
- An answer's headers are per status, not per media type, so they cannot be split by version.
  A deprecation header (`Deprecation`, `Sunset`, `Link`) that only some versions send, or with
  different values, says which in its description (`; sent by version 1 only`, `; sent by
versions 1 and 2`) and gives each version's value in `examples` (`version-1`, ...); one that
  every version sends with one value keeps its plain `example`. Other headers are merged as they
  are. 406 and 415, which no version answers, get none.
- 406 `UnacceptableVersionError` (and 415 `UnsupportedVersionError` when there is a body) is
  added to the operations of versioned paths: several versions, or one version other than 1. A
  route of version 1 alone is written as before versioning.
- Error answers have no version: `application/json` with the error's own schema on
  `leyyo.http.Error`.

## Deprecated values and the deprecated decorator (2026-11-28, common-230, doc-152)

- A deprecated value of a literal or an enum (`defineLiteral(..., { deprecated })` of
  `@leyyo/core`, read from `deprecations.list()`, kind `literal-value`, `<FQN>#<value>`) is kept in
  the schema's `enum`: it still works until `removeIn`, so a client must still be able to read it.
  JSON Schema has `deprecated` only for a whole schema, so the values go into the keyword
  `x-leyyo.deprecatedValues`, `[{ value, since, removeIn, use? }]` in the
  order of the `enum`. The keyword is an annotation in JSON Schema 2020-12 and an extension in
  OpenAPI 3.1 and AsyncAPI 3.0, so one keyword serves every document, and the `enum` stays the
  shape every generator reads.
- The same values are a line of the description (`Deprecated values: "legacy-hold" (since 2.4,
removed in 3.0; use on-hold).`), since viewers show the description and ignore unknown
  keywords. A field's own description comes first, the line of its type below it.
- `deprecations.list()` is read once per `SchemaBuilder`, at the first literal met, so a document
  pays nothing more for a literal without deprecated values.
- A sample never picks a deprecated value (a sample is what a client copies), unless every value
  left is deprecated; then it picks one of them rather than none.
- `@Deprecated` of `@leyyo/doc` is deprecated by core's `@Deprecated` (since 2.0.17, removed in
  3.0). Core's needs a class member, so the decorator calls a static member `Deprecated` of a
  class with the FQN `leyyo.doc`: its warning and its entry in `deprecations.list()` name
  `leyyo.doc.Deprecated`, the decorator itself. It still marks until 3.0, so a project moves at
  its own pace.
- Core's `@Deprecated` marks the schemas too (common-230): `docOf` gives `deprecated: true` when
  `deprecations.of(cls)` (the class itself) or `deprecations.of(cls, member)` (a member declared
  on it or a parent) has a deprecation and the package's own decorator is not there; the
  package's reason wins when both are. The schema of a DTO, of a field and an AsyncAPI operation
  read `docOf`, so they follow without code of their own.

## Plugs of the WebSocket server (2026-11-26)

The AsyncAPI document writes the messages of the plugs of the `ws` provider (Live of
leyyo/websocket-mono, todo websocket-115 of leyyo/common-mono) from their `catalog`, plain JSON
with JSON Schemas, read from `plugs` of the provider in `provider.list()` of `@leyyo/core`.

- **Why there**: the document already reads the `ws` provider's `path` and `library` from the
  provider registry. A plug holds its own contract, so the registry is the meeting point: doc-mono
  imports no WebSocket package and websocket-mono imports nothing of doc-mono, and the core is
  unchanged.
- **Not the call endpoints** (`callEndpointTool.declared`): they carry a path and a type, no
  payloads, permissions or isolation, and they go upstream to the central application, where JSON
  Schemas would weigh every report. The server reports the plugs' types and topics there for the
  map of who serves what; the document needs more.
- **Not a catalog in the core**: an event-type catalog for every transport would touch every
  repository for one reader; the plug's catalog is enough while Live is the only plug.
- **Not the static manifest** of `@leyyo/build`: the topics are runtime values of the setup, which
  the manifest does not run. For the same reason `leyyo asyncapi` (no provider attached) writes no
  plug messages.
- The payloads are written as given, not through `SchemaBuilder` (there is no DTO class behind
  them); the samples come from `SampleBuilder` as for every message.

## Security and errors per operation (2026-11-27, doc-110)

- `security` of `.openapi(...)` is written to each operation, not to the document: an operation
  `@Public` opens shows that it needs nothing. Open is decided as the handler compiler of core
  decides it, by tags only (`opens-security`, `security`), so the document needs no
  `@leyyo/security`: `@Public` on the method drops the app's and the class's security middleware,
  on the class the app's; a security middleware written below it keeps the route secured.
- An open route answers `[]`, or `[{}, ...security]` when an app middleware tagged `reads-caller`
  runs in `http` (`@ReadCaller` of `@leyyo/security`, which the security package adds at start):
  the empty requirement is the OpenAPI form of "optional", so a client may still send its
  credentials and the route sees the caller. Without it the credentials would be read nowhere, and
  `[]` says so.
- Versions of one method and path take the latest version's `security`, as they take its other
  parts.
- Each error class is a schema of its own, `allOf` the shared body and `name: { const }`, named by
  `contractNames.nameOf` (FQN, else the class name with `leyyo.core.fqn.missing`) and claimed in the
  document's name scope, so it can never clash with a DTO silently. A status of several errors is
  `oneOf` them with a `discriminator` on `name`, the field every error body carries.

## State machines of fields (2026-11-27, doc-137)

- A field holds the state of a machine when one of its validators gives the named property
  `state-machine`: `{ name, definition }` (`IsState` of `@leyyo/flow-fsm`, the definition is its
  `toJSON()` without the name). Its `json-schema` property gives the field's part:
  `{ enum: [...states], 'x-leyyo': { stateMachine: name } }`. The field carries only the name.
- `SchemaBuilder` collects the machines (`machines`) and writes each once: `components` of OpenAPI
  and AsyncAPI under `x-leyyo.stateMachines`, the root of `schemaOf`'s JSON Schema. Ten fields on
  one machine carry no ten copies.
- Names are claimed in a scope of their own (`machineNames`, shared by the request and answer
  builders of one document), keyed by the definition: the same machine again is one copy, another
  machine of the name is `leyyo.core.contract.name-clash`. Apart from the schemas' scope, since a
  machine is written to a place of its own and may share its FQN with the literal of its states.
- **Dependency direction:** doc-mono and flow-mono never import each other; both depend on
  `@leyyo/core` only. The rule's named properties (a mechanism of core, like `json-schema` and
  `sample`) are the meeting point, so the core is unchanged. Not `entityMachines.bind`: a binding
  is a runtime registry of flow-entity, which the documents would have to import, and it knows
  only the entity class, not the DTOs made from it or written apart; a rule on the field is copied
  by `PickType` and the like. `bind` refuses a field whose `@IsState` names another machine.
- Information, not validation: the document shows the possible moves, guards and actions by name;
  guards decide at run time.

## A document attached after its host added the routes (2026-12-23, record-39)

Decided by the agent that did the todo item, not by the user yet.

- The hosts of the `api-doc` area (`OpenApiHost`, `AsyncApiHost`, and the viewers) have no
  bootstrap hook: they add their routes at `ready`, before `HttpServerHost`, so a document
  attached in any bootstrap hook is served (doc-t107, doc-t247). The trap of record-39 was one
  stage later: a document with a path attached after the host's ready hook (inside a ready hook
  that runs after it, or while the application runs) got no route, no `service-desc` link and no
  place in a viewer, without a word.
- **It is refused, not served late**, unlike the servers of leyyo/websocket-mono and
  leyyo/grpc-mono and the MQTT broker, which join: `leyyo.doc.late-document`, a developer error
  thrown by that `attach()`. Why:
  - The routes go to the HTTP server provider once, before it mounts and listens
    (`HttpServerProvider.addRoute`: "called for every route before `listen`"); a framework such
    as Fastify takes no route after it listens, so serving a late document would work on some
    providers and at some moments only.
  - What was built from the documents at `ready` cannot take one more: the list of Swagger UI
    and of the AsyncAPI viewer (their `init.js`), the `Link: rel="service-desc"` of every answer,
    the pages named to the API catalog.
  - A document is a description of the application, known at the start; there is no setup in
    which it can only be attached later. The fix is one line moved, and the error names it.
- **Where.** `onAttach` of the area (`provider.defineArea`) tells `apiDocAttachWatch`
  (`workspaces/base/src/attach-watch.ts`, `@internal`, exported for the hosts). The area is
  `multiple` and each format has its host, so the watch holds several listeners, unlike the watch
  of an area with one provider: a host watches from the end of its `serve` (also when it found no
  document) to its new `@OnShutdown` hook `stop`, and refuses only the documents of its own
  format that have a path (doc-t249, doc-t251). `testResets` ends every watch.
- **Not refused:** a document with `path: false` (only built: the CLI, the hub, `document()`); any
  document where nothing is served (`API_DOC_IS_SERVED` off, doc-t250) or whose host is not in the
  container, where nothing is lost; a document of a format no host of the application serves.
- **At the attach, not at `verify`:** the stack of the error is the line to move, and a document
  attached while the application runs is past every verify hook.
- The refused document stays in the area (the core keeps a provider whose `onAttach` threw): it
  can still be built, and is not served.
- A host called by hand (`new OpenApiHost().serve()`) refuses until its `stop()` or a test reset;
  two tests that attached a second document after a hand `serve` stop the host first (doc-t97,
  doc-t37).

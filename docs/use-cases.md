# Use cases

The reasons behind the API documents, written down for the examples, the tutorials and the
getting-started guide (Phase 6 of leyyo/common-mono's `todo.md`), so each one can tell the story
behind its API. One section per feature: the situation, what a NestJS team does today, what Leyyo
offers, and what it brings. The decisions themselves are in `design.md`.

## The document from what the server already runs

**Situation.** An OpenAPI document is useful only while it matches the code. Every decorator
written only for the document (`@ApiProperty`, `@ApiResponse`) is a second copy of a fact the code
already has, and the copies drift: a field becomes optional, a rule changes, the document does
not.

**In NestJS.** `@nestjs/swagger` is native and mature. Its CLI plugin infers properties and
optionality from the TypeScript types and reads some class-validator decorators; the rest
(patterns, formats, examples, enums by name, error answers) is written with `@ApiProperty` and
`@ApiResponse` by hand.

**What Leyyo offers.** `@leyyo/doc-openapi` builds OpenAPI 3.1 from the metadata the server runs:
the routes, `@Input` and `@Output`, the parameter places (`@Path`, `@Header`, the query), the
field types, every validator's and pipe's own JSON Schema, `@Status`, `@Throws`, `@Upload`. The
doc decorators of `@leyyo/doc` only describe.

```ts
import { OpenApiProvider } from '@leyyo/doc-openapi';

OpenApiProvider.create()
  .openapi({
    servers: [{ url: 'https://api.example.com' }],
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
    security: [{ bearer: [] }],
  })
  .attach(); // served at /infra/openapi.json; add OpenApiHost to the container
```

**What it brings.**

- Nothing is written twice: a rule added to a field is in the next document.
- Rules JSON Schema cannot express are still listed (`x-leyyo.rules`), and so are the pipes the
  server applies (`x-leyyo.pipes`), each on its own side.
- `HttpList<T>` is written as the platform's list contract, `{ items, pagination }`.

**Why it is shaped this way.** `.openapi(...)` takes only what Leyyo cannot know (servers,
security schemes, more of `info`); everything the code knows comes from the code.

**doc-u9**

## Error answers from `@Throws`

**Situation.** A client needs to know that `GET /orders/:orderId` may answer 409 `OrderLockedError`
and 404, and which body those answers have.

**In NestJS.** Each error answer is an `@ApiResponse({ status, description, type })` written by
hand next to the code that throws it; nothing links the two, so new errors are often missing from
the document.

**What Leyyo offers.** The errors a route declares with `@Throws` (an `@ErrorDef` class with its
status) are grouped by status in the operation, with the error body `leyyo.http.Error`; a route
with an input also answers 422.

```ts
@Get('/:orderId')
@Input(OrderIdDto)
@Output(OrderDto)
@Throws(OrderLockedError, OrderGoneError) // both 409, written as one answer with their names
one(input: OrderIdDto): Promise<OrderDto> {
  return contract(input);
}
```

**What it brings.**

- The errors in the document are the errors the contract declares.
- Error answers are one shape, so a front end reads every one the same way.

**doc-u10**

## Separate schemas for the request and the answer

**Situation.** A DTO is used both ways. A field with a default is optional in the request but
always present in the answer; a pipe changes a value only in the answer. One schema for both lies
about one side.

**In NestJS.** `@nestjs/swagger` writes one schema per class. Teams create `CreateOrderDto` and
`OrderResponseDto` by hand (or with `PartialType` / `OmitType`) to get two shapes.

**What Leyyo offers.** Requests and answers have their own schema builders. A class whose two
sides differ, down to the classes it holds, gets two definitions, `OrderDto` and
`OrderDto.Response` (`RESPONSE_SUFFIX`); a class that is the same on both sides gets one.

**What it brings.**

- Client generators get the right optionality for each side without extra DTO classes.
- `@Exclude` and `@Secret` fields are `writeOnly` and left out of answers (their schema,
  `required` and samples); read-only fields are left out of requests the same way.

**doc-u11**

## Samples that are stable and pass the rules (2026-11-13)

**Situation.** Every parameter and body in a document should show an example. Hand-written
examples are missing or stale; random ones change the document on every build, so a diff of the
document is noise.

**In NestJS.** `example` on `@ApiProperty`, written by hand; nothing checks it against the
validators.

**What Leyyo offers.** `SampleBuilder` of `@leyyo/doc` makes an example for every parameter,
request body and JSON answer: the developer's `@Example` first, then the validator's or type's own
samples, then the standard format, then the type with its limits. The value is seeded by its
place (`com.test.Order.items[1].id`), so it is the same in every build.

```ts
class CustomerDto {
  @Description('As the post writes it')
  @Example('Istanbul')
  @Field('leyyo.core.PlainText')
  city!: string;
}

OpenApiProvider.create().openapi({ samples: { seed: 'docs' } }); // or samples: false
```

**What it brings.**

- Examples fit the rules: an IBAN field shows a test IBAN, a limited number stays inside its
  limits.
- The document changes only when the schema does.
- Samples are visibly fake (`example.com`, test card numbers); a `@Secret` field shows `****`.
- `seed: 'random'` gives new values on every build, for mocks and test data.

**doc-u12**

## API versions in the media type (2026-11-13)

**Situation.** A route has two versions of one method and path, chosen by
`Accept: application/json; version=2`. OpenAPI has one operation per method and path.

**In NestJS.** `@nestjs/swagger` handles URI versioning well (each version is another path);
media-type versioning gives one operation with no way to show the versions apart.

**What Leyyo offers.** The versions of `@Version(n)` become one operation whose request body and
answers have one media type per version (`application/json` for 1,
`application/json; version=2`), with `x-leyyo.versions` listing each version's `operationId` and
`deprecated`. Versioned paths also answer 406 `UnacceptableVersionError` (and 415 with a body).

**What it brings.**

- A client sees every version of a route in one place, with the deprecated ones marked.
- A route of version 1 alone is written as before, so versioning costs nothing until it is used.

**doc-u13**

## Event streams in the document

**Situation.** A route answers `text/event-stream` (server-sent events). A client needs the shape
of one event and the field that is its id.

**In NestJS.** `@Sse()` routes appear in the document as a plain answer; the event shape is
written by hand, if at all.

**What Leyyo offers.** An `@EventStream` route answers `text/event-stream` in the document, its
schema the data of one event, and its description names the id field and the event name.

**What it brings.**

- Streams are documented like any other route, from the same `@Output`.

**doc-u14**

## AsyncAPI from the senders and readers

**Situation.** A service publishes and consumes Kafka topics, queue jobs, pub/sub channels and
MQTT topics, and has a WebSocket server. Other teams need to know what it sends, what it reads,
the payloads, the consumer groups and the versions.

**In NestJS.** nestjs-asyncapi (a community package) builds AsyncAPI from its own
`@AsyncApiPub` / `@AsyncApiSub` decorators, so every message type is declared a second time next
to the transport's handler. Groups and payload versions are written by hand.

**What Leyyo offers.** `@leyyo/doc-asyncapi` reads the decorators the messaging areas already
have (`@Publish`, `@OnEvent`, `@Enqueue`, `@OnJob`, `@Emit`, `@OnChannel`, `@PublishTopic`,
`@OnTopic`, `@OnMessage`) and writes AsyncAPI 3.0: a channel per target, a `send` or `receive`
operation per method, the `@Input` DTO as the payload, the headers the areas write.

```ts
@Producer()
class OrderProducer {
  @Publish('orders.order-created', { dataVersion: 2 })
  @Input(OrderCreatedV2Dto)
  createdV2(data: OrderCreatedV2Dto): Promise<void> {
    return published(data);
  }
}

AsyncApiProvider.create()
  .asyncapi({ protocols: { broker: 'kafka', mqtt: 'mqtt' } })
  .attach(); // served at /infra/asyncapi.json; add AsyncApiHost to the container
```

**What it brings.**

- One message per target and `dataVersion` (`orders.order-created.v2`), so payload versions are
  visible.
- Consumer groups (`x-leyyo.group`), broadcast groups and MQTT shared subscriptions are in the
  document; `kafka` and `mqtt` bindings when the protocol is given.
- Dead letter targets and Leyyo's own events are left out; every message has a seeded example.
- None of the messaging packages is a dependency: the decorators are read from the registry by
  their FQNs.
- `AsyncApiHost` documents the classes of the application it runs in (its container), as
  `OpenApiHost` does, so a test application with its own `classes` shows only its own.

**doc-u15** doc-t163

## Documents without starting the application

**Situation.** A CI job needs the OpenAPI file to generate a client or to check for breaking
changes. Starting the service needs a database, a broker and secrets.

**In NestJS.** The usual way is a script that boots the Nest application (or a test module) and
calls `SwaggerModule.createDocument`. nestia (`npx nestia swagger`) writes a document from the
sources without running the app, and does it well, with its own decorators and transform.

**What Leyyo offers.** `leyyo openapi [--out <file>]` and `leyyo asyncapi [--out <file>]` of the
leyyo CLI. The doc package declares the command in its package.json, the CLI runs its entry in
the project's folder, and the entry loads only the built controllers, senders and readers, then
builds the document with the code of the server.

```bash
npm run build
leyyo openapi --out openapi.json --context-path /orders-api
```

**What it brings.**

- The same document as the running service, from the same code, with no connections opened.
- A project without the doc package is told to add it, instead of failing obscurely.

**doc-u16**

## Every service's documents in one place

**Situation.** With thirty services, a platform team wants one page with every route and every
event, and the answer to "who writes and who reads `orders.order-created`?".

**In NestJS.** Each service serves its own Swagger UI; collecting them is a separate portal and a
crawler.

**What Leyyo offers.** `apiDocHub.join()` registers the `api-doc` area on the hub of
`@leyyo/core`: at start, every document of the service goes upstream as `api-doc.declared`, with
its name, format, media type and path.

```ts
import { apiDocHub } from '@leyyo/doc';

apiDocHub.join();
```

**What it brings.**

- The central application shows routes and events across services, and the writers and readers
  of each topic.
- Nothing extra to run in each service.

**doc-u17**

## Served only where it is safe (breaking security default)

**Situation.** A document lists every route of a service, its parameters and its errors. Served in
production without authentication, it is a map for an attacker.

**In NestJS.** `SwaggerModule.setup` serves the document and the UI wherever it is called; teams
guard it with an `if (env !== 'production')` or an Express basic-auth middleware in front.

**What Leyyo offers.** The documents and the viewers are served only on a developer machine or in
`development`, unless `API_DOC_IS_SERVED=true`; when served, every request runs the application's
`http` middleware (authentication, caller checks) like a controller's route. The paths are below
`/infra`, so the rule that closes `/infra` in front of a service closes them too.

**What it brings.**

- A forgotten setting cannot publish the API map of a production service.
- When it is served on purpose, it is behind the same checks as the API.
- A document is still built where it is not served (the CLI, the hub, `document()`).
- A document that cannot be served says so (2026-12-23, record-39): one with a path attached
  after its host added the routes (inside a ready hook after the host's, or while the application
  runs) used to be missing from the server and from the viewer without a word; now that
  `attach()` throws `leyyo.doc.late-document`, which names the two fixes: attach it before the
  start or in a bootstrap hook, or give `path: false` to only build it.

**doc-u18** doc-t247 … doc-t252

## Viewers from the package, with no inline script

**Situation.** A company network blocks CDNs, and the security team sets a Content-Security-Policy
of `'self'`. A Swagger UI page loaded from a CDN with an inline script breaks on both.

**In NestJS.** `@nestjs/swagger` serves `swagger-ui-dist` from the package, which works offline;
its page carries an inline init script, so a strict CSP needs a hash or a nonce.

**What Leyyo offers.** `@leyyo/doc-swagger-ui` and `@leyyo/doc-asyncapi-ui` serve the pages and
their files from npm packages (`swagger-ui-dist`, the standalone bundle of
`@asyncapi/react-component`), with their settings in a file of their own (`init.js`), so the page
has no inline script. One page shows every served document, with a picker.

**What it brings.**

- Works behind networks that block CDNs, and under a CSP of `'self'`.
- The AsyncAPI viewer is as easy to add as Swagger UI, and needs no React in the application.

**doc-u19**

## Personal data and secrets marked in the schema

**Situation.** Reviewers and data-protection officers want to see which fields carry personal
data; client generators should mask password fields.

**In NestJS.** Nothing marks personal data; `format: 'password'` is written by hand.

**What Leyyo offers.** `@Pii` and `@Secret` of `@leyyo/core` add `x-leyyo.pii`; `@Secret` and
`@Exclude` make a field `writeOnly`, and a `@Secret` text has `format: 'password'`. An answer
never lists or shows a `writeOnly` field, a request never a `readOnly` one.

**What it brings.**

- The document doubles as a list of personal data per endpoint.
- Swagger UI masks secret inputs without extra decorators.

**doc-u20**

## Live events of the WebSocket server (2026-11-26)

**Situation.** A service sends record events to the screens over its socket
(`@leyyo/websocket-live`) and takes calls and subscriptions on it. The front-end team needs the
topics, the messages and their shapes in the same place as the service's other events.

**In NestJS.** Nothing reads a gateway's events; nestjs-asyncapi needs a decorator per message,
written a second time.

**What Leyyo offers.** The `ws` channel of the AsyncAPI document carries the `auth` message (when
an `@OnAuthenticate` handler exists) and the catalog of every plug of the `ws` provider: a
`receive` with its `reply` per type it takes, a `send` per topic and notice, the topic's permission
and isolation as `x-leyyo.permission` and `x-leyyo.isolation`, with samples like every message.

**What it brings.**

- The live topics need no second declaration: the plug's catalog is the source.
- leyyo/doc-mono and leyyo/websocket-mono import nothing of each other.

**doc-u120** doc-t118, doc-t119, websocket-t151

## Definition names that never move (2026-11-26)

**Situation.** A client is generated from the OpenAPI document of a service. The names of the
schemas in `components` are the names of its types; when they change between two builds of the
same code, every generated client changes too.

**In NestJS.** `@nestjs/swagger` takes the class name as the schema name; two classes of one name
share one entry, the later one winning.

**What Leyyo offers.** The schema builder names a definition from its type expression, each class
by `contractNames` of `@leyyo/core`: its FQN, the name the framework derived for a class it made
(`velo.orders.OrderView`, `leyyo.http.HttpList_velo.orders.OrderView`), or the class name with the
warning `leyyo.core.fqn.missing`. A document's builders share one scope of names: a name already
given to another type is the developer error `leyyo.core.contract.name-clash`, never `_2`.

**What it brings.**

- The same code gives the same document, whatever order its modules load in.
- A clash is found when the document is built, with both types and the field that met them.

**doc-u128** doc-t46, doc-t124, doc-t126, doc-t127

**doc-d129** doc-t113, doc-t123 — Two `CustomerDto` without FQNs in one document: Leyyo stops with both named; Nest keeps one of them

## A body typed by an interface in OpenAPI (2026-11-26)

**Situation.** A contract may take an interface instead of a DTO class
(`create(input: NewRefund)`); `leyyo extract` records its fields in `types.json` and the server reads
and validates them from there. The OpenAPI document looked only for a class, so such a route had
no request body and no 422 answer, while the server refused a wrong body with 422.

**What Leyyo offers.** The document takes the class the server validates with (the class core
makes for the interface of `types.json`) and the sources the server reads (`inputShapes`): a field
the path names is a path parameter, the others the body of a `POST` or the query of a `GET`, and
the route answers 422 like one with a DTO class.

**Why.** The document describes what the server does; one shape for both means they never
disagree.

**doc-u131** doc-t130

## The state machine of a field (2026-11-27)

**Situation.** A field holds the state of a machine (an order is `draft`, `placed`, `shipped`). An
API document showed it as a plain text, or an `enum` at best: the moves between the states, which
the screens and the clients need for their buttons, were nowhere.

**What Leyyo offers.** A validator of the field that gives the named property `state-machine`
(`{ name, definition }`, `IsState` of `@leyyo/flow-fsm` does) makes the field keep its `enum`
and carry only the machine's name, `x-leyyo.stateMachine: 'velo.orders.OrderState'`; the
machine is written once, keyed by its name, under `components` as `x-leyyo.stateMachines` in
OpenAPI and AsyncAPI, and at the root of a plain JSON Schema (`schemaOf`). A machine met only in
an answer is written too; a document without machines has no such block, and the AsyncAPI document
stays valid for the AsyncAPI parser. Two different machines
under one name are the developer error `leyyo.core.contract.name-clash`, as two types are.

**Why.** It is information, not validation: a schema checks one document, not a move, and guards
decide at run time, so the document shows the possible moves, not the ones allowed now. Unknown
keywords are annotations in JSON Schema 2020-12 and `x-` extensions are allowed in OpenAPI 3.1.

**doc-u143** doc-t138, doc-t139, doc-t140, doc-t141, doc-t142, doc-t148, doc-t149

## Lazy controllers in the served OpenAPI document (2026-11-28)

**Situation.** A service marks its admin and reports controllers `@Lazy()`, so their files load on
their first call. The OpenAPI document must still show their routes: a client generated from a
document without them would miss half of the API.

**In NestJS.** A controller cannot be lazy (`LazyModuleLoader` registers no controllers), so the
question does not come up; the price is that every controller loads at bootstrap.

**What Leyyo offers.** The served document loads every lazy controller not loaded yet
(`httpServer.loadLazy()` of `@leyyo/server`) before it builds, so their classes are there to be
described. The first request of the document pays for those loads, the later ones get the built
document. A controller that fails to load is left out and logged; that request is answered with
the rest, and the build is not kept, so the next request tries again instead of serving a
document without it until the next start.

**What it brings.**

- A lazy controller is in the document like any other, without being loaded at start.
- A failed load never sticks: the document is complete as soon as the controller loads.

**Why it is shaped this way.** Loading only when the document is asked for keeps the cold start
light: the document is served on developer machines and in `development` by default, where its
first request is the time to load. The hub's declaration and the AsyncAPI document do not load lazy
classes yet: they describe the classes loaded when they are built.

**doc-u147** doc-t144, doc-t145, server-t415

## A deprecated operation with its dates in the document (2026-11-28)

**Situation.** A partner team generates its client from the orders service's OpenAPI document.
`GET /shipments/:orderId` is replaced by `/v2/shipments/:orderId` and stops working on 2027-06-01.
The partner's tools read `deprecated: true`, but they also need to know which headers announce the
end, so their client can log or alert on them.

**In NestJS.** `@ApiOperation({ deprecated: true })` marks the operation; the `Deprecation` and
`Sunset` headers, if the service sends them, are described with `@ApiResponse({ headers })` on
each status by hand, their values copied from wherever the handler writes them.

**What Leyyo offers.** `@Deprecated` of `@leyyo/core` on the handler or the controller: the
operation is `deprecated: true`, and with days every answer (200 and each error status) describes
`Deprecation`, `Sunset` and `Link` with the values the server sends as examples, from the same
`deprecations.toHeaders` the server uses.

**What it brings.**

- The document and the wire cannot disagree: one decorator, one function for both.
- A generated client knows the headers of every status, the errors too.
- No document change is needed when the dates move: the next build reads the decorator.

**doc-u153** doc-t151

**doc-d154** doc-t151 — A deprecation by versions only: `deprecated: true` without headers, since
the server sends none.

**doc-d160** doc-t156 — `@Deprecated` of `@leyyo/doc`: it is deprecated itself, still marks and
warns once per process; use `@Deprecated` of `@leyyo/core`

## A literal value going away, in the document (2026-11-28)

**Situation.** An order's `status` is a literal of the orders service. `legacy-hold` is replaced by
`on-hold` in 2.4 and goes in 3.0. Partner teams generate their clients from the OpenAPI and
AsyncAPI documents and copy the samples into their tests; they must keep reading `legacy-hold`
until 3.0, but stop sending it.

**In NestJS.** `@ApiProperty({ enum })` lists the values; its `deprecated: true` marks the whole
property, never one value. Which values go away is written into the description by hand, and a
sample may still show one of them.

**What Leyyo offers.** `defineLiteral(Items, fqn, { deprecated: { 'legacy-hold': { since, removeIn,
use } } })` of `@leyyo/core` (`defineEnum` the same) is read by the documents: the value stays in
the `enum`, `x-leyyo.deprecatedValues` lists it with `since`, `removeIn` and `use`, a line of the
description says the same to the viewers, and the samples pick only current values.

**What it brings.**

- One declaration for the server's warning and the documents of both kinds.
- A generated client still reads the old value, and a tool can warn on sending it.
- Samples copied into tests never use a value that is going away.

**doc-u157** doc-t155

**doc-e158** doc-t155 — Only deprecated values left (`not: { enum }` removed the others): the
sample picks one of them rather than none

## A deprecated DTO field, in the document (2026-11-28)

**Situation.** The orders service replaces the `street` field of its order DTO by an `address`
object in 2.4; `street` goes in 3.0. The partner teams generate their clients from the OpenAPI and
AsyncAPI documents, and the field must show as deprecated there, while the service warns when an
input still carries it.

**In NestJS.** `@ApiProperty({ deprecated: true })` marks the field in the document; the warning,
if any, is written by hand in the handler, and nothing keeps the two in line.

**What Leyyo offers.** `@Deprecated({ since, removeIn, use })` of `@leyyo/core` on the field: an
input that carries it warns once (`leyyo.core.deprecated.used`), and the field's schema is
`deprecated: true` in both documents. On the DTO class it marks the class's schema.

**What it brings.**

- One decorator for the warning and the documents; no second, doc-only mark.
- The marks of `@leyyo/doc` can go before its 3.0 removes them.

**doc-u164** doc-t161, doc-t162

## One deprecated version of a versioned route (2026-11-28)

**Situation.** `GET /parcels` has version 1 and version 2 (`Accept: application/json;
version=2`). Version 1 is deprecated, sends `Deprecation` and `Link`, and goes in 3.0; version 2 is
current. Both are one OpenAPI operation, since they share the method and the path.

**In NestJS.** Media-type versioning gives one operation; it is either deprecated as a whole or
not, and the headers of an answer cannot say which version sends them.

**What Leyyo offers.** The merged operation is `deprecated: true` only when every version is.
Otherwise `x-leyyo.versions` marks the deprecated versions and a line of the description names
them; each deprecation header of an answer says which versions send it (`; sent by version 1
only`) and gives each version's value as an example of its own.

**What it brings.**

- Clients of version 2 are not told their route goes away; clients of version 1 are.
- A generated client knows a header belongs to one version only, with that version's value.

**doc-u159** doc-t156

## A widget of the company's own (2026-12-30)

**Situation.** The reviews of a shop have a score from 1 to 5, and the design system of the company
has a star box for it. The widgets of Leyyo have no such box.

**In NestJS.** The backend says nothing of the widget; the front end keeps a map from field names to
its boxes, which a renamed field breaks silently.

**What Leyyo offers.** `widgetTypes.define('acme.rating', ['max', 'icon'])` once in the application's
code, then `@Widget({ type: 'acme.rating', options: { max: 5 } })` on the field. `uiOf` gives the
front end the name, the options and `fallbackWidget: 'number'`.

**What it brings.**

- No release of Leyyo is needed for a new box; the dot in the name keeps it apart from later ones.
- A mistyped name or option fails when the class loads, not in the browser.
- A front end that does not know the box yet shows a number box instead of nothing.

**doc-u268** doc-t264, doc-t265

## At parity with NestJS

A served OpenAPI document with Swagger UI, tags, summaries, descriptions and deprecations,
security schemes, multipart uploads and generic list answers: `@nestjs/swagger` has all of these
natively and is more mature. Leyyo's `@Tag`, `@Summary` and `@Description`, and `@Deprecated` of
`@leyyo/core`, do the same; the differences are the ones above.

**doc-u21**

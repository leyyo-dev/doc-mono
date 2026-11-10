# Todo

## Named properties of leyyo/core

- [1][mid] Give a class whose input and answer differ two definitions. `SchemaBuilder` takes a
  `direction`, but the OpenAPI document uses one builder (`input`) for requests and answers;
  answers need their own definitions (`OrderDto` and `OrderDto.Response`) when a pipe or a default
  makes them differ.
  - Proposed by the user (2026-11-10): a pipe is written into the schema as an extension,
    `x-{pipe-name}: value`, so one definition says what the server does to a value. Today a pipe
    without a `json-schema` part is left out (`_rulesOf` of `SchemaBuilder`), while a validator
    without one is listed in `x-leyyo-rules` (`{ rule, options }`).
  - To settle: one keyword per pipe (`x-{pipe-name}`) or a list like the validators'
    (`x-leyyo-pipes`: `{ pipe, mode, options }`, the pipe by its FQN).
  - An extension is enough while the pipe keeps the type of the value (trim, lower case). Two
    definitions stay for what a generator must see: a type a pipe changes, and a field with a
    default (optional in the input, always there in the answer).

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

- [3][low] Add an AsyncAPI provider (`@leyyo/doc-asyncapi`, `workspaces/asyncapi`) for the event
  contracts: what OpenAPI is for the HTTP routes, for the messages of leyyo/broker-mono.
  - Write an AsyncAPI 3.0 document: a channel per topic, a `send` operation for every `@Publish`
    method of a `@Producer` class, a `receive` operation for every topic a `@Listener` class
    listens to (with its group, `<service>.<purpose>`).
  - Write the messages with `SchemaBuilder`: the DTO of the data as the payload, in the envelope
    of the broker; a topic with several `dataVersion`s (`nam.9.2`) has one message per version.
  - Leave out the dead letter topics (`<topic>.dlq`) and Leyyo's own topics (`leyyo.*`).
  - Take `servers` and the protocol (kafka, amqp, nats, ...) from the setup, as `.openapi(...)`
    takes what Leyyo does not write; serve the document like the OpenAPI one.
  - Default paths (the user, 2026-11-10), with the rules of [4]: `/infra/async-api.json` the
    document, `/infra/async-api.yaml` on demand, `/infra/async-api` the page.
  - The page is a package of its own, as in [4]: the viewer of AsyncAPI
    (`@asyncapi/react-component`, its bundle that needs no React), from npm. Swagger UI does not
    read AsyncAPI.
  - Events are between services, so one service's page is half of it: let the service send its
    document upstream through the hub (a declaration of an area, like the config schemas), so the
    central application shows who writes and who reads a topic, next to the messaging endpoints.
  - Later: the queues, channels and topic filters of leyyo/queue-mono, pubsub-mono and mqtt-mono.
  - Later: the events of leyyo/websocket-mono (asked 2026-11-10). `ws` has a binding. Socket.IO
    is written with what AsyncAPI 3.0 has: a namespace is the address of a channel, an event name
    the name of a message, an ack the `reply` of its operation. Only rooms have no place (they
    never travel on the wire): an extension on the operation, one object for everything of
    Socket.IO, `x-leyyo-socketio: { rooms }`, the rooms as a pattern (`order:{orderId}`). Check
    `reply` and the extension against the AsyncAPI schema first.
  - gRPC is not part of it: its document comes from the `.proto` files (leyyo/grpc-mono's
    todo [14]).
- [4][mid] Serve a UI for the OpenAPI document, next to it (asked again 2026-11-10: the first
  thing a developer looks for).
  - Decide the UI: Swagger UI (`swagger-ui-dist`; known by everyone) or Scalar
    (`@scalar/api-reference`; newer); both read OpenAPI 3.1. Each is a package of its own
    (`@leyyo/doc-swagger-ui`, `@leyyo/doc-scalar`), so `@leyyo/doc-openapi` stays without a
    library.
  - Serve the page and its files as GET routes of the attached HTTP server below its context
    path, as `OpenApiHost` serves the document.
  - Give the document and the page default paths (the user, 2026-11-10), next to the probes and
    the metrics of leyyo/app-mono, so one rule in front of a service closes all of `/infra`:
    `/infra/open-api.json` the document, `/infra/open-api.yaml` on demand (it needs a YAML
    library), `/infra/open-api` the page. The application may give other paths; a document
    that must be read from outside gets a path outside `/infra`.
  - To settle with the defaults: `open-api` (kebab-case) or `openapi` (the name the
    specification gives its file, short like `live` and `ready`); how a document is built
    without being served (today: no path); whether the prefix follows `INFRA_HEALTH_PATH`
    without `@leyyo/doc-openapi` depending on `@leyyo/app-infra`; the files of a page without an
    extension (absolute addresses, or served below `/infra/open-api/`).
  - Add the paths to the leyyo `inf` rule (`inf.2.8`, `inf.2.9` name only the probes and the
    metrics).
  - Take the files from the npm package, never from a CDN; some networks block them.
  - Point the page at the path of the document; with several documents, let it pick one.
  - Check the page against the security headers of the server (its scripts and styles under a
    Content-Security-Policy), and decide whether the routes run the application's checks
    (authentication) or are open.
  - Test without a browser: the page answers, names the document's path, its files answer; a UI
    without a served document is a developer error with `hint` and `fix`.
  - Describe it in the README of the package and of `@leyyo/doc-openapi`.
- [5][low] Let `@leyyo/build` (Phase 4) reuse `SchemaBuilder` at build time.

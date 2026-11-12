# Todo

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
  - Default paths like the OpenAPI document's (`/infra/openapi.json`, `/infra/openapi`, decided
    2026-11-12): `/infra/asyncapi.json` the document, `/infra/asyncapi` the page; a document
    with `path: false` is only built.
  - The page is a package of its own, as `@leyyo/doc-swagger-ui`: the viewer of AsyncAPI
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
- [5][low] Let `@leyyo/build` (Phase 4) reuse `SchemaBuilder` at build time.

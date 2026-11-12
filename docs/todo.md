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

- [3][low] Grow the AsyncAPI document (`@leyyo/doc-asyncapi`, built 2026-11-12 for the producers
  and listeners of leyyo/broker-mono, with `@leyyo/doc-asyncapi-ui`):
  - Events are between services, so one service's page is half of it: let the service send its
    document upstream through the hub (a declaration of an area, like the config schemas), so the
    central application shows who writes and who reads a topic, next to the messaging endpoints.
  - Add the queues, channels and topic filters of leyyo/queue-mono, pubsub-mono and mqtt-mono.
  - Add the events of leyyo/websocket-mono (asked 2026-11-10). `ws` has a binding. Socket.IO is
    written with what AsyncAPI 3.0 has: a namespace is the address of a channel, an event name the
    name of a message, an ack the `reply` of its operation. Only rooms have no place (they never
    travel on the wire): an extension on the operation, one object for everything of Socket.IO,
    `x-leyyo-socketio: { rooms }`, the rooms as a pattern (`order:{orderId}`). Check `reply` and
    the extension against the AsyncAPI schema first.
  - Write the protocol bindings of the operations (Kafka's `groupId`, AMQP's queue) instead of
    `x-leyyo-group` alone, once a broker's setup says its protocol.
  - gRPC is not part of it: its document comes from the `.proto` files (leyyo/grpc-mono's
    todo [14]).
- [5][low] Let `@leyyo/build` (Phase 4) reuse `SchemaBuilder` at build time.

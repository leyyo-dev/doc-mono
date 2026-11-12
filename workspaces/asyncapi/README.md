<!-- prettier-ignore-start -->
<!-- banner:start -->
```text
       ░██
       ░██
 ░████████ ░███████  ░███████
░██    ░██░██    ░██░██    ░██
░██    ░██░██    ░██░██
░██   ░███░██    ░██░██    ░██
 ░█████░██ ░███████  ░███████

                                                                     ░██

 ░██████  ░███████ ░██    ░██░████████  ░███████  ░██████  ░████████ ░██
      ░██░██       ░██    ░██░██    ░██░██    ░██      ░██ ░██    ░██░██
 ░███████ ░███████ ░██    ░██░██    ░██░██        ░███████ ░██    ░██░██
░██   ░██       ░██░██   ░███░██    ░██░██    ░██░██   ░██ ░███   ░██░██
 ░█████░██░███████  ░█████░██░██    ░██ ░███████  ░█████░██░██░█████ ░██
                          ░██                              ░██
                    ░███████                               ░██
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 doc
🟩 asyncapi
🟩 events

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

# @leyyo/doc-asyncapi

The AsyncAPI 3.0 document of the Leyyo event contracts: the producers and listeners of
leyyo/broker-mono, their topics, messages and payloads, the DTOs as JSON Schema and what the doc
decorators of `@leyyo/doc` add.

```bash
npm install @leyyo/doc-asyncapi @leyyo/doc @leyyo/common-http @leyyo/server @leyyo/core
```

```ts
import { AsyncApiProvider } from '@leyyo/doc-asyncapi';

AsyncApiProvider.create()
  .asyncapi({ servers: { kafka: { host: 'kafka:9092', protocol: 'kafka' } } })
  .attach(); // served at /infra/asyncapi.json; add AsyncApiHost to the container
```

- A channel per topic. Every `@Publish` method of a `@Producer` is a `send` operation
  (`OrderProducer.created`), every topic an `@OnEvent` method of a `@Listener` handles a `receive`
  operation, its consumer group in `x-leyyo-group` (`<service>.<purpose>`, `.<instance>` for a
  broadcast group).
- A message per topic and `dataVersion` (`orders.order-created`, `orders.order-created.v2`, with
  `x-leyyo-data-version`): the `@Input` DTO as its payload, the headers the broker writes
  (`correlation-id`, `data-version`, `content-type`). A listener reads every version and is
  described by the first.
- Dead letter topics (`<topic>.dlq`) and Leyyo's own (`leyyo.*`) are left out.
- The decorators are read from the registry by their FQNs, so leyyo/broker-mono is not a
  dependency; a topic given by its policy is written by its name.
- `AsyncApiHost` (in the container next to `HttpServerHost`) serves the document at
  `/infra/asyncapi.json` below the context path (`ASYNCAPI_DEFAULT_PATH`), next to the probes, so
  the rule in front of a service that closes `/infra` closes it too; it runs no checks of the
  application. `.doc({ path })` serves it elsewhere, `.doc({ path: false })` only builds it;
  `document()` builds it at any time. `@leyyo/doc-asyncapi-ui` shows it in a page at
  `/infra/asyncapi`.
- `.asyncapi(...)` takes the parts Leyyo does not write: more of `info`, `servers` (with the
  protocol of the broker), `defaultContentType` (`application/json`). `native` is `undefined`.
- The tests check the document with the AsyncAPI parser (`@asyncapi/parser`).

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
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 doc
🟩 api-doc
🟩 json-schema

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

# @leyyo/doc

The `api-doc` area of the Leyyo platform: the base of its providers, the doc decorators and the
JSON Schema of types and DTOs. A provider of a format (`@leyyo/doc-openapi`) builds its document
from these.

```bash
npm install @leyyo/doc @leyyo/core
```

## Doc decorators

They describe; they never change what runs. Everything a type, a validator or `@Pii` already says
reaches the schema by itself.

```ts
import { Deprecated, Description, Example, Summary, Tag } from '@leyyo/doc';

@Description('Someone who orders')
class CustomerDto {
  @Description('As the post writes it') @Example('Istanbul') @Field('text') city!: string;
  @Deprecated('use address') @Field('text | undefined') street?: string;
}

@HttpApi('/orders')
@Tag('orders')
class OrderApi {
  @Get('/:orderId')
  @Summary('One order')
  @Input(OrderIdDto)
  @Output(OrderDto)
  one(input: OrderIdDto): Promise<OrderDto> {
    return contract(input);
  }
}
```

## JSON Schema

`schemaOf(type)` gives the JSON Schema (2020-12) of a type expression, a type node or a class,
with the definitions of the classes it uses in `$defs`. `SchemaBuilder` collects the definitions
of one document (`refPrefix: '#/components/schemas/'` for OpenAPI) and lists the fields of a DTO.

- Classes are written once and referred to (`$ref`); a generic class gets one definition per set
  of arguments (`HttpList<OrderDto>` → `leyyo.http.HttpList_OrderDto`).
- A field whose type allows `undefined` is optional; the others are `required`.
- Types and validators describe themselves through their `schema` (leyyo/core).
- `@Pii` and `@Secret` add `x-pii`; `@Exclude` and `@Secret` make a field `writeOnly`.

## Providers

A provider extends `ApiDocProvider` and its setup `ApiDocSetup` (`.doc({ path, title, version,
description })`). The area holds several providers, one per format, named after the format.

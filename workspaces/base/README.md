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
🟩 stable

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

Stability: stable — follows semantic versioning from 1.0.

# @leyyo/doc

The `api-doc` area of the Leyyo platform: the base of its providers, the doc decorators and the
JSON Schema of types and DTOs. A provider of a format (`@leyyo/doc-openapi`) builds its document
from these.

```bash
npm install @leyyo/doc @leyyo/core
```

## Doc decorators

They describe; they never change what runs (doc-t169). Everything a type, a validator or `@Pii` already says
reaches the schema by itself.

```ts
import { Field, Input, Output } from '@leyyo/core';
import { contract, Get, HttpApi } from '@leyyo/common-http';
import { Description, Example, Summary, Tag } from '@leyyo/doc';

@Description('Someone who orders')
class CustomerDto {
  @Description('As the post writes it')
  @Example('Istanbul')
  @Field('leyyo.core.PlainText')
  city!: string;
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

A class, an endpoint or a field is marked deprecated with `@Deprecated({ since, removeIn, use,
deprecatedAt, sunset })` of `@leyyo/core` (its README, "Deprecating an API"): the documents mark it
`deprecated: true` (the operation, the schema of the class or the field), a use warns, and a route
sends `Deprecation`, `Sunset` and `Link` (the README of leyyo/server-mono's `@leyyo/server`). This
package has no `@Deprecated` of its own any more (removed before 1.0, doc-152).

- Core's `@Deprecated` on a DTO class makes its schema `deprecated: true`, on a field (declared on
  the class or a parent) the field's schema, and it also warns when an input carries the field. A
  subclass of a deprecated DTO is not deprecated itself. A deprecated value of a literal or an
  enum is core's (`defineLiteral(..., { deprecated })`, see "JSON Schema").

`@Widget` says how a form shows a field or a DTO; the schema carries it as `x-leyyo.widget` (see
"JSON Schema"), and nothing that runs reads it (doc-t177):

```ts
import { Field } from '@leyyo/core';
import { Widget } from '@leyyo/doc';

@Widget({
  form: {
    sections: 'tabs',
    sectionList: ['main', 'contact', 'address'],
    groups: { address: { parent: 'contact', layout: 'accordion' } },
  },
})
class CustomerDto {
  @Widget({ type: 'textarea', options: { minRows: 4 }, section: 'main', hint: true })
  @Field('leyyo.core.PlainText')
  name!: string;

  @Widget({ section: 'address', info: true, modes: { edit: 'read-only' }, card: 'subtitle' })
  @Field('leyyo.core.PlainText')
  city!: string;
}
```

- On a field it takes `{ type?, options?, section?, hint?, info?, placeholder?, modes?, card? }`: `type` is the widget that
  edits the field, one of `WidgetTypeItems` (`WidgetType`, doc-t182): `text`, `textarea`, `i18n`, `number`, `password`, `secret`, `email`, `link`, `toggle`, `checkbox`, `radio`, `button-toggle`, `combo`, `multi-combo`, `checklist`, `auto-suggest`, `multi-auto-suggest`, `tags`, `ref`, `refs`, `date`, `date-time`, `time`, `date-range`, `group`, `list`, `key-value`, `file`, `multi-file`, `code`, `mask`, `phone`, `duration`, `bytes`, `tree`, `multi-tree`, `language`, `country`, `currency`, `time-zone`, `cron`, `table`, `condition`, `field-path`, `secret-ref`, `yaml`, `markdown`, `template`, `color`, `icon`, `slider`, `multi-money`, `money-wide`, `unit-wide`, `date-wide` (doc-t221), `fiscal-wide` (doc-t223); `options` its JSON options, `section` the section the field goes
  into; `hint` (a short text with the field), `info` (a longer one on demand) and
  `placeholder` (in the empty field) are `true`: the field has the text, which is in the texts
  of the DTO (`property.<field>#hint` in `src/assets/i18n/en.json`, the leyyo `txt` rule), never
  in the code; `modes` what a mode of the form does with the field (`UiMode`: `create`, `edit`,
  `view`, `clone`; `UiAccess`: `editable`, `read-only`, `hidden`); `card` its place on the card
  of a list (`CardSlot`: `title`, `subtitle`, `body`, `badge`, `media`).
- On a DTO class it takes `{ form: { sections, sectionList?, groups? } }`: `sections` is how the
  sections of the top are shown (`FormLayout`: `plain`, `tabs`, `accordion`, `stepper` or
  `anchor`), `sectionList` their order (the sections inside others too), `groups` the sections
  inside other sections (`parent`) and how a section shows its own (`layout`).
- `form` on a field, field options on a class, an unknown key, widget, layout, mode, access or
  card place, a text instead of `true`, a section inside one the form does not have or inside
  itself is the developer error `leyyo.doc.invalid-widget` (doc-t178, doc-t194). `docOf(cls, member?).widget` reads it.
- A widget of your own (doc-t264, doc-t265): register it once, with the keys of the options it
  reads, and name it like any other:

  ```ts
  // widgets.ts, imported by the files of the DTOs: @Widget checks the name at once
  import { widgetTypes } from '@leyyo/doc';

  widgetTypes.define('acme.rating', ['max', 'icon']);

  // review.dto.ts
  import './widgets.ts';

  @Widget({ type: 'acme.rating', options: { max: 5 } })
  @Field('number')
  score!: number;
  ```

  Its name has your namespace, a dot and a kebab-case name, so it never meets a widget leyyo adds
  later. A name nobody defined, another option key and a second definition with other options are
  `leyyo.doc.invalid-widget`. `typeWidgets.define`, the `x-leyyo.widgets` of a rule and an overlay
  take it too (doc-t266, doc-t267). Leyyo carries the name and the options, the front end draws the
  box; the descriptor gives `fallbackWidget`, the widget of leyyo for a front end that does not
  know it.

- `FieldWidget`, `FormWidget`, `WidgetType`, `FormLayout`, `LEYYO_KEYWORD` and
  `LeyyoKeywordObject` live in `@leyyo/doc-types`, which imports neither Node.js nor the core, so a
  front end reads the schema with the same types; this package re-exports them.

## JSON Schema

`schemaOf(type)` gives the JSON Schema (2020-12) of a type expression, a type node or a class,
with the definitions of the classes it uses in `$defs`; `schemaOf(type, { direction: 'output' })`
gives the side of the answers, `{ keepOtherSide: true }` the fields of both sides, marked `readOnly`
and `writeOnly`. `SchemaBuilder` collects the definitions
of one document (`refPrefix: '#/components/schemas/'` for OpenAPI) and lists the fields of a DTO.

Leyyo writes one custom keyword only, `x-leyyo` (`LEYYO_KEYWORD`): an open object whose camelCase
properties say what the standard keywords cannot (`rules`, `pipes`, `pii`, `stateMachine`,
`stateMachines`, `deprecatedValues`, `widget`; `relation` from `@leyyo/entity`; `versions` in
OpenAPI; `group`, `dataVersion`, `messageType`, `library`, `handlers`, `plug`, `topic` in
AsyncAPI). An unknown keyword is an annotation in JSON Schema 2020-12 and an `x-` extension in
OpenAPI 3.1 and AsyncAPI 3.0, so other readers ignore it. Several packages add to the same object:
the parts of the field, its type and its rules are merged into one (`leyyoKeyword.add`, which
keeps what is there and adds or replaces the given properties), never put into `allOf`
(doc-t175, doc-t176). `leyyoKeyword.of(schema)` reads it (`{}` without one).

- Classes are written once and referred to (`$ref`); a generic class gets one definition per set
  of arguments (`HttpList<OrderDto>` → `leyyo.http.HttpList_OrderDto`). The name spells out the
  structure of the arguments, so two types never share a definition (doc-t111, doc-t112): `Result<OrderDto[]>` →
  `Result_OrderDto_Array`, `Pair<A | B>` → `Pair_A_or_B`, `Pair<A & B>` → `Pair_A_and_B`, a tuple
  `Tuple_A_B`. A class is named by `contractNames` of `@leyyo/core`: its FQN, the name derived
  for a class the framework makes (`velo.orders.OrderView`), or its class name with the warning
  `leyyo.core.fqn.missing`. Two type expressions that still meet on one name (`Pair<'1', 1>` and
  `Pair<1, '1'>`, or two classes of one name without FQNs) are the developer error
  `leyyo.core.contract.name-clash`; a name is never numbered (doc-t113, doc-t123). `names` shares one scope between
  the builders of one document. The error says where each type was met: the field
  (`at SaleDto.customer`), or the place given to `builder.at(place, build)` for a type met outside
  a field; the OpenAPI document gives the route (`at POST /invoices (InvoiceController.create)`,
  doc-t260).
- A field whose type allows `undefined` is optional; the others are `required`. On the input
  side a field with a `default` (`@Default` of `@leyyo/rule-pipe`) is optional too.
- Types, validators and pipes describe themselves through their named property `json-schema`:
  `Set<leyyo.core.PlainText>` is `{ type: 'array', uniqueItems: true, items: ... }`,
  `@Port()` adds `minimum: 1, maximum: 65535`.
- A keyword a rule gives wins over the field's own; the same keyword from two rules (two
  `pattern`s) goes into `allOf`. A validator without keywords (`@MaxWords(50)`) is listed in
  `x-leyyo.rules: [{ rule, options }]`; a pipe without keywords (a trim, a lower case) in
  `x-leyyo.pipes: [{ pipe, mode, options }]`, only on its own side (the input modes, or
  `response`; `log` pipes never), so one definition says what the server does to the value
  (doc-t55, doc-t170).
- The class rules of a DTO (`@RequiresAny(['email', 'phone'])` on the class, the `rules` of its
  record) go into the `allOf` of its object schema, each a schema of its own, so `required` of
  `RequiresEvery` never replaces the required fields; one without keywords is listed in
  `x-leyyo.rules` (doc-t226). `classRules(cls)` gives that part for an object written in place.
- A field that holds the state of a machine (a validator that gives the named property
  `state-machine`, `{ name, definition }`, as `@IsState` of `@leyyo/flow-fsm` does) keeps its
  `enum` of states and carries only the machine's name, `x-leyyo.stateMachine:
'velo.orders.OrderState'`. The machine is written once per document, keyed by its name:
  `machines` of the builder, at the root of `schemaOf`'s schema and under `components` of OpenAPI
  and AsyncAPI as `x-leyyo.stateMachines`, guards and actions by name
  (doc-t141, doc-t139).
  Two different machines of one name are `leyyo.core.contract.name-clash` (`machineNames` shares
  their scope between the builders of one document). Information, not validation.
- A DTO or a field marked `@Deprecated` of `@leyyo/core` is `deprecated: true` in its schema and in
  `docOf(cls, member?)`. A field of a DTO that is deprecated as a whole is not marked by that, and a
  DTO with a deprecated field is not deprecated itself.
- A literal or an enum with deprecated values (`defineLiteral(Items, fqn, { deprecated: { value:
{ since, removeIn, use? } } })` of `@leyyo/core`, `defineEnum` the same) keeps every value in its
  `enum` and lists the deprecated ones next to it in `x-leyyo.deprecatedValues`, in the order of
  the values, with a line in its description that
  viewers show. JSON Schema has `deprecated` only for a whole schema, never for one of its values,
  and an unknown keyword is an annotation in JSON Schema 2020-12 and an `x-` extension in OpenAPI
  3.1 and AsyncAPI 3.0. An enum keeps its wire values (numbers stay numbers):
  ```json
  "status": {
    "enum": ["active", "on-hold", "legacy-hold", "paused"],
    "description": "Where the order stands\n\nDeprecated values: \"legacy-hold\" (since 2.4, removed in 3.0; use on-hold), \"paused\" (since 2.5, removed in 3.0).",
    "x-leyyo": {
      "deprecatedValues": [
        { "value": "legacy-hold", "since": "2.4", "removeIn": "3.0", "use": "on-hold" },
        { "value": "paused", "since": "2.5", "removeIn": "3.0" }
      ]
    }
  }
  ```
  The field's own `@Description` comes first and the line of its type below it; without one the
  line is the description. A literal without deprecated values is as before.
- Scoped rules go where their part is: `@MinLength.items(3)` into `items`, `.keys(...)` into
  `propertyNames`, `.values(...)` into `additionalProperties`.
- The keys of a `Record` or a `Map` go into `propertyNames`, the values into
  `additionalProperties`: `Record<leyyo.core.LanguageCode, leyyo.core.PlainText>` allows the
  codes of `leyyo.core.LanguageCode` as keys (`{ en: 'Apple' }` is valid),
  `Record<leyyo.core.PlainText, leyyo.core.Integer>` any non-empty text. Keys are only allowed,
  never required (decided 2026-11-13; doc-t50): a translation lacks languages, and a type that needs every
  key (`Record<Weekday, Hours>`) is rare, so it writes a validator of its own.
- `direction: 'output'` describes what a client gets back; the default is `input`. Pipes add
  keywords only on their own side. `nameSuffix` (`.Response`) names the class definitions of a
  builder apart from those of another one of the same document.
- `@Pii` and `@Secret` add `x-leyyo.pii`; `@Exclude` and `@Secret` make a field `writeOnly`; a
  `@Secret` text has `format: 'password'`.
- Each side lists only its own fields: an `output` schema leaves out the `writeOnly` fields and an
  `input` one the `readOnly` fields (a validator that says `readOnly`), from `properties`,
  `required`, `fields()`, the object examples of the class and the samples.
  `keepOtherSide: true` keeps them, marked, for values that go both ways (AsyncAPI messages).
- A union of classes told apart by a field (`variants` of `@leyyo/core`) is `oneOf` its members.
  When every value of the field is a string (`type: 'car' | 'truck'`), the OpenAPI
  `discriminator` with its `mapping` comes next to it. The `discriminator` takes string values
  only, so a union told apart by a boolean (`{ ok: true; body } | { ok: false }`) or a number
  (`version: 1 | 2`) is `oneOf` alone: each member says its value with the `const` of its literal
  field, or with one added beside its schema. `hasDiscriminator: false` leaves the
  `discriminator` out for string values too (AsyncAPI, whose Schema Object has another
  `discriminator`). A union told apart by its keys is `oneOf` with each member's `required`.

## UI descriptor

`uiOf(cls)` gives the UI of a DTO, generated from its JSON Schema (`x-leyyo` included) with every
default resolved, so a front end shows a form, a list or a filter without reading JSON Schema. It
is generated, never written by hand; its types (`UiDescriptor`, `UiProperty`, ...) are in
`@leyyo/doc-types`.

```ts
const ui = uiOf(OrderDto);
// { formatVersion: 1, hash, name: 'velo.order.Order', layout: 'tabs', properties, groups, defs }
ui.properties['code'];
// { widget: 'text', title: { root: 'velo.order.Order', key: 'property.code' }, group: 'main',
//   isRequired: true, rules: { minLength: 1, maxLength: 20 }, filter: { ops: [...] } }
```

- A property (doc-t187): `widget` (the one of `@Widget({ type })`, else by the schema: `combo`
  for values, `multi-combo` for a list of values, `email`, `date-time`, `link`, ... by format,
  `password` or `secret` for a write-only field, `number`, `checkbox`, `tags` for texts,
  `table` for a list of DTOs, `group` for a DTO, `key-value` for a map, `ref` / `refs` for a
  relation); `title` and, when `@Widget` asks for them, `hint`, `info` and `placeholder` as
  text keys (`{ root: <DTO FQN>, key: 'property.<field>' }`, `#hint`, `#info`, `#placeholder`:
  the leyyo `txt` rule; never a text); `group` (`section`); `isRequired`, `isReadOnly`, `isWriteOnly`, `isNullable`;
  `rules` (`minLength`, `maximum`, `pattern`, `format`, ...); `options` of the widget;
  `values` (`items` and the `literal` whose texts name them); `item`, the FQN of the DTO it
  holds; `list` and `filter` from `x-leyyo` (absent where the field is not listed or filtered);
  `fallbackWidget`, only when `widget` is an added one: the widget of leyyo to show, without
  `options`, where the added one is not known (a password falls back to `password`).
- `modes` of a property gives all four modes, resolved (doc-t192): a `readOnly` field (set by
  the server) is `hidden` in `create` and `clone` and `read-only` in `edit`; a `writeOnly` one
  (a password) is `hidden` in `view`; `view` shows the others `read-only` and the other modes
  edit them; `@Widget({ modes })` wins. A field hidden in every mode is not in the form.
- `default` (doc-t210): the value a new record starts with, as JSON (a date as its ISO text): what
  the field's default pipes give (`@Default(x)`, `Integer<{ default: 10 }>`), else a fixed
  initializer (`x = 10`); one made per record (`id = randomUUID()`, `createdAt = new Date()`) is
  none. Absent on a read-only field and on a `PartialType`; the edit mode never fills it in.
- `transitions` (doc-t211): the map of `@Transitions` of `@leyyo/core` as it is (`{ draft:
['sent'], sent: ['done'], done: [] }`), so a front end offers only the moves from the stored
  state that the backend accepts (leyyo/entity-mono refuses the others).
- `valueType` (doc-t216): the JSON type of the value, always given: `string`, `number`, `integer`,
  `boolean`, `object` or `array` (a field of `unknown` is `object`); `null` is told by `isNullable`.
- `deprecatedValues` (doc-t216): the deprecated values of its literal or enum (also of the items of
  a list), `{ value, since?, removeIn?, use? }` in the order of the values, so a form keeps one a
  record holds and offers `use` for a new choice.
- `description` (doc-t217): the text key of what the field holds, `property.<field>#description`,
  when `@Widget({ description: true })` asks for it; a DTO's own, `meta.description`, when
  `@Widget({ form: { ..., description: true } })` does (on the descriptor and on each of `defs`).
- `fileFields` (doc-t218): on a wrapped file (`file`, `multi-file`), the FQN of the DTO of the
  values of its use (`x-leyyo.file.custom`, from `@FileRelation({ isWrapped: true, custom })` of
  `@leyyo/entity`), described in `defs`; an FQN that names no DTO is `leyyo.doc.ui-file-fields`.
- `validators` and `pipes` (doc-t214): the rules that JSON Schema has no keyword for
  (`x-leyyo.rules`: `{ rule, options? }`) and the pipes of the way in (`x-leyyo.pipes`:
  `{ pipe, mode, options? }`), in the order they run. A client runs those it knows by their FQN
  (trims a text as it is typed, checks a rule before the call) and skips the others; the backend
  checks and applies every one anyway.
- `options` (doc-t215): the options of the widget as `@Widget({ options })` gives them. Each widget
  reads its own keys (`WidgetOptionsMap` and `WidgetOptionsOf<'textarea'>` of `@leyyo/doc-types`,
  the keys at run time in `WIDGET_OPTION_KEYS`): `textarea` `{ minRows, maxRows, showCount }`,
  `code` `{ language, minLines, maxLines }`, `file` `{ accept, maxSizeBytes }`, and so on. What the
  descriptor says elsewhere is not an option: limits (`rules`), values, the placeholder, the target
  of a relation. With a `type`, `@Widget` refuses another key (`leyyo.doc.invalid-widget`) and
  TypeScript types the options; without one, `uiOf` checks them against the widget the field's type
  gives (`leyyo.doc.ui-widget-options`).
- `relation` (doc-t212): on a `ref` or `refs` field, the target entity's FQN, the kind
  (`many-to-one`, `one-to-one`, `many-to-many`, `one-to-many`) and the role (`parent`, `peer`), from
  `x-leyyo.relation` (`@Relation` of `@leyyo/entity`).
- `isKept` and `showIf` (doc-t213): `@Widget({ isKept: true })` keeps a field in the form without
  showing it (every mode `hidden`) and sends its value back with the record;
  `@Widget({ showIf: { field: 'kind', values: ['company'] } })` shows a field only while another
  field of the DTO has a value (any, without `values`). A `showIf` naming no other field of the DTO
  is the developer error `leyyo.doc.ui-show-if`.
- `isDerived` (doc-t225): `@Widget({ isDerived: true })` marks a field the backend computes (a
  rollup: the sum of the lines, a count, a total). The form builds no control for it and never
  sends it: `create`, `edit` and `clone` are `hidden`, `view` is `read-only`, the list shows it,
  and the property says `isDerived` and `isReadOnly`. `modes` still sets a mode
  (`{ edit: 'read-only' }`). With `isKept` it is `leyyo.doc.invalid-widget`, on a write-only field
  (`@Secret`) `leyyo.doc.ui-derived`.
- `card` (doc-t193): the places `@Widget({ card })` gives; when no field gives one, the default
  columns of the list (`list.isDefault`, `@InList` of `@leyyo/entity`) in their order: `title`,
  `subtitle`, then `body`.
- `layout` and `groups` come from `@Widget({ form })`: the groups of `sectionList` in its order,
  then the others of `groups`, then the other sections the fields name; `plain` without it. A
  group has its `title` (`section.<group>` below the DTO's FQN), its `order` among the groups of
  its `parent`, and a `layout` when it has groups inside (`plain` unless it says otherwise).
- The DTOs the fields hold are described once each in `defs`, by FQN.
- `hash` is the SHA-256 of the content: the same DTO gives the same hash (doc-t188).
- `leyyo ui` writes them from the built code: one `<fqn>.json` per DTO and entity, and an
  `index.json` (`{ formatVersion, items: [{ name, hash, file }] }`), into
  `src/assets/leyyo/ui/` of the types package (`workspaces/types`) of a monorepo, which front
  ends depend on, else of the project (`--out` for another folder); the files of DTOs that are
  gone (listed in the `index.json` of the last run) are removed (doc-t190, doc-t191); a file the
  command did not write stays, and an `index.json` of something else stops it (doc-t254, doc-t255). Commit the folder; `leyyo ui --check` fails when it is
  out of date. The package exports it with `"./ui/*": "./dist/assets/leyyo/ui/*"` (the command
  warns when a published package does not), so a front end imports `@velo/order-types/ui/velo.order.Order.json`.
- `widgets` of a property (doc-t195): the widgets it may be shown with, `widget` (the default)
  first. Only the one of `@Widget({ type })` when the DTO fixes it; else the ones its validators
  name in their schema part (`{ 'x-leyyo': { widgets: ['color', 'text'] } }`), else the ones of
  its type (`typeWidgets.define('leyyo.caller.CurrencyCode', ['currency', 'combo'])`), else the one
  of a leyyo rule on a text, before the other widgets of a text (doc-t259): `phone` for
  `@IsPhoneNumber`, `country` for `@IsCountry` and `currency` for `@IsCurrency` of `@leyyo/caller-geo` (not with another
  `code` than their default one),
  `language` for `@IsLanguage`, `color` for `@IsHexColor`, `cron` for `@IsCronExpression`, `time` for
  `@IsIsoTime`, `time-zone` for `@IsTimeZone` and `leyyo.core.TimeZone`, and only `password` for `@IsPassword`; else
  `WIDGET_CHOICES` of `@leyyo/doc-types` by the kind of its schema (`text`, `email`, `values`,
  `number`, `boolean`, `dto-list`, `ref`, ...).
- An overlay (`UiOverlay`, doc-t196, doc-t197) is how a designer changes the view of a DTO: a
  file next to its code, `src/assets/leyyo/ui-overlay/<fqn>.json` of the package of the DTO,
  committed and reviewed. `uiOf(cls, { overlays })` puts it on the descriptor (and on the ones in
  `defs`), and `hash` covers it; `leyyo ui` reads the overlays of the packages it describes
  (doc-t198).
  ```json
  {
    "formatVersion": 1,
    "name": "velo.order.Order",
    "layout": "stepper",
    "order": ["code", "customer"],
    "groups": { "address": { "parent": "main", "order": 0 } },
    "properties": {
      "note": { "widget": "markdown", "group": "address", "hint": null },
      "code": { "card": "title", "modes": { "edit": "read-only" } }
    }
  }
  ```
  It changes only how the DTO is shown: the layout, the order of the fields, the groups (their
  titles, places, parents and layouts, new ones too), and per field its widget (one of
  `widgets`), group, text keys (`title`, `hint`, `info`, `placeholder`; `null` removes one),
  default column (`list.isDefault`), card place and modes, each only narrower (`editable` to
  `read-only` or `hidden`). Any other key (`isRequired`, `rules`, `values`, `list.isSortable`,
  `filter`, ...), a wider mode, a widget the field does not allow, another DTO or version, a group
  inside an unknown one or inside itself is `leyyo.doc.ui-overlay`. Fields it names that the DTO
  no longer has, and overlays of DTOs that are gone, are left out with a warning.
- A DTO without an FQN is `leyyo.doc.ui-no-fqn`; a field of several types (a union other than
  with `null`) is `leyyo.doc.ui-union` (doc-t189).

## Samples

`SampleBuilder` makes a sample value of a schema a `SchemaBuilder` wrote, for the `example`s of a
document: `new SampleBuilder(schemas).of(schema, 'Orders.list.limit')`. The value looks random but
is seeded with its place, so it is the same in every build (`seed` changes it; `'random'` gives
new values each time, for mocks).

For tests and mock servers, `sampleOf(CreateOrderDto)` gives a sample of a type in one call,
typed as the class (by FQN, `sampleOf('velo.orders.CreateOrderDto')`, it is `unknown`): a
plain object, the way it arrives in a request, the same on every call; `{ seed: 'random' }` gives
new ones.

- The developer's `@Example` comes first; on a class it is an object, and the fields it leaves
  out are filled. On an array field, examples that are not arrays are its items.
- Then the samples of the validators and types: their named property `sample` gives
  `{ values: [...] }`, next to `json-schema`. Then the standard formats (`uuid`, `email`,
  `date-time`, `ipv4`, ...; reserved names such as `example.com` only), `const` and `enum`. A
  value listed in `x-leyyo.deprecatedValues` is never picked, unless only such values are left (doc-t155).
- Last the type with its limits: numbers inside `minimum` / `maximum` (and the exclusive ones) on
  `multipleOf`, texts inside `minLength` / `maxLength`, arrays with 1 or 2 items inside
  `minItems` / `maxItems` (unique with `uniqueItems`), one branch of a union, every property of an
  object. A class met again inside itself is left out.
- A `@Secret` field is `****` (or `minLength` stars).

The details are in `docs/design.md` of the repository.

## Hub

`apiDocHub.join()` registers the `api-doc` area on the hub of `@leyyo/core`: at start every API
document of the service (OpenAPI, AsyncAPI) goes upstream as `api-doc.declared`
(`{ service, documents: [{ name, tech, mediaType, path, document }] }`), so the central
application shows the routes and the events of every service in one place, and who writes and
who reads a topic across them. Nothing goes up without a document; a large document needs a hub
transport that takes its size. Before it builds a document the declaration calls the provider's
`prepare()`, which loads what the document describes but has not loaded yet: the lazy classes
(`@Lazy()` of `@leyyo/core`: the controllers of the OpenAPI document, the listeners, workers and
subscribers of the AsyncAPI one). One that fails to load is left out and logged. A provider of
its own overrides `prepare()` (it answers `{ isPartial }`); the served route calls it too.

### `leyyo sync schema`

With this package in the project (`leyyo add @leyyo/doc --dev`), `leyyo sync schema` of the CLI registers
the schemas of the exported DTOs and entities with a server, made from the built code (`leyyo build`
first); `leyyo sync schema --out schemas.json` writes them to a file and calls no server. A definition is
`{ kind, schema }` by the FQN of its class (doc-t263): `dto` or `entity`, and a schema that stands alone,
with its `$defs` and the fields of both sides. A class without an FQN is left out.

## CLI entries

A documentation package brings its commands to the leyyo CLI (the leyyo rules `prd.4.2` and `cli.4`): it
declares them under `leyyo.cli` of its package.json, and the CLI, which finds it among the project's
dependencies, runs the entry in a process of its own in the project's folder, so the project's
`@leyyo/core` holds the registry. The contract is in the README of `@leyyo/cli-runner` ("What packages
bring"). `apiDocCli` is what such an entry uses: `request()` (from the JSON file named by the first
argument of the entry: the command, its words and options, the definitions the CLI read from the
sources and the project's name, version and description), `load(request, kinds)` (imports the built
files of those definitions), `docOptions(request)`, `flag(request, name)` and `write(request,
document)`. `@leyyo/doc` itself brings the command `leyyo ui` (see "UI descriptor") and the kind `schema`
of `leyyo sync`.

## Serving

The providers and the viewers serve their documents and pages through the HTTP server only when
`apiDocServing.isServed()` says so:

| Key                 | Default                                                                               |
| ------------------- | ------------------------------------------------------------------------------------- |
| `API_DOC_IS_SERVED` | unset: on only on a developer machine (`IS_LOCAL`) or in `development` (`DEPLOY_ENV`) |

When it is off, a document with a path is still built (`document()`, the hub, the CLI) but no
route is added. When it is on, every request of a document or a viewer runs the application's
`http` middleware first (`pipeline.use(...)`: authentication, caller checks), as a controller's
route does; a refusal is answered with its error (401, 403, ...).

**Breaking (security default):** before, the documents and viewers were served in every
environment and ran no middleware of the application. Set `API_DOC_IS_SERVED=true` to serve them
in production, behind the application's middleware.

## Providers

A provider extends `ApiDocProvider` and its setup `ApiDocSetup` (`.doc({ path, title, version,
description })`); left out, `title` is the application's full package name, `version` its
package version and `description` the `TITLE` of the config, else its package.json `description`.
The area holds several providers, one per format, named after the format.

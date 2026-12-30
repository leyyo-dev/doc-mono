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
   ░██
░████████░██    ░██░████████  ░███████  ░███████
   ░██   ░██    ░██░██    ░██░██    ░██░██
   ░██   ░██    ░██░██    ░██░█████████ ░███████
   ░██   ░██   ░███░███   ░██░██              ░██
    ░████ ░█████░██░██░█████  ░███████  ░███████
                ░██░██
          ░███████ ░██
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 doc
🟩 types
🟩 json-schema
🟩 stable

🟦 typescript

🟥 x-js-component
🟥 x-mr-child

Stability: stable — follows semantic versioning from 1.0.

The types of the Leyyo API documents that a front end reads, without Node.js or the core: the
`x-leyyo` keyword of JSON Schema and OpenAPI, the widgets of form fields and the layouts of forms.
`@leyyo/doc` re-exports all of them, so a backend imports them from there.

```ts
import {
  LEYYO_KEYWORD,
  WidgetTypeItems,
  type FieldWidget,
  type LeyyoKeywordObject,
} from '@leyyo/doc-types';

const extension = schema[LEYYO_KEYWORD] as LeyyoKeywordObject | undefined;
const widget = extension?.widget as FieldWidget | undefined;
```

- `LEYYO_KEYWORD` is `x-leyyo`, the one custom keyword of leyyo in JSON Schema, OpenAPI and
  AsyncAPI. `LeyyoKeywordObject` is its object: `widget` of `@leyyo/doc`, open for the properties
  of other packages (`relation` and `filter` are in `@leyyo/entity-types`).
- `FieldWidget` is `x-leyyo.widget` of a field: `type` (a `WidgetType`), `options`, `section`,
  `hint`, `info`, `placeholder` (each `true`: its text is in the texts of the DTO), `modes`,
  `card`. `FormWidget` is the one of a DTO: `{ form: { sections, sectionList?, groups? } }`, a
  `FormGroup` (`{ parent?, layout? }`) per section inside another.
- `WIDGET_CHOICES` / `WidgetKind`: the widgets a field may be shown with by the kind of its
  schema, the default first, for the types that name none. `UiProperty.widgets` lists the ones
  of a field.
- `UiOverlay`, `UiOverlayGroup`, `UiOverlayProperty`: the changes of a designer to a descriptor
  (`src/assets/leyyo/ui-overlay/<fqn>.json`), only how a DTO is shown.
- `UiMode` / `UiModeItems` (`create`, `edit`, `view`, `clone`), `UiAccess` / `UiAccessItems`
  (`editable`, `read-only`, `hidden`), `CardSlot` / `CardSlotItems` (`title`, `subtitle`,
  `body`, `badge`, `media`).
- `WidgetName`: every widget a field may name, one of leyyo (`WidgetType`) or an added one
  (`CustomWidgetType`, `acme.rating`: `widgetTypes.define` of `@leyyo/doc`). A front end that does
  not know `UiProperty.widget` shows `fallbackWidget`, always one of leyyo, without the options.
- `WidgetType` / `WidgetTypeItems`: the widgets of leyyo a field may name (`text`, `combo`, `multi-money`,
  ...). The `-wide` widgets (`money-wide`, `unit-wide`, `date-wide`, `fiscal-wide`) take one value,
  `MoneyWide`, `UnitWide`, `DateWide` or `FiscalWide` of `@leyyo/caller-types`, whose `values` the
  backend fills on save in the currencies, units, time zones or countries (their fiscal periods)
  of the widget's `selected` option; `fiscal-wide` takes `country` too, the country of a new value; `date-wide` and `fiscal-wide` take `lookup`, the FQN of a lookup of time zones or countries a box beside the value picks from (doc-t224); the front end converts nothing and leaves `values`
  out when the value changes. `FormLayout` / `FormLayoutItems`: how a form shows its sections (`plain`, `tabs`,
  `accordion`, `stepper`, `anchor`).
- The package imports only its own files (doc-t183), so it builds for a browser as it is; the
  FQNs of the literals (`leyyo.doc.WidgetType`, `leyyo.doc.FormLayout`) and their texts are set by
  `@leyyo/doc`.

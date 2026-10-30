# Validators and pipes in the API document

Where each decorator of the earlier `@leyyo/validator-mfu` and `@leyyo/pipe-mfu` (folders
`zz-validator-mfu`, `zz-pipe-mfu`) goes in the JSON Schema of a field. When they move to
leyyo/core, each one gives these keywords as its named properties (`getNamedProperties`); what a validator gives wins over what the
field already has (see `todo.md`).

## What the named properties need

- **The field's type.** One decorator gives other keywords per type: `NotEmpty` is `minLength: 1`
  on a string, `minItems: 1` on an array, `minProperties: 1` on an object. So the decorator gets the
  field's schema (or type node) next to its options.
- **The direction.** Pipes that run on the input change what a client may send; pipes that run on
  the answer (`dir: 'r'`) change what it gets back. Validators only touch the input. A class whose
  input and answer differ needs two definitions (`OrderDto` and `OrderDto.Response`); today the
  builder writes one.
- **Static values only.** A `CallValue` is a value or a function run at every call; only a value
  can be written. A function gives nothing (or `x-leyyo-rules` without params).
- **Conditions.** A rule with `when` does not always run; it is never written as a keyword, only
  listed in `x-leyyo-rules` with `conditional: true`.
- **What JSON Schema cannot say** (words, lines, relative dates, classes) goes to
  `x-leyyo-rules: [{ name: 'MaxWords', params: { maxWords: 50 } }]`, so clients and UIs still see
  it. Negations use `not`.

## Validators

### Type (`type/*`)

The field's own type usually says these already; `weak: true` (castable values allowed) changes
nothing in the document, which shows the type after casting.

| Decorator           | Keywords                                    |
| ------------------- | ------------------------------------------- |
| `IsString`          | `type: 'string'`                            |
| `IsInteger`         | `type: 'integer'`                           |
| `IsNumber`          | `type: 'number'`                            |
| `IsBoolean`         | `type: 'boolean'`                           |
| `IsArray`           | `type: 'array'`                             |
| `IsSet`             | `type: 'array', uniqueItems: true`          |
| `IsObject`, `IsMap` | `type: 'object'`                            |
| `IsDate`            | `type: 'string', format: 'date-time'`       |
| `IsSimpleDate`      | `type: 'string', format: 'date'`            |
| `IsTime`            | `type: 'string', format: 'time'`            |
| `IsUuid`            | `type: 'string', format: 'uuid'`            |
| `IsRegexp`          | `type: 'string', format: 'regex'`           |
| `IsBuffer`          | `type: 'string', contentEncoding: 'base64'` |

### General (`general/*`)

| Decorator  | Keywords                                                                 |
| ---------- | ------------------------------------------------------------------------ |
| `NotNull`  | required; `null` left out of the type                                    |
| `IsNull`   | `const: null`                                                            |
| `NotEmpty` | required, and by type: `minLength: 1`, `minItems: 1`, `minProperties: 1` |
| `IsEmpty`  | by type: `maxLength: 0`, `maxItems: 0`, `maxProperties: 0`               |

### Numbers (`number/*`, `primitive/*`)

| Decorator                           | Keywords                                                    |
| ----------------------------------- | ----------------------------------------------------------- |
| `Min(v)`, `GreaterThanOrEqualTo(v)` | `minimum: v`                                                |
| `Max(v)`, `LessThanOrEqualTo(v)`    | `maximum: v`                                                |
| `GreaterThan(v)`                    | `exclusiveMinimum: v`                                       |
| `LessThan(v)`                       | `exclusiveMaximum: v`                                       |
| `Between([a, b])`                   | `minimum: a, maximum: b`                                    |
| `NotBetween([a, b])`                | `anyOf: [{ exclusiveMaximum: a }, { exclusiveMinimum: b }]` |
| `IsPositive` / `IsNegative`         | `exclusiveMinimum: 0` / `exclusiveMaximum: 0`               |
| `NotNegative` / `NotPositive`       | `minimum: 0` / `maximum: 0`                                 |
| `IsDivisibleBy(m)`                  | `multipleOf: m`                                             |
| `NotDivisibleBy(m)`                 | `not: { multipleOf: m }`                                    |
| `IsEven` / `IsOdd`                  | `multipleOf: 2` / `not: { multipleOf: 2 }`                  |

The comparisons on strings, bigints and dates (`GreaterThan('m')`, `Between([d1, d2])`) have no
keyword: `x-leyyo-rules`.

### Any value (`primitive/*`)

| Decorator                      | Keywords                               |
| ------------------------------ | -------------------------------------- |
| `Equals(v)` / `NotEqual(v)`    | `const: v` / `not: { const: v }`       |
| `IsIn(seeds)` / `NotIn(seeds)` | `enum: seeds` / `not: { enum: seeds }` |

### Strings (`string/*`)

`esc(x)` is `x` with the regular expression characters escaped.

| Decorator                                      | Keywords                                                                                 |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `MinLength(n)` / `MaxLength(n)`                | `minLength: n` / `maxLength: n`                                                          |
| `BetweenLength([a, b])`                        | `minLength: a, maxLength: b`                                                             |
| `Matches(p)`                                   | `pattern: p` (a `RegExp`'s source); flags such as `i` cannot be written: `x-leyyo-rules` |
| `NotMatch(p)`                                  | `not: { pattern: p }`                                                                    |
| `StartsWith(s)` / `NotStartWith(s)`            | `pattern: '^esc(s)'` / in `not`                                                          |
| `EndsWith(s)` / `NotEndWith(s)`                | `pattern: 'esc(s)$'` / in `not`                                                          |
| `Contains(s)` / `NotContain(s)`                | `pattern: 'esc(s)'` / in `not`                                                           |
| `CharAt([c, i])` / `NotCharAt([c, i])`         | `pattern: '^.{i}esc(c)'` / in `not`                                                      |
| `IsTrimmed(type)`                              | `pattern`: `^\S` (start), `\S$` (end), both, or empty allowed                            |
| `SingleLine` / `Multiline`                     | `pattern: '^[^\n]*$'` / `pattern: '\n'`                                                  |
| `NoTabs` / `NoWhitespace`                      | `pattern: '^[^\t]*$'` / `pattern: '^\S*$'`                                               |
| `NoEmptyLines`                                 | `not: { pattern: '\n\s*\n' }`                                                            |
| `MinWords`, `MaxWords`, `MinLines`, `MaxLines` | `x-leyyo-rules`                                                                          |

### Arrays and objects (`object/*`)

| Decorator                       | Keywords                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------- |
| `MinItems(n)` / `MaxItems(n)`   | `minItems: n` / `maxItems: n` (on an object: `minProperties` / `maxProperties`) |
| `NotDuplicated`                 | `uniqueItems: true`; with a predicate (unique by a key) `x-leyyo-rules`         |
| `ContainsAny(seeds)`            | `contains: { enum: seeds }`                                                     |
| `ContainsEvery(seeds)`          | `allOf: seeds.map((s) => ({ contains: { const: s } }))`                         |
| `NotContainAny(seeds)`          | `items: { not: { enum: seeds } }`                                               |
| `NotContainEvery(seeds)`        | `not: { allOf: ... }` of `ContainsEvery`                                        |
| `RequiresEvery(keys)`           | `required: keys`                                                                |
| `RequiresAny(keys)`             | `anyOf: keys.map((k) => ({ required: [k] }))`                                   |
| `BanKeysEvery(keys)`            | `not: { required: keys }`                                                       |
| `BanKeysAny(keys)`              | `not: { anyOf: keys.map((k) => ({ required: [k] })) }`                          |
| `IsInstanceOf`, `NotInstanceOf` | classes are not data: `x-leyyo-rules`                                           |

### Dates (`date/*`)

| Decorator                                  | Keywords                                                                         |
| ------------------------------------------ | -------------------------------------------------------------------------------- |
| `MinDate(d)` / `MaxDate(d)`                | no standard keyword (`formatMinimum` of ajv is not JSON Schema): `x-leyyo-rules` |
| `After`, `Before`, `InRange`, `NotInRange` | relative to now: `x-leyyo-rules`                                                 |

## Pipes

Pipes change the value instead of refusing it. On the input they widen what a client may send and
never limit it; on the answer they describe what comes back.

| Pipe                                                                                                                                                                                                                              | Input                                                                       | Answer                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `Default(v)`                                                                                                                                                                                                                      | `default: v`; the field is not required                                     | the field is always there                                                           |
| `ToInteger`, `ToNumber`, `ToBoolean`, `ToDate`, ... (`type/*`)                                                                                                                                                                    | the canonical type; the accepted spellings (`'12'`) only in `x-leyyo-rules` | the type                                                                            |
| `FromJsonString`                                                                                                                                                                                                                  | `type: 'string', contentMediaType: 'application/json'`                      | the parsed type                                                                     |
| `ToJsonString`                                                                                                                                                                                                                    | the type                                                                    | `type: 'string', contentMediaType: 'application/json'`                              |
| `Split(sep)`                                                                                                                                                                                                                      | `type: 'string'`                                                            | `type: 'array'`                                                                     |
| `CropMin(v)` / `CropMax(v)`                                                                                                                                                                                                       | nothing (values are corrected, never refused)                               | `minimum: v` / `maximum: v`                                                         |
| `CropLength(n)`                                                                                                                                                                                                                   | nothing                                                                     | `maxLength: n`                                                                      |
| `CropSize(n)`                                                                                                                                                                                                                     | nothing                                                                     | `maxItems: n`                                                                       |
| `Substring([a, b])`                                                                                                                                                                                                               | nothing                                                                     | `maxLength: b - a`                                                                  |
| `PadStart([n, c])`, `PadEnd([n, c])`                                                                                                                                                                                              | nothing                                                                     | `minLength: n`                                                                      |
| `AppendStart(s)` / `AppendEnd(s)`                                                                                                                                                                                                 | nothing                                                                     | `pattern: '^esc(s)'` / `pattern: 'esc(s)$'`                                         |
| `Trim(type)`                                                                                                                                                                                                                      | nothing                                                                     | the `pattern` of `IsTrimmed(type)`                                                  |
| `Unique`                                                                                                                                                                                                                          | nothing                                                                     | `uniqueItems: true`                                                                 |
| `Floor`, `Round`, `Trunc`                                                                                                                                                                                                         | nothing                                                                     | `type: 'integer'`                                                                   |
| `Lowercase`, `Uppercase`, `Replace`, `Extract`, `RemoveTabs`, `StripEmptyLines`, `Divide`, `Multiply`, `Plus`, `Minus`, `AddItems`, `AddKeys`, `RemoveItems`, `RemoveKeys`, `Sort`, `SortedKeys`, `ToNamedObject`, `ToBareObject` | nothing                                                                     | `x-leyyo-rules` where it helps (`Lowercase`: `pattern: '^[^A-Z]*$'` only for ASCII) |

## Found while reading

Some JSDoc texts of the earlier packages are wrong; fix them when the decorators move:

- `Max` says "greater than or equal to", `Min` "less than or equal to" (swapped).
- `GreaterThanOrEqualTo`, `LessThan`, `LessThanOrEqualTo`, `EndsWith`, `StartsWith`,
  `NotEndWith`, `NotStartWith` say "Checks if size exceeds max limit".
- `RequiresEvery` says "does not contain"; `MinWords` says "shorter than"; `NotEqual` and
  `NotCharAt` say the opposite of what they check.
- `IsInstanceOf`, `NotInstanceOf`, `NotDuplicated` and the `object/*` pipes carry the text of
  `ContainsEvery`.

## Read from the code (partial)

The tables above come from the names and the JSDoc; the code of `type/*`, `general/*`,
`number/*` and `primitive/*` was read so far and differs in places. Each validator runs only when
its `is(data)` passes; otherwise it is skipped, not failed.

- `type/*`: skipped for empty values (`is: !$is.empty(data)`); `weak` lets castable values pass.
- `IsEmpty`: only strings and objects; a string passes when it is blank after `trim` (whitespace
  is empty), an object or array when its size is 0.
- `NotEmpty`: also refuses a blank string (whitespace only): `minLength: 1` is not enough, it needs
  `pattern: '\S'`.
- `IsNull` / `NotNull`: work on `$is.empty` (null or undefined).
- `IsEven` checks `data % 2 === 1`, so negative odd numbers (`-3 % 2 === -1`) pass: a bug.
- `IsDivisibleBy`, `NotDivisibleBy`: no check at all when `mod` is not an integer or is 0; values
  that are not integers are skipped, not refused.
- `Min` / `Max`: inclusive, as their names say (the JSDoc is swapped, the code is right).
- `Between`, `NotBetween`, `GreaterThan`, `LessThan` and the `...OrEqualTo` ones: when the value
  and the limit have different types (a string value, a number limit) nothing is checked; dates
  only in `Between` / `NotBetween`.
- `IsIn`, `NotIn`: `is: (data) => $is.empty(data)` runs them only for empty values, so a filled
  value is never checked: a bug (the `!` is missing).
- `Equals`, `NotEqual`: compare deeply (maps as objects, sets as arrays), dates by time, bigints
  as text; different types are skipped.

Not read yet: `string/*`, `object/*`, `date/*` and the pipes.

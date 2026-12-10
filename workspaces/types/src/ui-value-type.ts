// leyyo-define:literal
const ITEMS = ['string', 'number', 'integer', 'boolean', 'object', 'array'] as const;
/**
 * The JSON type of a property's value (doc-205), for editors that check a typed value (a YAML
 * editor): the type of its schema; `null` is told by `isNullable`.
 */
export type UiValueType = (typeof ITEMS)[number];
/** Every value type of a property. */
export const UiValueTypeItems: readonly [UiValueType, ...UiValueType[]] = ITEMS;

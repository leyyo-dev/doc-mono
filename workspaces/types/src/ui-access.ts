// leyyo-define:literal
const ITEMS = ['editable', 'read-only', 'hidden'] as const;
/** What a mode of a form does with a field: lets it be edited, only shows it, or leaves it out. */
export type UiAccess = (typeof ITEMS)[number];
/** Every access of a field in a mode. */
export const UiAccessItems: readonly [UiAccess, ...UiAccess[]] = ITEMS;

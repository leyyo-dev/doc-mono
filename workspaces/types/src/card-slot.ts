// leyyo-define:literal
const ITEMS = ['title', 'subtitle', 'body', 'badge', 'media'] as const;
/**
 * The place of a field on the card of a list (the list on a small screen): the title, the line
 * under it, the lines of the body, a badge in a corner, or the picture.
 */
export type CardSlot = (typeof ITEMS)[number];
/** Every place of a field on a card. */
export const CardSlotItems: readonly [CardSlot, ...CardSlot[]] = ITEMS;

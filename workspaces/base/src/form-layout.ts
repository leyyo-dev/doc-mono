// leyyo-define:literal
const ITEMS = ['plain', 'tabs', 'accordion', 'stepper', 'anchor'] as const;
/**
 * How a form shows the sections of its fields (`@Widget({ form: { sections } })`): one after the
 * other without titles (`plain`), as tabs, as an accordion, as the steps of a stepper, or one
 * page with a link to each section (`anchor`).
 */
export type FormLayout = (typeof ITEMS)[number];
/** Every layout of the sections of a form. */
export const FormLayoutItems: readonly [FormLayout, ...FormLayout[]] = ITEMS;

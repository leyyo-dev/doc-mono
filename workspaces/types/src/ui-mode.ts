// leyyo-define:literal
const ITEMS = ['create', 'edit', 'view', 'clone'] as const;
/**
 * A mode of the form of a DTO, one per page of the CRUD routes: `create` (`/x/add`), `edit`
 * (`/x/edit/:id`), `view` (`/x/view/:id`) and `clone` (`/x/clone/:id`).
 */
export type UiMode = (typeof ITEMS)[number];
/** Every mode of a form. */
export const UiModeItems: readonly [UiMode, ...UiMode[]] = ITEMS;

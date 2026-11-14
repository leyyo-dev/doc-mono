// samet-define:literal
const ITEMS = ['broker', 'queue', 'pubsub', 'mqtt', 'ws'] as const;
/** The messaging areas the document reads, and the WebSocket server. */
export type AsyncApiArea = (typeof ITEMS)[number];
/** Every area the document reads. */
export const AsyncApiAreaItems: readonly [AsyncApiArea, ...AsyncApiArea[]] = ITEMS;

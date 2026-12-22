import type { Item } from './catalog';

/** One model (or a private design: the same shape) from the website's own record of it. */
export function feedItem(raw: unknown, site: string, card?: boolean): Item;

import lists from '@/assets/also.json';

/** What people who bought one also bought, best first, from our own Etsy orders (scripts/also.mjs). */
const ALSO: Record<string, string[] | undefined> = lists;

export const boughtWith = (slugs: string[]) => slugs.flatMap(s => ALSO[s] ?? []);

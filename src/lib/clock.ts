import { useSyncExternalStore } from 'react';

type Style = 'light' | 'dark';
let now: Style | undefined;
const waiting = new Set<() => void>();

/** The colour of the clock and battery over the tabs. A screen inside a tab can't set its own (react-native-screens only asks
 *  the outermost one), so the 3D says what goes with its wall, and any other screen in a tab puts it back (undefined). */
export function setClock(style: Style | undefined) {
  if (style === now) return;
  now = style;
  waiting.forEach(tell => tell());
}

export const useClock = () => useSyncExternalStore(tell => { waiting.add(tell); return () => { waiting.delete(tell); }; }, () => now);

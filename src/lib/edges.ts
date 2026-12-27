import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** What's clear at the sides: of the notch when a phone's turned, and of the column where iPhone Duo keeps its clock, tabs and buttons.
 *  room: how wide that leaves. column: how wide that column is when it's on the right, over what's under it. side: there's space for the choices beside the 3D. low: an iPhone on its side. short: a Duo shut and on its side, where the column hasn't the height for everything. For pages as wide as the window: a sheet has edges of its own. */
export function useEdges() {
  const { width, height, fontScale } = useWindowDimensions(), { left, right } = useSafeAreaInsets();
  const low = Platform.OS === 'ios' && width > height && height < 500;
  const column = Platform.OS === 'ios' && !low && right > left ? right : 0;
  return { width, height, fontScale, left, right, column, room: width - left - right, side: width > 700 || width > height, low, short: low && left !== right };
}

/** For what's in a page of words: not too wide to read, and clear at the sides. */
export function usePage() {
  const { left, right } = useEdges();
  return { width: '100%', maxWidth: 700 + left + right, alignSelf: 'center', paddingVertical: 16, paddingLeft: 16 + left, paddingRight: 16 + right } as const;
}

/** How many across, and how wide that makes each. The width's set so the last row's cards don't stretch. small: more of them, for looking over the lot. */
export function useColumns(small?: boolean) {
  const { room, left, right, fontScale } = useEdges(), gap = small ? 10 : 16, big = Math.max(1, fontScale);
  // on a big screen an even number of small ones, not lots of tiny ones
  const cols = Math.max(small ? (fontScale > 2 ? 1 : fontScale > 1.15 ? 2 : 3) : fontScale > 1.5 ? 1 : 2, small && room > 700 ? 2 * Math.floor(room / 285 / big) : Math.floor(room / (small ? 130 : 200) / big));
  return { cols, gap, wide: (room - 32 - gap * (cols - 1)) / cols, page: { paddingLeft: 16 + left, paddingRight: 16 + right }, across: { marginLeft: -16 - left, marginRight: -16 - right } };
}

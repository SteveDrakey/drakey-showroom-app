import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** What's clear at the sides: of the notch when a phone's turned, and of the column where iPhone Duo keeps its clock, tabs and buttons.
 *  room: how wide that leaves. side: there's space for the choices beside the 3D. For pages as wide as the window: a sheet has edges of its own. */
export function useEdges() {
  const { width, height, fontScale } = useWindowDimensions(), { left, right } = useSafeAreaInsets();
  return { width, height, fontScale, left, right, room: width - left - right, side: width > 700 || width > height };
}

/** For what's in a page of words: not too wide to read, and clear at the sides. */
export function usePage() {
  const { left, right } = useEdges();
  return { width: '100%', maxWidth: 700 + left + right, alignSelf: 'center', paddingVertical: 16, paddingLeft: 16 + left, paddingRight: 16 + right } as const;
}

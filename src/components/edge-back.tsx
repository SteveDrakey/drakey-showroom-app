import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

const FAR = 60;

/** The left edge of something that moves sideways itself (a row of cards, a map), kept clear for the swipe back: a finger that comes in from there is going back. Goes last, over it, in a View of their own. */
export function EdgeGap() {
  return Platform.OS === 'ios' && <View collapsable={false} accessible={false} style={[styles.edge, styles.gap]} />;
}

/** A swipe in from the left edge closes the page, the same as its Close button. For the ones that cover the whole screen: iOS only gives a swipe back to pages with a Back button. Android's own works everywhere, so there's nothing there. Goes last, over what's on the page. */
export function EdgeBack() {
  const router = useRouter(), from = useRef<number | null>(null);
  return Platform.OS === 'ios' && (
    <View accessible={false} testID="edge" style={styles.edge} onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
      onResponderGrant={e => { from.current = e.nativeEvent.pageX; }}
      onResponderMove={e => { if (from.current !== null && e.nativeEvent.pageX - from.current > FAR) { from.current = null; router.back(); } }} />
  );
}

const styles = StyleSheet.create({ edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 24 }, gap: { width: 20 } });

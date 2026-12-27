import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { StyleSheet, View } from 'react-native';

const FAR = 60;

/** A swipe in from the left edge closes the page, the same as its Close button. For the ones that cover the whole screen: iOS only gives a swipe back to pages with a Back button. Goes last, over what's on the page. */
export function EdgeBack() {
  const router = useRouter(), from = useRef<number | null>(null);
  return (
    <View accessible={false} testID="edge" style={styles.edge} onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
      onResponderGrant={e => { from.current = e.nativeEvent.pageX; }}
      onResponderMove={e => { if (from.current !== null && e.nativeEvent.pageX - from.current > FAR) { from.current = null; router.back(); } }} />
  );
}

const styles = StyleSheet.create({ edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 24 } });

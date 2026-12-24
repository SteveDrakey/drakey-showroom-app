import { useRef, useState, type ReactNode } from 'react';
import { PanResponder, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderHeight } from 'expo-router/react-navigation';

import { C } from '@/lib/theme';

const PEEK = 74;   // its heading and the top of its pictures
const PULL = 50;   // how far past the top a pull has to go to put it away
const SNAP = { damping: 32, stiffness: 320, mass: 1, overshootClamping: true };

/** 3D above, choices below; side by side where there's room (iPad, and iPhone on its side).
 *  Below, it slides down until only its head shows, so the 3D gets the screen: drag the head, tap the grabber or pull down past the top, as with
 *  Apple's own sheets. The 3D is laid out again as it goes, and keeps all of the model in view (StageView.swift, layoutSubviews).
 *  head: what stays. more: further down, peeking up from the bottom so the 3D keeps its room. fixed: it's needed, so it doesn't slide. */
export function Split({ stage, head, children, more, fixed }: { stage: ReactNode; head: (open: boolean, show: () => void) => ReactNode; children: ReactNode; more?: ReactNode; fixed?: boolean }) {
  const [rest, setRest] = useState(0);
  const { width, height } = useWindowDimensions();
  const inset = useSafeAreaInsets(), bar = useHeaderHeight();
  // on Android the bars are above and below all this, not over it
  const ios = Platform.OS === 'ios', top = ios ? Math.max(bar, inset.top) : 0, [room, setRoom] = useState(0);
  const side = width > 700 || width > height, still = side || !!fixed;
  const [want, setWant] = useState(true), open = want || still;
  const [tall, setTall] = useState(0), [kept, setKept] = useState(0), under = Math.max(tall - kept - inset.bottom, 0);
  const down = useSharedValue(0);   // 0 showing, 1 away
  const slide = useAnimatedStyle(() => ({ marginBottom: still ? 0 : -down.value * under }), [still, under]);
  const fade = useAnimatedStyle(() => ({ opacity: still ? 1 : 1 - Math.min(down.value * 1.4, 1) }), [still]);
  const move = (to: boolean, speed = 0) => { setWant(to); down.value = withSpring(to ? 0 : 1, { ...SNAP, velocity: speed }); };

  const now = useRef({ under, open, move });
  now.current = { under, open, move };
  const [drag] = useState(() => {
    let from = 0;   // caught on its way, it goes on from there
    const at = (dy: number) => Math.min(Math.max(from + dy / Math.max(now.current.under, 1), 0), 1);
    // where it would drift to if they let go decides it, not where it is
    const end = (dy: number, vy: number) => now.current.move(at(dy + vy * 180) < 0.5, (vy * 1000) / Math.max(now.current.under, 1));
    return PanResponder.create({
      // a tap still goes to what's under the finger
      onMoveShouldSetPanResponderCapture: (_, g) => now.current.under > 0 && Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => { from = down.value; },
      onPanResponderMove: (_, g) => { down.value = at(g.dy); },
      onPanResponderRelease: (_, g) => end(g.dy, g.vy),
      onPanResponderTerminate: () => now.current.move(now.current.open),
      onPanResponderTerminationRequest: () => false,
    });
  });

  return (
    <View onLayout={ios ? undefined : e => setRoom(e.nativeEvent.layout.height)} style={{ flex: 1, flexDirection: side ? 'row' : 'column', backgroundColor: C.bg, overflow: 'hidden' }}>
      <View style={{ flex: 1 }}>{stage}</View>
      <Animated.View onLayout={e => setTall(e.nativeEvent.layout.height)} style={[styles.panel, side ? { width: Math.min(380, width * 0.46) } : [styles.sheet, { maxHeight: (ios ? height : room || height * 0.75) * 0.62 }, slide]]}>
        <SafeAreaView edges={side ? ['bottom', 'right'] : ['bottom']} style={[{ flexShrink: 1 }, side && { flex: 1, paddingTop: top }]}>
          <View {...(still ? {} : drag.panHandlers)} onLayout={e => setKept(e.nativeEvent.layout.height)} style={styles.head}>
            {still ? <View style={{ height: 18 }} /> : (
              <Pressable accessibilityRole="button" accessibilityLabel="Options" accessibilityState={{ expanded: open }} accessibilityHint={open ? 'Puts them away, for a bigger view of the model' : 'Brings them back'} onPress={() => move(!open)} style={styles.grab}>
                <View style={styles.bar} />
              </Pressable>
            )}
            {head(open, () => { if (!open) move(true); })}
          </View>
          <Animated.View style={[{ flexShrink: 1 }, fade]} pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
            <ScrollView alwaysBounceVertical={!still} onScrollEndDrag={e => { if (!still && e.nativeEvent.contentOffset.y < -PULL) move(false); }} style={more && rest && !side ? { maxHeight: rest + PEEK } : undefined}>
              <View style={styles.body} onLayout={e => setRest(e.nativeEvent.layout.height)}>{children}</View>
              {rest > 0 && more && <View style={{ paddingBottom: 20 }}>{more}</View>}
            </ScrollView>
          </Animated.View>
        </SafeAreaView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: C.bg }, sheet: { marginTop: -24, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderCurve: 'continuous', overflow: 'hidden' },
  head: { paddingHorizontal: 16, paddingBottom: 14 }, body: { paddingHorizontal: 16, paddingBottom: 16, gap: 14 },
  grab: { height: 22, alignItems: 'center', paddingTop: 7 }, bar: { width: 36, height: 5, borderRadius: 2.5, backgroundColor: C.faint },
});

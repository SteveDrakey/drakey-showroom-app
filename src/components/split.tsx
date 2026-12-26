import { createContext, useRef, useState, type ReactNode } from 'react';
import { PanResponder, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderHeight } from 'expo-router/react-navigation';

import { useEdges } from '@/lib/edges';
import { C } from '@/lib/theme';

import { GlassButton } from './glass';

const PEEK = 74;   // its heading and the top of its pictures
const PULL = 50;   // how far past the top a pull has to go to put it away
let size = 0;      // how far past its usual width the choices were last left on an open Duo, for the next page too: 0, or as many times its width again
const SNAP = { damping: 32, stiffness: 320, mass: 1, overshootClamping: true };

/** Whether the bar's title is over the panel, not the 3D: it's the page's own colour there. */
export const TitleOnPanel = createContext(false);
/** Whether a row of choices goes on to more rows, not off the side. */
export const Wraps = createContext(false);

/** 3D above, choices below; side by side where there's room (iPad, and iPhone on its side).
 *  Below, it slides down until only its head shows, so the 3D gets the screen: drag the head, tap the grabber or pull down past the top, as with
 *  Apple's own sheets. The 3D is laid out again as it goes, and keeps all of the model in view (StageView.swift, layoutSubviews).
 *  iPhone Duo, open: the choices are on the left, as in Apple's own apps, and the 3D goes right to the other edge, under the phone's buttons. A button puts them away, or the edge slides, and either brings them back.
 *  The edge rests in three places: in the middle, on the fold; with the choices a slimmer panel, which is how it starts; and right over, for all 3D.
 *  head: what stays. more: further down, peeking up from the bottom so the 3D keeps its room. fixed: it's needed, so it doesn't slide. wraps: there's little else in the panel, so beside the 3D its rows wrap. */
export function Split({ stage, head, children, more, fixed, wraps }: { stage: ReactNode; head: (open: boolean, show: () => void) => ReactNode; children: ReactNode; more?: ReactNode; fixed?: boolean; wraps?: boolean }) {
  const [rest, setRest] = useState(0);
  const { width, height, room, right, side, low, short, column } = useEdges(), inset = useSafeAreaInsets(), top = Math.max(useHeaderHeight(), inset.top), still = side || !!fixed;
  const duo = side && column > 0, hides = duo && !fixed;
  const panel = duo ? Math.min(Math.max(room * 0.4, 320), 380) : (short ? room * 0.566 : Math.min(380, room * 0.46)) + right;
  const wide = duo ? Math.max(Math.round(width / 2) / panel - 1, 0) : 0;
  const [want, setWant] = useState(true), [half, setHalf] = useState(size > 0), open = want || (still && !hides);
  const [tall, setTall] = useState(0), [kept, setKept] = useState(0), under = Math.max(tall - kept - inset.bottom, 0);
  const down = useSharedValue(-size);   // 0 showing, 1 away, under 0 wider
  const slide = useAnimatedStyle(() => ({ marginBottom: still ? 0 : -Math.max(down.value, 0) * under, marginLeft: hides ? -Math.max(down.value, 0) * panel : 0, width: side ? panel * (duo ? 1 + Math.max(-down.value, 0) : 1) : '100%' }), [still, under, hides, side, duo, panel]);
  const fade = useAnimatedStyle(() => ({ opacity: still ? 1 : 1 - Math.min(Math.max(down.value, 0) * 1.4, 1) }), [still]);
  const grip = useAnimatedStyle(() => ({ transform: [{ translateX: Math.max(down.value, 0) * 20 }] }));   // away, it's clear of the edge of the screen, where a swipe goes back
  const move = (to: boolean, speed = 0) => { setWant(to); down.value = withSpring(!to ? 1 : duo ? -size : 0, { ...SNAP, velocity: speed }); };
  const widen = (to: boolean, speed = 0) => { size = to ? wide : 0; setHalf(to); move(true, speed); };

  const now = useRef({ under, open, move, widen, panel, wide });
  now.current = { under, open, move, widen, panel, wide };
  const [drag] = useState(() => {
    let from = 0;   // caught on its way, it goes on from there
    const at = (dy: number) => Math.min(Math.max(from + dy / Math.max(now.current.under, 1), 0), 1);
    // where it would drift to if they let go decides it, not where it is
    const end = (dy: number, vy: number) => now.current.move(at(dy + vy * 180) < 0.5, (vy * 1000) / Math.max(now.current.under, 1));
    return PanResponder.create({
      // a tap still goes to what's under the finger
      onMoveShouldSetPanResponderCapture: (_, g) => now.current.under > 0 && Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => { from = Math.max(down.value, 0); },
      onPanResponderMove: (_, g) => { down.value = at(g.dy); },
      onPanResponderRelease: (_, g) => end(g.dy, g.vy),
      onPanResponderTerminate: () => now.current.move(now.current.open),
      onPanResponderTerminationRequest: () => false,
    });
  });

  // the edge beside the 3D, the same way: a drag, or a tap. from and at are how much of the choices shows, 1 being their usual width
  const [edge] = useState(() => {
    let from = 1;
    const at = (dx: number) => Math.min(Math.max(from + dx / now.current.panel, 0), 1 + now.current.wide);
    const end = (dx: number, vx: number) => {
      const { move, widen, panel, wide } = now.current, finger = at(dx), speed = (-vx * 1000) / panel;
      if (Math.abs(dx) <= 3) return move(!now.current.open);
      // where it would drift to decides it, as below, but a flick stops at the usual width on its way past
      const to = finger < 1 ? Math.min(at(dx + vx * 180), 1) : Math.max(at(dx + vx * 180), 1);
      if (to < 0.5) move(false, speed); else widen(to > 1 + wide / 2, speed);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => { from = 1 - down.value; },
      onPanResponderMove: (_, g) => { down.value = 1 - at(g.dx); },
      onPanResponderRelease: (_, g) => end(g.dx, g.vx),
      onPanResponderTerminate: () => now.current.move(now.current.open),
      onPanResponderTerminationRequest: () => false,
    });
  });

  return (
    <View style={{ flex: 1, flexDirection: duo ? 'row-reverse' : side ? 'row' : 'column', backgroundColor: C.bg, overflow: 'hidden' }}>
      <View style={{ flex: 1 }}>
        <TitleOnPanel value={duo && open}>{stage}</TitleOnPanel>
        {hides && <View style={[styles.hide, { top: top + 10 }]}><GlassButton symbol={{ ios: 'sidebar.leading', android: 'left_panel_close' }} label={open ? 'Hide the options' : 'Show the options'} onPress={() => move(!open)} /></View>}
        {hides && <View pointerEvents="box-none" style={styles.edge}><Animated.View {...edge.panHandlers} testID="divider" style={[styles.pull, grip]}
          accessible accessibilityRole="adjustable" accessibilityLabel="Room for the options" accessibilityValue={{ text: !open ? 'None, all 3D' : half ? 'Half' : 'A third' }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'increment') widen(open); else if (open && half) widen(false); else move(false); }}><View style={styles.pill} /></Animated.View></View>}
      </View>
      <Animated.View onLayout={e => setTall(e.nativeEvent.layout.height)} style={[styles.panel, !side && [styles.sheet, { maxHeight: height * 0.62 }], slide]}
        accessibilityElementsHidden={hides && !open} importantForAccessibility={hides && !open ? 'no-hide-descendants' : 'auto'}>
        <SafeAreaView edges={duo ? ['bottom', 'left'] : side ? ['bottom', 'right'] : ['bottom', 'left', 'right']} style={[{ flexShrink: 1 }, side && { flex: 1, paddingTop: top }]}>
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
              <View style={styles.body} onLayout={e => setRest(e.nativeEvent.layout.height)}><Wraps value={!!wraps && side && !low}>{children}</Wraps></View>
              {rest > 0 && more && <View style={{ paddingBottom: 20 }}>{more}</View>}
            </ScrollView>
          </Animated.View>
        </SafeAreaView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: C.bg }, hide: { position: 'absolute', left: 16 },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, justifyContent: 'center' }, pull: { width: 34, height: 130, justifyContent: 'center', paddingLeft: 7 },
  pill: { width: 5, height: 44, borderRadius: 2.5, backgroundColor: '#ffffff', shadowColor: '#000000', shadowOpacity: 0.45, shadowRadius: 3, shadowOffset: { width: 0, height: 0 } },
  sheet: { marginTop: -24, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderCurve: 'continuous', overflow: 'hidden' },
  head: { paddingHorizontal: 16, paddingBottom: 14 }, body: { paddingHorizontal: 16, paddingBottom: 16, gap: 14 },
  grab: { height: 22, alignItems: 'center', paddingTop: 7 }, bar: { width: 36, height: 5, borderRadius: 2.5, backgroundColor: C.faint },
});

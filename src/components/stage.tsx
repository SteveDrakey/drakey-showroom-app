import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode, type Ref } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCatalog, type Item } from '@/lib/catalog';
import { useNativeModels } from '@/lib/choice';
import { setClock } from '@/lib/clock';
import { useOpenDesign } from '@/lib/designs';
import { usePlace } from '@/lib/places';
import { C } from '@/lib/theme';
import { Drakey3DView, type Pin, type Spot, type StageRef, type ViewState } from '@/modules/drakey-3d';

import { Empty, Offline } from './ui';

const DARK_WALLS = ['mantel', 'christmas'];

/** The models standing in the place that's picked, with the things picked beside them. children sit over the picture. */
export function Stage({ items, on = items, dark, ratio, mine, pins, onPin, picking, onPick, change, show, rides, onReady, onFail, ref, children }: {
  items: Item[];
  /** whose place it is, when others stand beside it */
  on?: Item[];
  /** comments on a design, and the change to light up on it */
  pins?: Pin[]; onPin?: (id: string) => void; picking?: boolean; onPick?: (spot: Spot) => void; change?: string;
  /** the closer looks (explore.tsx), and a slider up a tall one */
  show?: { measure: string; lines: boolean; apart: boolean; prints: boolean; minutes: number; onStop: () => void }; rides?: boolean; onReady?: () => void;
  /** it won't draw. Android shows the website's instead */
  onFail?: () => void;
  dark?: boolean; ratio?: number | null; mine?: boolean; ref?: Ref<StageRef>; children?: ReactNode }) {
  const { refresh } = useCatalog();
  const openDesign = useOpenDesign();
  const models = useNativeModels(items, { ratio, mine });
  const { place, things } = usePlace(on);
  const [state, setState] = useState<ViewState>('loading');
  const [again, setAgain] = useState(0);
  const { top } = useSafeAreaInsets();   // the words sit in the middle of what shows under the iPhone's bar at the top, so the button isn't behind the panel. Android's bar isn't over the picture
  const retry = () => { setState('loading'); setAgain(n => n + 1); };
  const stuck = state === 'offline' || state === 'missing' || state === 'failed';
  // the clock and battery sit on the wall behind the model, not on the app's own background
  const clock = stuck || Platform.OS === 'android' ? undefined : dark || state === 'loading' || DARK_WALLS.includes(place) ? 'light' : 'dark';
  useFocusEffect(useCallback(() => setClock(clock), [clock]));
  if (!Drakey3DView) return null;
  return (
    <View style={styles.fill}>
      <Drakey3DView key={again} ref={ref} style={StyleSheet.absoluteFill} models={models} label={items.map(i => i.name).join(', ')} place={place} things={things} dark={dark}
        pins={show?.prints ? [] : pins} picking={picking} change={change} {...show} rides={rides} onPin={e => onPin?.(e.nativeEvent.id)} onPick={e => onPick?.(e.nativeEvent)}
        onState={e => { const s = e.nativeEvent.state; setState(s); if (s === 'ready') onReady?.(); if (s === 'failed') onFail?.(); if (s === 'missing') { void refresh(); items.forEach(i => { if (i.design) void openDesign(i.slug).catch(() => {}); }); } }} />
      {clock && <Stack.Screen options={{ statusBarStyle: clock, headerTitleStyle: { color: clock === 'light' ? '#ffffff' : '#000000' } }} />}
      {state === 'loading' && <View pointerEvents="none" style={styles.middle}><ActivityIndicator size="large" color="#ffffff" style={styles.spinner} /></View>}
      {stuck ? (
        <ScrollView style={[StyleSheet.absoluteFill, { backgroundColor: C.bg }]} contentContainerStyle={[styles.words, { paddingBottom: Platform.OS === 'ios' ? top + 54 : 12 }]} contentInsetAdjustmentBehavior="automatic">
          {state === 'offline' ? <Offline small onRetry={retry} />
            : <Empty small symbol={{ ios: 'exclamationmark.triangle', android: 'warning' }} title="Model Didn’t Load" text="Something went wrong with this one. Try again in a moment." action="Try again" onAction={retry} />}
        </ScrollView>
      ) : children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#1a1b1e', overflow: 'hidden' },
  words: { flexGrow: 1 }, middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  spinner: { padding: 14, borderRadius: 32, backgroundColor: 'rgba(0,0,0,.45)' },
});

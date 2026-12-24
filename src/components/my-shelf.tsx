import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import type { Item } from '@/lib/catalog';
import { useNativeModels } from '@/lib/choice';
import { usePlace } from '@/lib/places';
import { SHELF } from '@/lib/prefs';
import { C } from '@/lib/theme';
import { Drakey3DView, Droid3DView, type ViewState } from '@/modules/drakey-3d';

import { GlassButton } from './glass';
import { Button } from './ui';

const Own3D = Drakey3DView ?? Droid3DView;

/** The models they own, standing together in 3D, at the top of their collection. A tap opens it full size. */
export function MyShelf({ items, onOpen }: { items: Item[]; onOpen: () => void }) {
  const some = items.slice(0, SHELF);
  const models = useNativeModels(some, { mine: true }), { place, things } = usePlace(some);
  const [state, setState] = useState<ViewState>('loading');
  // it's only there while this screen is, so there's never a second 3D view behind the one being used
  const [here, setHere] = useState(false), going = useRef<ReturnType<typeof setTimeout>>(undefined);
  useFocusEffect(useCallback(() => {
    clearTimeout(going.current);
    setHere(true);
    return () => { going.current = setTimeout(() => setHere(false), 500); };   // once the next screen has slid over it
  }, []));
  const label = 'See My Shelf in 3D';
  if (!Own3D || state === 'offline' || state === 'missing' || state === 'failed') return <Button prominent symbol={{ ios: 'square.grid.3x1.below.line.grid.1x2', android: 'compare' }} label={label} onPress={onOpen} />;
  return (
    <View style={styles.box}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {here && <Own3D style={StyleSheet.absoluteFill} models={models} label={some.map(i => i.name).join(', ')} place={place} things={things} covered={14} onState={e => setState(e.nativeEvent.state)} />}
        {(state === 'loading' || !here) && <View style={styles.middle}><ActivityIndicator color="#ffffff" /></View>}
      </View>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onOpen} />
      <View pointerEvents="box-none" style={styles.over}><GlassButton symbol={{ ios: 'arrow.up.left.and.arrow.down.right', android: 'open_in_full' }} label={label} words="Open" onPress={onOpen} /></View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { height: 260, borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: '#1a1b1e' },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' }, over: { position: 'absolute', right: 12, bottom: 12 },
});

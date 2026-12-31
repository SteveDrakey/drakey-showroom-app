import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EdgeBack } from '@/components/edge-back';
import { Lost } from '@/components/lost';
import { SiteView } from '@/components/site-view';
import { Empty, Offline, Txt } from '@/components/ui';
import { SITE, useCatalog, type Item } from '@/lib/catalog';
import { atScale, useChoice, useNativeModels } from '@/lib/choice';
import { usePrefs } from '@/lib/prefs';
import { sharePicture } from '@/lib/share';
import { C } from '@/lib/theme';
import { Drakey3DView, type StageRef, type ViewState } from '@/modules/drakey-3d';

/** Your own room, full screen. with: others to stand beside it. at: the scale for all of them. mine: as they own them. Android shows the website's 3D view here. */
export default function ViewScreen() {
  const { slug, with: others, at, mine, quiet } = useLocalSearchParams<{ slug: string; with?: string; at?: string; mine?: string; quiet?: string }>();
  const { bySlug } = useCatalog();
  const items = [slug, ...(others ? others.split(',') : [])].flatMap(s => bySlug.get(s) ?? []);
  if (!items.length) return <Lost />;
  return Platform.OS === 'ios' ? <Room items={items} ratio={Number(at) || null} mine={!!mine} quiet={!!quiet} /> : <Site item={items[0]} />;
}

function Site({ item }: { item: Item }) {
  const { size, colour } = useChoice(item);
  const { unit } = usePrefs();
  const q = new URLSearchParams({ v: '3d', u: unit });
  if (size?.ratio) q.set('s', String(size.ratio));
  if (colour) q.set('c', colour);
  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ title: item.name }} />
      <SiteView url={`${SITE}/model/${item.slug}?${q}`} />
    </View>
  );
}

function Room({ items, ratio, mine, quiet }: { items: Item[]; ratio: number | null; mine: boolean; quiet: boolean }) {
  const router = useRouter();
  const { refresh } = useCatalog();
  const one = items.length === 1 ? items[0] : null;
  const { size, colour, pickSize, pickColour, sizeLabel } = useChoice(items[0]);
  const models = useNativeModels(items, { ratio, mine });
  const view = useRef<StageRef>(null);
  const [state, setState] = useState<ViewState>('loading');
  const [again, setAgain] = useState(0);
  const retry = () => { setState('loading'); setAgain(n => n + 1); };
  const wall = one?.model.mount === 'wall';
  // Apple's own guide shows first; this is for when it's gone and nothing's been put down, and then how to move it
  const [late, setLate] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setLate(state), state === 'placed' ? 7000 : 6000);
    return () => clearTimeout(t);
  }, [state]);
  const hint = state === 'dim' ? 'It’s too dark to see the room. Try turning on more lights.'
    : state === 'ready' && late === 'ready' ? `Point at ${wall ? 'a wall' : 'a table or the floor'}, then tap where you want it.`
    : state === 'placed' && late !== 'placed' ? (wall ? 'Tap to put it somewhere else.' : 'Drag to move it, twist to turn it, or tap to put it somewhere else.') : '';
  if (!Drakey3DView) return null;

  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ title: one ? one.name : ratio && items.every(i => atScale(i, ratio)) ? `All at 1:${ratio}` : 'Side by Side' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
      <Stack.Toolbar>
        {one && one.sizes.length > 1 && size && (
          <Stack.Toolbar.Menu icon="ruler" title={size.ratio ? 'Scale' : 'Size'} accessibilityLabel={`${size.ratio ? 'Scale' : 'Size'}, ${sizeLabel(size)}`}>
            {one.sizes.map(s => <Stack.Toolbar.MenuAction key={s.key} isOn={s.key === size.key} onPress={() => pickSize(s.key)}>{sizeLabel(s)}</Stack.Toolbar.MenuAction>)}
          </Stack.Toolbar.Menu>
        )}
        {one && one.colours.length > 1 && (
          <Stack.Toolbar.Menu icon="paintpalette" title="Colour" accessibilityLabel={`Colour, ${colour}`}>
            {one.colours.map(c => <Stack.Toolbar.MenuAction key={c} isOn={c === colour} onPress={() => pickColour(c)}>{c}</Stack.Toolbar.MenuAction>)}
          </Stack.Toolbar.Menu>
        )}
        {items[0].design && !quiet && <Stack.Toolbar.Button icon="plus.bubble" accessibilityLabel="Comment on it" onPress={() => router.dismissTo({ pathname: '/concept/[key]', params: { key: items[0].slug, pick: '1' } })} />}
        {state === 'placed' && <Stack.Toolbar.Button icon="camera" accessibilityLabel="Take a picture" onPress={() => void sharePicture(view.current)} />}
      </Stack.Toolbar>

      <Drakey3DView key={again} ref={view} style={StyleSheet.absoluteFill} models={models} label={items.map(i => i.name).join(', ')} camera
        onState={e => { const s = e.nativeEvent.state; setState(s); if (s === 'missing') void refresh(); }} />

      {state === 'loading' && <View pointerEvents="none" style={styles.middle}><ActivityIndicator size="large" /></View>}
      {(state === 'offline' || state === 'missing' || state === 'failed') && (
        <ScrollView style={[StyleSheet.absoluteFill, { backgroundColor: C.bg }]} contentContainerStyle={styles.cover} contentInsetAdjustmentBehavior="automatic">
          {state === 'offline' ? <Offline onRetry={retry} />
            : <Empty symbol={{ ios: 'exclamationmark.triangle', android: 'warning' }} title="Model Didn’t Load" text="Something went wrong with this one. Try again in a moment." action="Try again" onAction={retry} />}
        </ScrollView>
      )}
      {state === 'camera' && (
        <ScrollView style={[StyleSheet.absoluteFill, { backgroundColor: C.bg }]} contentContainerStyle={styles.cover} contentInsetAdjustmentBehavior="automatic">
          <Empty symbol={{ ios: 'camera', android: 'photo_camera' }} title="Camera Is Off" text="To see models in your room, let Drakey Showroom use the camera in Settings."
            action="Open Settings" onAction={() => void Linking.openSettings()} />
        </ScrollView>
      )}
      {!!hint && (
        <SafeAreaView edges={['top', 'left', 'right']} pointerEvents="none" style={styles.hintBox}>
          <Txt type="subheadline" bold accessibilityLiveRegion="polite" style={[styles.hint, styles.labelText]}>{hint}</Txt>
        </SafeAreaView>
      )}
      {one && size && state === 'placed' && (
        <View pointerEvents="none" style={styles.label}>
          <Txt type="subheadline" bold style={styles.labelText}>{sizeLabel(size)}{colour ? ` · ${colour}` : ''}</Txt>
        </View>
      )}
      <EdgeBack />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 }, middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' }, cover: { flexGrow: 1, justifyContent: 'center', paddingBottom: 24 },
  label: { position: 'absolute', bottom: 104, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,.6)', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6 },
  hintBox: { position: 'absolute', top: 56, left: 0, right: 0, paddingHorizontal: 24, alignItems: 'center' }, hint: { textAlign: 'center', backgroundColor: 'rgba(0,0,0,.6)', borderRadius: 18, borderCurve: 'continuous', overflow: 'hidden', paddingHorizontal: 16, paddingVertical: 10 },
  labelText: { color: '#ffffff' },
});

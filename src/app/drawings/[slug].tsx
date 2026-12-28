import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { EdgeGap } from '@/components/edge-back';
import { Lost } from '@/components/lost';
import { Offline } from '@/components/ui';
import { SITE, useCatalog, type Item } from '@/lib/catalog';
import { ratioOf, useChoice, useNativeModels } from '@/lib/choice';
import { bar } from '@/lib/icons';
import { usePrefs } from '@/lib/prefs';
import { shareFile } from '@/lib/share';
import { DrakeyMapView, keepPicture } from '@/modules/drakey-3d';

const PAPER = '#1c1a17';
// the website's own drawing code, packed into one page (scripts/drawings)
const page = () => (require('@/assets/drawings.json') as { html: string }).html;

/** The model as an architect would draw it: front, side, plan and from the corner, inked in as you watch. */
export default function Drawings() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const item = useCatalog().bySlug.get(slug);
  // it covers the whole screen, and iOS stops telling the app underneath when a turned phone's edges move: so it asks for itself
  return item ? <SafeAreaProvider style={styles.fill}><Sheets item={item} /></SafeAreaProvider> : <Lost page />;
}

function Sheets({ item }: { item: Item }) {
  const { bottom, left, right } = useSafeAreaInsets();
  const { unit, setUnit } = usePrefs();
  const { size } = useChoice(item);
  const [{ url, scale, turn, crease }] = useNativeModels([item]);
  const web = useRef<WebView<object>>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [saving, setSaving] = useState(false);
  const [again, setAgain] = useState(0);
  const retry = () => { setState('loading'); setSaving(false); setAgain(n => n + 1); };
  const tell = (js: string) => web.current?.injectJavaScript(`${js}; true;`);
  useEffect(() => { if (state === 'ready') tell(`unit('${unit}')`); }, [unit, state]);
  const heard = async (data: string) => {
    const m = JSON.parse(data) as { t: string; data?: string };
    if (m.t === 'waiting') tell(`start(${JSON.stringify({ slug: item.slug, name: item.name, url, crease, yaw: turn, parts: (item.model.pieces ?? []).length, scale, ratio: ratioOf(item, size), unit, bottom })})`);
    if (m.t === 'ready' || m.t === 'failed') setState(m.t);
    if (m.t === 'nopicture') setSaving(false);
    if (m.t === 'picture' && m.data) {
      const file = await keepPicture(m.data, `${item.name} drawing`).catch(() => null);
      setSaving(false);
      if (file) await shareFile(file);
    }
  };
  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ title: 'Drawings' }} />
      <Stack.Toolbar placement="right">
        {DrakeyMapView ? <Stack.Toolbar.Button onPress={() => setUnit(unit === 'cm' ? 'in' : 'cm')}>{unit === 'cm' ? 'Show inches' : 'Show cm'}</Stack.Toolbar.Button>
          : <Stack.Toolbar.Button icon={bar('ruler')} accessibilityLabel={unit === 'cm' ? 'Show inches' : 'Show cm'} onPress={() => setUnit(unit === 'cm' ? 'in' : 'cm')} />}
        <Stack.Toolbar.Button icon={bar('square.and.arrow.up')} disabled={state !== 'ready' || saving} accessibilityLabel="Share, print or save it" onPress={() => { setSaving(true); tell('save()'); }} />
      </Stack.Toolbar>
      {state !== 'failed' && (
        <WebView<object> key={again} ref={web} source={{ html: page(), baseUrl: SITE }} style={styles.fill} containerStyle={[styles.fill, { marginLeft: left, marginRight: right }]} onMessage={e => void heard(e.nativeEvent.data)}
          accessibilityLabel={`Drawings of ${item.name}`} allowsLinkPreview={false} {...(DrakeyMapView && { dataDetectorTypes: 'none' as const })} bounces={false} setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={r => r.url === 'about:blank' || r.url === SITE || r.url === `${SITE}/`} onContentProcessDidTerminate={retry} onError={() => setState('failed')} />
      )}
      {/* for when they've zoomed in, and dragging moves the paper */}
      <EdgeGap />
      {(state === 'loading' || saving) && <View pointerEvents="none" style={styles.middle}><ActivityIndicator size="large" color="#e9dcc0" /></View>}
      {state === 'failed' && <View style={[styles.fill, styles.words]}><Offline what="Drawings are made from the 3D model, which loads" onRetry={retry} /></View>}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: PAPER }, words: { justifyContent: 'center' }, middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});

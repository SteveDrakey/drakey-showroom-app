import CloseIcon from '@expo/material-symbols/close.xml';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Share, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { Lost } from '@/components/lost';
import { Offline } from '@/components/ui';
import { SITE, useCatalog, type Item } from '@/lib/catalog';
import { ratioOf, useChoice, useNativeModels } from '@/lib/choice';
import { usePrefs } from '@/lib/prefs';
import { keepPicture } from '@/modules/drakey-3d';

const PAPER = '#1c1a17';
// the website's own drawing code, packed into one page (scripts/drawings)
const page = () => (require('@/assets/drawings.json') as { html: string }).html;

/** The model as an architect would draw it: front, side, plan and from the corner, inked in as you watch. */
export default function Drawings() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const item = useCatalog().bySlug.get(slug);
  // it covers the whole screen, and iOS stops telling the app underneath when a turned phone's edges move: so it asks for itself
  return item ? <SafeAreaProvider style={styles.fill}><Sheets item={item} /></SafeAreaProvider> : <Lost />;
}

function Sheets({ item }: { item: Item }) {
  const router = useRouter(), { bottom, left, right } = useSafeAreaInsets();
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
      if (file) await Share.share({ url: file }).catch(() => {});
    }
  };
  return (
    <View style={styles.fill}>
      <Stack.Screen options={{ title: 'Drawings' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon={Platform.OS === 'ios' ? 'xmark' : CloseIcon} accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button onPress={() => setUnit(unit === 'cm' ? 'in' : 'cm')}>{unit === 'cm' ? 'Show inches' : 'Show cm'}</Stack.Toolbar.Button>
        <Stack.Toolbar.Button icon="square.and.arrow.up" disabled={state !== 'ready' || saving} accessibilityLabel="Share, print or save it" onPress={() => { setSaving(true); tell('save()'); }} />
      </Stack.Toolbar>
      {state !== 'failed' && (
        <WebView<object> key={again} ref={web} source={{ html: page(), baseUrl: SITE }} style={styles.fill} containerStyle={[styles.fill, { marginLeft: left, marginRight: right }]} onMessage={e => void heard(e.nativeEvent.data)}
          accessibilityLabel={`Drawings of ${item.name}`} allowsLinkPreview={false} dataDetectorTypes="none" bounces={false} setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={r => r.url === 'about:blank' || r.url === SITE || r.url === `${SITE}/`} onContentProcessDidTerminate={retry} onError={() => setState('failed')} />
      )}
      {(state === 'loading' || saving) && <View pointerEvents="none" style={styles.middle}><ActivityIndicator size="large" color="#e9dcc0" /></View>}
      {state === 'failed' && <View style={[styles.fill, styles.words]}><Offline what="Drawings are made from the 3D model, which loads" onRetry={retry} /></View>}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: PAPER }, words: { justifyContent: 'center' }, middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});

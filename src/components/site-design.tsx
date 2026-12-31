import { Stack, useFocusEffect, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WebView } from 'react-native-webview';

import { SITE, useCatalog, type Item } from '@/lib/catalog';
import { answers, remember, useComments, type Comment } from '@/lib/designs';
import { bar } from '@/lib/icons';
import { DESIGN_SCRIPT, exampleScript } from '@/lib/page';
import { shareCode, shareDesign } from '@/lib/share';

import { SiteView } from './site-view';
import { Empty, Offline } from './ui';

/** A shop model as the site would keep a design. */
const asDesign = (i: Item, file: string, subtitle: string) => ({
  slug: i.slug, concept: true, name: i.name, title: i.name, subtitle, description: '', url: i.url, image: i.image, category: i.category, colours: i.colours, prices: {}, photos: [], reviews: [], tags: [],
  place: i.place, real_height_m: i.realHeight, scales: i.sizes.map(({ key, ratio, cm, dim }) => ({ key, ratio, cm, dim })), variants: null, history: [], done: [], replies: {},
  model: {
    file, size_mm: i.model.size, ...(i.model.basis && { basis_mm: i.model.basis }), ...(i.model.basisTo && { basis_to: i.model.basisTo }), yaw: i.model.turn, crease_deg: i.model.crease, no_turn: i.model.keepsFront,
    slots: i.paint[''].map(name => ({ default: name })),
  },
});

/** Android: a private design on its own page of the website, where the comments and changes are. example: comments already on it, for someone with no design of their own. */
export function SiteDesign({ item, design, quiet, example }: { item: Item; design: NonNullable<Item['design']>; quiet?: boolean; example?: (spot: { point: number[]; normal: number[] }) => Comment[] }) {
  const router = useRouter(), { bottom } = useSafeAreaInsets();
  const { files } = useCatalog();
  const { all } = useComments(item.slug, !!example);
  const [state, setState] = useState('loading'), [again, setAgain] = useState(0);
  useEffect(() => { if (all && !example) void remember({ key: item.slug, said: answers(all, design), seen: design.history.length, file: item.model.file }); }, [all, design, item, example]);
  const web = useRef<WebView<object>>(null);
  useFocusEffect(useCallback(() => {
    const rest = (yes: boolean) => web.current?.injectJavaScript(`window.Drakey && Drakey.rest(${yes}); true;`);
    rest(false);
    return () => rest(true);
  }, []));
  const heard = ({ t, path }: { t: string; path?: unknown }) => {
    if (t !== 'open') return setState(t);
    const [, page, slug] = /^\/(model|concept|guide)\/([\w-]+)/.exec(String(path)) ?? [];
    if (page === 'model') router.push({ pathname: '/model/[slug]', params: { slug } });
    else if (page === 'concept') router.push({ pathname: '/concept/[key]', params: { key: slug } });
    else void WebBrowser.openBrowserAsync(`${SITE}${path}`).catch(() => {});
  };
  const script = example
    ? exampleScript(asDesign(item, files[item.slug] ?? item.model.file, design.subtitle), example({ point: [0, item.model.size[2], 0], normal: [0, 1, 0] })) + DESIGN_SCRIPT : DESIGN_SCRIPT;
  return (
    <View style={{ flex: 1, paddingBottom: bottom, backgroundColor: '#101114' }}>
      <Stack.Screen options={{ title: item.name }} />
      {!example && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Menu icon={bar('square.and.arrow.up')} accessibilityLabel="Share">
            <Stack.Toolbar.MenuAction onPress={() => shareDesign(item.slug, quiet)}>Share the Private Link</Stack.Toolbar.MenuAction>
            {!quiet && <Stack.Toolbar.MenuAction onPress={() => void shareCode(item.slug)}>Get a 4-Digit Code</Stack.Toolbar.MenuAction>}
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      )}
      {state === 'offline' ? <Offline onRetry={() => { setState('loading'); setAgain(n => n + 1); }} />
        : state === 'failed' ? <Empty symbol={{ ios: 'exclamationmark.triangle', android: 'warning' }} title="Design Didn’t Load" text="Something went wrong with this one. Try again in a moment." action="Try Again" onAction={() => { setState('loading'); setAgain(n => n + 1); }} />
        : (
          // the site has no page for the example: it opens on that model, and the script puts the design there
          <SiteView key={again} ref={web} url={example ? `${SITE}/model/${item.slug}?v=3d` : `${SITE}/concept/${item.slug}${quiet ? '?comments=0' : ''}`} label={item.name} script={script} onSay={heard}>
            {state === 'loading' && <View style={styles.middle}><ActivityIndicator size="large" color="#ffffff" /></View>}
          </SiteView>
        )}
    </View>
  );
}

const styles = StyleSheet.create({ middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1a1b1e' } });

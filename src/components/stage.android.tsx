import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ComponentProps } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import type { WebView } from 'react-native-webview';

import { SITE, useCatalog, type Item } from '@/lib/catalog';
import { atScale, chosen } from '@/lib/choice';
import { STAGE_SCRIPT, type Want } from '@/lib/page';
import { usePlace } from '@/lib/places';
import { usePrefs } from '@/lib/prefs';
import { C } from '@/lib/theme';

import { canDraw, cannotDraw } from '@/modules/drakey-3d';

import { SiteView } from './site-view';
import { Stage as OwnStage } from './stage.tsx';   // the iPhone's: without the ending it'd be this file
import { Empty, Offline } from './ui';

type State = 'loading' | 'ready' | 'offline' | 'missing' | 'failed';

// each one's a web page with a whole 3D scene in it, and a phone has room for only a few: the ones furthest back are put away until they're needed
const MOST_OPEN = 2;
const open: { away: (gone: boolean) => void }[] = [];

type Props = ComponentProps<typeof OwnStage>;

/** The iPhone's (stage.tsx), drawn by the phone itself. The website's 3D on a phone that can't. */
export function Stage(props: Props) {
  const [own, setOwn] = useState(canDraw);
  return own ? <OwnStage {...props} onFail={() => { cannotDraw(); setOwn(false); props.onFail?.(); }} /> : <SiteStage {...props} />;
}

/** The same again, but it's the website's 3D that's showing, in a web page the app steers (src/lib/page.ts). */
function SiteStage({ items, on = items, dark, ratio, mine, show, rides, onReady, ref, children }: Props) {
  const { refresh } = useCatalog();
  const { picks, owned, scale, unit } = usePrefs();
  const { place, things } = usePlace(on);
  const web = useRef<WebView<object>>(null);
  const [state, setState] = useState<State>('loading');
  const [again, setAgain] = useState(0), [away, setAway] = useState(false);
  const retry = () => { setState('loading'); setAgain(n => n + 1); };
  const tell = (js: string) => web.current?.injectJavaScript(`window.Drakey && Drakey.${js}; true;`);

  const as = (i: Item) => chosen(i, (mine ? owned.find(o => o.slug === i.slug) : undefined) ?? picks[i.slug], scale);
  // the site works the others' scale out from the first one's, so that's one it knows the scale of
  const first = (ratio && (items.find(i => i.sizes.some(s => s.ratio === ratio)) ?? items.find(i => atScale(i, ratio)?.dim === 'height'))) || items[0];
  const want = useMemo((): Want => {
    const { size, colour } = as(first), at = ratio ? atScale(first, ratio) : size, n = at ? first.sizes.indexOf(at as Item['sizes'][number]) : -1;
    const others = items.filter(i => i !== first).map(i => { const p = as(i), k = p.size ? i.sizes.indexOf(p.size) : -1; return `${i.slug}~${ratio || k < 0 ? 'm' : `i${k}`}~${p.colour ?? ''}`; }).join();
    const w: Want = { slug: first.slug, query: '', unit, place, things, size: n >= 0 ? { n } : at ? { cm: at.cm } : null, colour, others,
      dark: !!dark, measure: !!show?.measure, lines: !!show?.lines, apart: !!show?.apart, rides: !!rides };
    const q = new URLSearchParams({ v: '3d', u: unit, r: place, x: things.join() });
    if (n >= 0) q.set('s', first.sizes[n].ratio ? String(first.sizes[n].ratio) : `i${n}`);
    else if (at) { q.set('s', 'custom'); q.set('h', String(+at.cm.toFixed(1))); }
    if (colour) q.set('c', colour);
    if (others) q.set('a', others);
    if (dark) q.set('l', '0');
    return { ...w, query: q.toString() };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.map(i => i.slug).join(), first, ratio, mine, picks, owned, scale, unit, place, things, dark, show?.measure, show?.lines, show?.apart, rides]);
  const words = JSON.stringify(want);
  useEffect(() => { tell(`want(${words})`); }, [words]);

  // nothing to give for a picture of it, a spot on it or the way it's facing: only the phone's own 3D knows
  useImperativeHandle(ref, () => ({
    look: async name => tell(`look('${name}')`), show: async () => {}, face: async () => {}, top: async () => null, bearing: async () => null, picture: async () => null,
  }), []);

  const seat = useRef({ away: setAway }).current;
  const leave = useCallback(() => { const i = open.indexOf(seat); if (i >= 0) open.splice(i, 1); }, [seat]);
  useFocusEffect(useCallback(() => {
    leave();
    open.push(seat);
    setAway(false);
    open.slice(0, -MOST_OPEN).forEach(s => s.away(true));
    tell('rest(false)');
    return () => tell('rest(true)');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leave, seat]));
  useEffect(() => leave, [leave]);
  useEffect(() => { if (away) setState('loading'); }, [away]);

  // sliding the panel under it changes its shape many times a second, and the page draws it all again each time: it's done once, at the end
  const [box, setBox] = useState<{ width: number; height: number }>(), settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settle.current), []);
  useEffect(() => { const t = setTimeout(() => tell('fit()'), 120); return () => clearTimeout(t); }, [box]);

  const stuck = state === 'offline' || state === 'missing' || state === 'failed';
  return (
    <View style={styles.fill} onLayout={e => {
      const { width, height } = e.nativeEvent.layout;
      clearTimeout(settle.current);
      if (!box) setBox({ width, height });
      else settle.current = setTimeout(() => setBox(old => (old?.width === width && old.height === height ? old : { width, height })), 90);
    }}>
      {!away && !stuck && box && (
        <View style={box}>
          <SiteView key={again} ref={web} url={`${SITE}/model/${want.slug}?${want.query}`} label={`${items.map(i => i.name).join(', ')} in 3D`} script={`${STAGE_SCRIPT} window.Drakey && Drakey.want(${words}); true;`}
            onSay={({ t }) => {
              setState(t as State);
              if (t === 'ready') tell(`want(${words})`);   // it may have changed while the page was opening, before there was anything to tell
              if (t === 'ready') onReady?.();
              if (t === 'missing') void refresh();
            }} />
        </View>
      )}
      {state === 'loading' && <View style={styles.middle}><ActivityIndicator size="large" color="#ffffff" /></View>}
      {stuck ? (
        <ScrollView style={[StyleSheet.absoluteFill, { backgroundColor: C.bg }]} contentContainerStyle={styles.words}>
          {state === 'offline' ? <Offline onRetry={retry} />
            : <Empty symbol={{ ios: 'exclamationmark.triangle', android: 'warning' }} title="Model Didn’t Load" text="Something went wrong with this one. Try again in a moment." action="Try again" onAction={retry} />}
        </ScrollView>
      ) : children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#1a1b1e', overflow: 'hidden' }, words: { flexGrow: 1, paddingBottom: 24 },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1a1b1e' },
});

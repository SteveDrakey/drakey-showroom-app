import { Image } from 'expo-image';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, AppState, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { C } from '@/lib/theme';
import { ago, spread, useWorkshop, type Camera } from '@/lib/workshop';

import { Txt } from './ui';

/** Looks at the cameras while their tab's showing, once a minute and when the app's opened again: they take a picture a layer. */
export function useLive() {
  const { cameras, failed, reload } = useWorkshop();
  useFocusEffect(useCallback(() => {
    void reload(true);
    const timer = setInterval(() => { if (AppState.currentState === 'active') void reload(); }, 60_000);
    const back = AppState.addEventListener('change', s => { if (s === 'active') void reload(); });
    return () => { clearInterval(timer); back.remove(); };
  }, [reload]));
  return { cameras, failed, reload };
}

const Now = () => <View style={styles.live}><View style={styles.dot} /><Txt type="footnote" bold style={{ color: '#ffffff' }}>Printing Now</Txt></View>;
const layer = (c: Camera, n = c.last.layer) => `Layer ${n.toLocaleString()}`;

const FRAMES = 90, HOLD = 24;

/** One printer: the whole print so far in a few seconds, over and over. Drag along it to look at any layer. auto: starts by itself; or it's 5 MB nobody asked for. */
export function Timelapse({ camera, auto }: { camera: Camera; auto?: boolean }) {
  const { frames: all, last, live, name } = camera;
  const frames = useMemo(() => spread(all, FRAMES), [all]);
  const [at, setAt] = useState(frames.length - 1);
  const [ready, setReady] = useState(0);
  const [wanted, setWanted] = useState(!!auto);
  const [playing, setPlaying] = useState(false);
  const [wide, setWide] = useState(1);
  // a new layer's come in, and the film may now be every 4th picture instead of every 2nd: stay on the layer that's showing
  const [had, setHad] = useState(frames);
  if (had !== frames) {
    setHad(frames);
    setAt(at >= had.length - 1 ? frames.length - 1 + (at - had.length + 1) : Math.max(frames.findIndex(x => x.layer >= had[at].layer), 0));
  }
  const n = Math.min(at, frames.length - 1), f = frames[n];
  const here = useIsFocused();   // a tab stays open behind the others: it waits there, and carries on

  // the pictures first, a few at a time, so it plays without gaps. Later ones just join the end
  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    void (async () => {
      for (let i = 0; i < frames.length && !gone; i += 6) {
        await Image.prefetch(frames.slice(i, i + 6).map(x => x.url)).catch(() => false);
        if (!gone) setReady(r => Math.max(r, Math.min(i + 6, frames.length)));
      }
    })();
    return () => { gone = true; };
  }, [frames, wanted]);
  const [started, setStarted] = useState(false);
  const loaded = started || ready >= frames.length;   // a layer that's added later doesn't put it back to loading
  useEffect(() => {
    if (!loaded || started || frames.length < 3) return;
    setStarted(true);
    // asked for with a tap, it plays whatever the setting
    void AccessibilityInfo.isReduceMotionEnabled().then(still => { if (!still || !auto) { setAt(0); setPlaying(true); } });
  }, [loaded, started, frames.length, auto]);
  useEffect(() => {
    if (!playing || !here) return;
    const timer = setInterval(() => setAt(i => (i + 1 >= frames.length + HOLD ? 0 : i + 1)), 90);   // it waits at the end before it goes round again
    return () => clearInterval(timer);
  }, [playing, here, frames.length]);

  const press = () => (loaded ? setPlaying(p => !p) : setWanted(true));
  const drag = (e: GestureResponderEvent) => { setPlaying(false); setAt(Math.round(Math.min(Math.max(e.nativeEvent.locationX / wide, 0), 1) * (frames.length - 1))); };
  const step = (by: number) => { setPlaying(false); setAt(Math.min(Math.max(n + by, 0), frames.length - 1)); };
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.picture} accessible accessibilityRole="adjustable" accessibilityLabel={`${name}, ${live ? 'printing now' : 'finished'}`} accessibilityValue={{ text: `Layer ${f.layer} of ${last.layer} so far` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate', label: playing ? 'Pause' : 'Play' }]}
        onAccessibilityAction={e => (e.nativeEvent.actionName === 'activate' ? press() : step(e.nativeEvent.actionName === 'increment' ? 6 : -6))}>
        <Image source={f.url} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
        {live && n === frames.length - 1 && <Now />}
        {n < frames.length - 1 && <View style={[styles.live, styles.layer]}><Txt type="footnote" bold style={{ color: '#ffffff', fontVariant: ['tabular-nums'] }}>{layer(camera, f.layer)}</Txt></View>}
        <Pressable accessible={false} onPress={press} style={StyleSheet.absoluteFill}>
          {!playing && (loaded || !wanted) && <View style={styles.play}><SymbolView name={{ ios: 'play.fill', android: 'play_arrow' }} size={26} tintColor="#ffffff" /></View>}
        </Pressable>
        <View style={styles.track} onLayout={e => setWide(e.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false} onResponderGrant={drag} onResponderMove={drag}>
          <View pointerEvents="none" style={styles.line}><View style={[styles.done, { width: `${(loaded || !wanted ? n / Math.max(frames.length - 1, 1) : ready / frames.length) * 100}%`, opacity: loaded || !wanted ? 1 : 0.4 }]} /></View>
        </View>
      </View>
      <View style={{ gap: 2 }}>
        <Txt type="headline">{name}</Txt>
        <Txt type="subheadline" dim>{live ? `Printing now. ${layer(camera)}, ${ago(last.timestamp)}` : `Last picture: ${layer(camera).toLowerCase()}, ${ago(last.timestamp)}`}</Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  picture: { width: '100%', aspectRatio: 14 / 9, borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: '#15171a' },
  live: { position: 'absolute', top: 12, left: 12, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, backgroundColor: 'rgba(0,0,0,.65)' },
  layer: { left: undefined, right: 12 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ff453a' },
  play: { position: 'absolute', alignSelf: 'center', top: '50%', marginTop: -30, width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,.55)' },
  track: { position: 'absolute', left: 16, right: 16, bottom: 0, height: 44, justifyContent: 'center' },
  line: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.35)', overflow: 'hidden' }, done: { height: 4, borderRadius: 2, backgroundColor: '#ffffff' },
});

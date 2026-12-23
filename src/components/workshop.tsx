import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, AppState, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { C } from '@/lib/theme';
import { ago, spread, useWorkshop, type Camera } from '@/lib/workshop';

import { LINKS, Txt } from './ui';

/** Looks at the cameras while it's on the screen, once a minute: they take a picture a layer. */
export function useLive() {
  const { cameras, failed, reload } = useWorkshop();
  useFocusEffect(useCallback(() => {
    void reload();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void reload(); }, 60_000);
    return () => clearInterval(timer);
  }, [reload]));
  return { cameras, failed, reload };
}

const Now = () => <View style={styles.live}><View style={styles.dot} /><Txt type="footnote" bold style={{ color: '#ffffff' }}>Printing Now</Txt></View>;
const layer = (c: Camera, n = c.last.layer) => `Layer ${n.toLocaleString()}`;

/** On the first screen: the newest picture from the workshop. Nothing at all when the cameras aren't answering. */
export function WorkshopCard() {
  const router = useRouter();
  const { cameras } = useLive();
  const c = cameras?.[0];
  if (!c) return null;
  const many = cameras.filter(x => x.live).length, title = c.live ? 'On Our Printers' : 'Last off Our Printers';
  const words = c.live ? `${many > 1 ? `${many} printing. ` : ''}${layer(c)}, ${ago(c.last.timestamp)}` : `${layer(c)}, ${ago(c.last.timestamp)}`;
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${title}. ${words}`} accessibilityHint="Watch it being printed" onPress={() => router.push('/workshop')} style={({ pressed }) => [{ gap: 8, paddingHorizontal: 16 }, pressed && { opacity: 0.7 }]}>
      <View style={styles.title}><Txt type="title2" bold>{title}</Txt><SymbolView name={LINKS.next} size={16} tintColor={C.dim} /></View>
      <View style={styles.picture}><Image source={c.last.url} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />{c.live && <Now />}</View>
      <Txt type="subheadline" dim>{words}</Txt>
    </Pressable>
  );
}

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
  const n = Math.min(at, frames.length - 1), f = frames[n];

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
  const loaded = ready >= frames.length;
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!loaded || started || frames.length < 3) return;
    setStarted(true);
    // asked for with a tap, it plays whatever the setting
    void AccessibilityInfo.isReduceMotionEnabled().then(still => { if (!still || !auto) { setAt(0); setPlaying(true); } });
  }, [loaded, started, frames.length, auto]);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setAt(i => (i + 1 >= frames.length + HOLD ? 0 : i + 1)), 90);   // it waits at the end before it goes round again
    return () => clearInterval(timer);
  }, [playing, frames.length]);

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
        <Pressable accessible={false} onPress={press} style={StyleSheet.absoluteFill}>
          {!playing && (loaded || !wanted) && <View style={styles.play}><SymbolView name={{ ios: 'play.fill', android: 'play_arrow' }} size={26} tintColor="#ffffff" /></View>}
        </Pressable>
        <View style={styles.track} onLayout={e => setWide(e.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false} onResponderGrant={drag} onResponderMove={drag}>
          <View pointerEvents="none" style={styles.line}><View style={[styles.done, { width: `${(loaded || !wanted ? n / Math.max(frames.length - 1, 1) : ready / frames.length) * 100}%`, opacity: loaded || !wanted ? 1 : 0.4 }]} /></View>
        </View>
      </View>
      <View style={{ gap: 2 }}>
        <Txt type="headline">{name}</Txt>
        <Txt type="subheadline" dim>{live ? `Printing now. ${layer(camera)}, ${ago(last.timestamp)}` : `Last picture: ${layer(camera).toLowerCase()}, ${ago(last.timestamp)}`}{n < frames.length - 1 ? ` · showing ${f.layer.toLocaleString()}` : ''}</Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  picture: { width: '100%', aspectRatio: 14 / 9, borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: '#15171a' },
  live: { position: 'absolute', top: 12, left: 12, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, backgroundColor: 'rgba(0,0,0,.65)' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ff453a' },
  play: { position: 'absolute', alignSelf: 'center', top: '50%', marginTop: -30, width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,.55)' },
  track: { position: 'absolute', left: 16, right: 16, bottom: 0, height: 44, justifyContent: 'center' },
  line: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.35)', overflow: 'hidden' }, done: { height: 4, borderRadius: 2, backgroundColor: '#ffffff' },
});

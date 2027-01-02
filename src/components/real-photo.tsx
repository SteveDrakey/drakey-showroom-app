import { useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { BackHandler, FlatList, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SITE } from '@/lib/catalog';
import { deed, from, inOrder, nearest, openLink, titleOf, wayTo, type RealPhoto } from '@/lib/real-photos';
import { C } from '@/lib/theme';
import type { StageRef } from '@/modules/drakey-3d';

import { EdgeGap } from './edge-back';
import { Picture } from './picture';
import { Button, Disc, Txt } from './ui';

const SETTLE = 80;  // for the 3D to have its new size, in ms
const LOOK = 400;   // how often it's asked which side they're on, in ms
const PULL = 70;    // how far down a photo's pulled to put it away
const commons = (p: RealPhoto) => /^https:\/\/[a-z]+\.wikimedia\.org\//.test(p.credit.url);
const src = (p: RealPhoto) => (p.img.startsWith('/') ? SITE + p.img : p.img);

/** Photos of the real building, each from the side it was taken from: a small one over the 3D, which changes as they turn the model. Tapped, it has the 3D's place,
 *  with the model small in the corner and turned to the same side. ready: the model's up, and there's nothing else going on over it. */
export function useRealPhotos(name: string, all: RealPhoto[], view: RefObject<StageRef | null>, ready: boolean) {
  const photos = useMemo(() => inOrder(all), [all]), n = photos.length;
  const [got, setAt] = useState<number | null>(null), at = got === null || !n ? null : Math.min(got, n - 1), [open, setOpen] = useState(false);   // the design may come back with fewer
  const list = useRef<FlatList<RealPhoto>>(null);
  const watch = ready && !open && n > 0 && (n > 1 || at === null);
  useFocusEffect(useCallback(() => {
    if (!watch) return;
    let on = true;
    const ask = () => void view.current?.bearing().then(way => { if (on && way) setAt(now => nearest(photos, way, now !== null && now < photos.length ? now : null)); }).catch(() => {});
    ask();
    const t = setInterval(ask, LOOK);
    return () => { on = false; clearInterval(t); };
  }, [watch, photos, view]));
  useEffect(() => { if (open) void Image.prefetch(photos.map(src)).catch(() => {}); }, [open, photos]);   // so the next one's there when they get to it
  useEffect(() => {   // Android's Back
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setOpen(false); return true; });
    return () => sub.remove();
  }, [open]);

  const turn = (i: number) => { setAt(i); void view.current?.face(wayTo(photos[i])).catch(() => {}); };
  // once it's small, and again once it isn't: there's a different amount of room round it
  const was = useRef(false);
  useEffect(() => {
    const before = was.current;
    was.current = open;
    if (at === null || !(open || before)) return;
    const t = setTimeout(() => turn(at), SETTLE);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const step = (by: number) => { const i = ((at ?? 0) + by + n) % n; turn(i); list.current?.scrollToIndex({ index: i, animated: Math.abs(i - (at ?? 0)) === 1 }); };
  const close = () => setOpen(false);
  const p = at === null ? null : photos[at];
  if (!p || at === null) return { open: false, close, thumb: null, full: null, head: null, words: null };
  const licence = deed(p.credit.licence);
  return {
    open, close,
    thumb: ready && !open ? <Thumb photo={p} onPress={() => setOpen(true)} /> : null,
    /** in the 3D's place */
    full: open ? <Full list={list} name={name} photos={photos} at={at} onAt={i => { if (i !== at) turn(i); }} onClose={close} /> : undefined,
    /** in the panel under it: which side, with the arrows, then whose photo it is and the way back */
    head: (
      <View style={styles.head}>
        {n > 1 && <Disc symbol={{ ios: 'chevron.left', android: 'chevron_left' }} label="Previous photo" onPress={() => step(-1)} style={styles.arrow} />}
        <View accessible accessibilityLiveRegion="polite" style={{ flex: 1 }}>
          <Txt type="headline" accessibilityRole="header" style={styles.middle}>{from(p)}</Txt>
          {n > 1 && <Txt type="footnote" dim style={styles.middle}>{`Photo ${at + 1} of ${n}`}</Txt>}
        </View>
        {n > 1 && <Disc symbol={{ ios: 'chevron.right', android: 'chevron_right' }} label="Next photo" onPress={() => step(1)} style={styles.arrow} />}
      </View>
    ),
    words: (
      <>
        <Button prominent symbol={{ ios: 'rotate.3d', android: '3d_rotation' }} label="Back to the 3D Model" onPress={close} />
        <Txt type="footnote" dim style={styles.middle}>
          {`Photo: ${p.credit.author} · `}<Txt type="footnote" accessibilityRole="link" onPress={() => openLink(p.credit.url)} style={styles.link}>{titleOf(p)}</Txt>{`${commons(p) ? ', Wikimedia Commons' : ''} · `}
          {licence ? <Txt type="footnote" accessibilityRole="link" onPress={() => openLink(licence)} style={styles.link}>{p.credit.licence}</Txt> : p.credit.licence}{` · ${p.edit || 'cropped'}`}
        </Txt>
      </>
    ),
  };
}

function Thumb({ photo, onPress }: { photo: RealPhoto; onPress: () => void }) {
  const { fontScale } = useWindowDimensions();
  return (
    // with large words, the buttons on the right need the whole width
    <Pressable accessibilityRole="button" accessibilityLabel={`Photo of the real building, ${from(photo).toLowerCase()}`} accessibilityHint="Shows it in place of the model" onPress={onPress} style={({ pressed }) => [styles.thumb, fontScale > 1.25 && { bottom: 96 }, pressed && { opacity: 0.8 }]}>
      <Picture source={src(photo)} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />
      <View style={styles.real}>
        <SymbolView name={{ ios: 'camera.fill', android: 'photo_camera' }} size={12} tintColor="#ffffff" />
        <Txt type="caption1" bold maxFontSizeMultiplier={1.3} style={{ color: '#ffffff' }}>Real</Txt>
      </View>
    </Pressable>
  );
}

/** Swipe between them, pinch to look closer, pull one down to put it away. */
function Full({ list, name, photos, at, onAt, onClose }: { list: RefObject<FlatList<RealPhoto> | null>; name: string; photos: RealPhoto[]; at: number; onAt: (i: number) => void; onClose: () => void }) {
  const [box, setBox] = useState({ width: 0, height: 0 }), { width, height } = box, { top } = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }} onLayout={e => { const { width, height } = e.nativeEvent.layout; setBox(old => (old.width === width && old.height === height ? old : { width, height })); }}>
      {width > 0 && (
        <FlatList
          ref={list} key={width} horizontal pagingEnabled data={photos} extraData={height} keyExtractor={(p, i) => `${i} ${p.img}`} showsHorizontalScrollIndicator={false}
          initialScrollIndex={at} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })} initialNumToRender={1} windowSize={3}
          onMomentumScrollEnd={e => onAt(Math.min(Math.max(Math.round(e.nativeEvent.contentOffset.x / width), 0), photos.length - 1))}
          renderItem={({ item: p }) => (
            <ScrollView maximumZoomScale={5} centerContent alwaysBounceVertical onScrollEndDrag={({ nativeEvent: e }) => { if ((e.zoomScale ?? 1) < 1.05 && e.contentOffset.y < -PULL) onClose(); }}
              contentInsetAdjustmentBehavior="never" showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} style={{ width, height }}>
              {/* clear of the clock, and of the panel's round corners */}
              <Picture accessible source={src(p)} style={{ width, height: Math.max(height - top - 32, 80), marginTop: top, marginBottom: 32 }} contentFit="contain" accessibilityLabel={`The real ${name}: ${from(p).toLowerCase()}`} />
            </ScrollView>
          )}
        />
      )}
      <EdgeGap />
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: { position: 'absolute', left: 16, bottom: 36, width: 66, height: 88, borderRadius: 16, borderCurve: 'continuous', borderWidth: 2, borderColor: '#ffffff', overflow: 'hidden', backgroundColor: '#33363d' },
  real: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingVertical: 3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: 'rgba(0,0,0,.6)' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 }, arrow: { position: 'relative' }, middle: { textAlign: 'center' }, link: { color: C.tint },
});

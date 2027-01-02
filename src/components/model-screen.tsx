import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { listOf } from '@/lib/arrange';
import { bothWays, money, priceOf, useCatalog, versionsOf, type Item, type Size } from '@/lib/catalog';
import { inWords, ratioOf, useChoice } from '@/lib/choice';
import { useEdges } from '@/lib/edges';
import { bar } from '@/lib/icons';
import { usePlace } from '@/lib/places';
import { usePrefs } from '@/lib/prefs';
import { keepPhoto, shareModel, sharePicture } from '@/lib/share';
import { tipFor } from '@/lib/tips';
import { C } from '@/lib/theme';
import { status, useTowers } from '@/lib/towers';
import { Drakey3DView, roomSupported, type StageRef, type View as Look } from '@/modules/drakey-3d';

import { drawingOf, useExplore } from './explore';
import { GlassButton } from './glass';
import { Choices, Ways } from './options';
import { Picture } from './picture';
import { Shelf } from './shelf';
import { Split } from './split';
import { Stage } from './stage';
import { Tip } from './tip';
import { Button, Empty, Txt } from './ui';
import { SymbolView } from './symbol';

/** The model, standing somewhere, with its choices underneath. */
export default function ModelScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const item = useCatalog().bySlug.get(slug);
  if (!item) {
    return <Empty symbol={{ ios: 'building.2', android: 'apartment' }} title="Model Not Found" text="It may have been taken out of the shop."
      action="See All Models" onAction={() => router.replace(listOf('all', 'All Models'))} />;
  }
  return <Model item={item} />;
}

export const VIEWS: [Look, string][] = [['whole', 'Whole Model'], ['front', 'Front'], ['side', 'Side'], ['back', 'Back'], ['top', 'From Above'], ['detail', 'Top, Close Up'], ['base', 'Base, Close Up'], ['room', 'Across the Room']];

function Model({ item }: { item: Item }) {
  const router = useRouter();
  const { bySlug } = useCatalog();
  const { isSaved, toggle, owned: shelf, own, picks, pick, len, unit } = usePrefs();
  const { metres, rank, also } = useTowers(), others = also(item);
  const view = useRef<StageRef>(null);
  const { size, colour, sizeLabel } = useChoice(item);
  const { place, things } = usePlace([item]);
  const [dark, setDark] = useState(false), [ready, setReady] = useState('');
  const { show, tiles } = useExplore(item, view), drawing = drawingOf(item);
  const { fontScale, short, side, column } = useEdges(), big = fontScale > 1.5;
  const beside = (picks[item.slug]?.beside ?? []).flatMap(s => bySlug.get(s) ?? []), ratio = beside.length ? ratioOf(item, size) : null;
  const saved = isSaved(item.slug), owned = shelf.find(o => o.slug === item.slug), price = item.soon ? null : priceOf(item, size?.key, colour);
  // some see-through colours aren't sold in the small sizes
  const unsold = price == null && !item.soon && Object.keys(item.prices).length > 0;
  // a big one's price isn't what it costs to have one at all: the least it costs, in this version or the other
  const least = price == null || !size ? undefined : versionsOf(item, bySlug).flatMap(v => v.sizes.flatMap(s => { const p = v.soon ? null : priceOf(v, s.key, v === item ? colour : v.colours[0]); return p != null && p < price ? [{ v, s, p }] : []; })).sort((a, b) => a.p - b.p || a.s.cm - b.s.cm)[0];
  const other = !least || least.v === item ? '' : item.fullColour && !least.v.fullColour ? ' in a single colour' : `, ${item.variants?.find(v => v.slug === least.v.slug)?.label ?? least.v.name}`;
  const cheaper = least && (size && Math.abs(least.s.cm - size.cm) < size.cm / 50 ? `Or ${money(least.p)}${other}` : `Smallest, ${len(least.s.cm)}, is ${money(least.p)}${other}`);
  // the other version of it, at the same scale and with the same things beside it. Not made at that scale, it's the nearest there is, and the way back is to the one they had
  const both = !!bothWays(item, bySlug), moved = useRef<{ slug: string; size: string } | null>(null), said = useRef<string | null>(null);
  const called = (s: Size) => (s.ratio ? `1:${s.ratio}` : len(s.cm));
  const version = (to: string, at?: string) => {
    const next = bySlug.get(to), back = !at && moved.current?.slug === item.slug && moved.current.size === size?.key;
    const same = at ?? next?.sizes.find(s => s.ratio && s.ratio === size?.ratio)?.key;
    const near = same || back || !next || !size ? undefined : [...next.sizes].sort((a, b) => Math.abs(Math.log(a.cm / size.cm)) - Math.abs(Math.log(b.cm / size.cm)))[0];
    moved.current = near ? { slug: to, size: near.key } : null;
    said.current = near && size && next ? `${called(size)} isn’t made in ${next.fullColour ? 'multi-colour' : 'a single colour'}, so this is ${called(near)}` : null;
    const key = back ? undefined : same ?? near?.key;
    pick(to, { beside: picks[item.slug]?.beside, ...(key && { size: key }) });
    router.setParams({ slug: to });
  };
  const go = (pathname: '/details/[slug]' | '/photos/[slug]' | '/drawings/[slug]') => () => router.push({ pathname, params: { slug: item.slug } });
  const room = () => router.push({ pathname: '/view/[slug]', params: { slug: item.slug, with: beside.map(i => i.slug).join(), at: ratio ?? '' } });
  const as = [size && (size.ratio ? `1:${size.ratio}` : sizeLabel(size)), colour].filter(Boolean).join(', ');
  // a word over the picture, for a few seconds. In the dark: the light in a lamp isn't part of what they'd buy
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { setNote(said.current ?? (dark ? item.model.lampNote : null)); said.current = null; }, [dark, item]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(t);
  }, [note]);
  const mine = () => { own(item.slug, { size: size?.key, colour }); setNote(['On your shelf', as].filter(Boolean).join(': ')); };
  // the website opens on the same view
  const link = () => {
    const q = new URLSearchParams({ v: '3d' });
    if (size) q.set('s', size.ratio ? String(size.ratio) : `i${item.sizes.indexOf(size)}`);
    if (colour) q.set('c', colour);
    q.set('r', place);
    q.set('x', things.join(','));
    if (dark) q.set('l', '0');
    return q.toString();
  };
  const about = [item.place?.city ?? item.place?.country, item.realHeight && metres(item.realHeight), status(item)?.[0] ?? (item.category === 'Skyscrapers' && rank(item, 10)?.concat(' in our shop')), item.rating?.count ? `★\u00a0${item.rating.avg.toFixed(1)}\u00a0(${item.rating.count})` : null].filter(Boolean).join(' · ');

  return (
    <>
      <Stack.Screen options={{ title: item.name, headerTitle: size ? (size.ratio ? `1:${size.ratio}` : sizeLabel(size)) : '' }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon={bar('rotate.3d')} title="Look at It From" accessibilityLabel="Views">
          {VIEWS.map(([id, name]) => <Stack.Toolbar.MenuAction key={id} onPress={() => void view.current?.look(id)}>{name}</Stack.Toolbar.MenuAction>)}
        </Stack.Toolbar.Menu>
        {Drakey3DView ? (
          <Stack.Toolbar.Menu icon={bar('square.and.arrow.up')} accessibilityLabel="Share">
            <Stack.Toolbar.MenuAction icon="photo" onPress={() => void sharePicture(view.current)}>Share This Picture</Stack.Toolbar.MenuAction>
            {Platform.OS === 'android' && <Stack.Toolbar.MenuAction onPress={() => void keepPhoto(view.current)}>Save This Picture</Stack.Toolbar.MenuAction>}
            <Stack.Toolbar.MenuAction icon="link" onPress={() => shareModel(item, link())}>Share a Link</Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        ) : <Stack.Toolbar.Button icon={bar('square.and.arrow.up')} accessibilityLabel="Share a link" onPress={() => shareModel(item, link())} />}
        {owned ? (
          <Stack.Toolbar.Menu icon={bar('cabinet.fill')} title={['On Your Shelf', inWords(item, owned, len)].filter(Boolean).join(': ')} accessibilityLabel="On your shelf">
            {(owned.size !== size?.key || owned.colour !== colour) && <Stack.Toolbar.MenuAction icon="arrow.triangle.2.circlepath" onPress={mine}>{`Mine Is ${as}`}</Stack.Toolbar.MenuAction>}
            <Stack.Toolbar.MenuAction icon="minus.circle" onPress={() => own(item.slug, null)}>Take It Off My Shelf</Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        ) : <Stack.Toolbar.Button icon={bar('cabinet')} accessibilityLabel="I own this one" onPress={mine} />}
        {!owned && <Stack.Toolbar.Button icon={bar(saved ? 'heart.fill' : 'heart')} accessibilityLabel={saved ? 'Take it off my wish list' : 'Add it to my wish list'} onPress={() => { toggle(item.slug, saved ? undefined : { size: size?.key, colour }); setNote(saved ? null : ['On your wish list', as].filter(Boolean).join(': ')); }} />}
      </Stack.Toolbar>
      <Split peek={both ? 36 : undefined} more={others.items.length > 0 && !show.prints && (
        <Shelf small title={others.bought ? 'People Who Bought This Also Bought' : 'Goes Well With It'} items={others.items} onAll={() => router.push(listOf('also', item.slug))} />
      )} stage={
        <Stage ref={view} items={[item, ...beside]} on={[item]} dark={dark} ratio={ratio} show={show} rides onReady={() => setReady(item.slug)}>
          {note && <View pointerEvents="none" style={styles.note}><Txt type="footnote" bold accessibilityLiveRegion="polite" style={styles.noteText}>{note}</Txt></View>}
          <Tip id={item.slug} words={tipFor(item, unit)} when={ready === item.slug && !note && !dark && !show.prints && !show.measure && !show.lines && !show.apart} />
          {!show.prints && <View pointerEvents="box-none" style={[styles.over, short && { left: 10, right: 10, gap: 6 }]}>
            <View style={[styles.photos, short && { gap: 6 }, side && column > 0 && { flexDirection: 'column', alignItems: 'flex-start' }]}>
            {item.photos.length > 0 && (
              <Pressable accessibilityRole="button" accessibilityLabel={`Photos, ${item.photos.length}`} onPress={go('/photos/[slug]')} style={styles.photo}>
                <Picture source={item.image} style={StyleSheet.absoluteFill} contentFit="cover" />
              </Pressable>
            )}
            {drawing && (
              <Pressable accessibilityRole="button" accessibilityLabel="Drawings" onPress={go('/drawings/[slug]')} style={[styles.photo, styles.drawing]}>
                <Picture source={drawing} style={StyleSheet.absoluteFill} contentFit="cover" />
              </Pressable>
            )}
            </View>
            <View style={{ flex: 1 }} pointerEvents="none" />
            <GlassButton symbol={{ ios: dark ? 'lightbulb.slash.fill' : 'lightbulb.fill', android: 'lightbulb' }} label={dark ? 'Turn room lights on' : 'Turn room lights off'} onPress={() => setDark(!dark)} />
            {roomSupported && <GlassButton symbol={{ ios: 'arkit', android: 'view_in_ar' }} label="View in your room" words={short ? undefined : 'In Your Room'} onPress={room} />}
          </View>}
        </Stage>
      } head={(open, show) => (<>
        <Pressable accessibilityRole="button" accessibilityHint={open ? 'Photos, description and reviews' : 'Brings back the sizes, colours and price'}
          accessibilityLabel={[item.name, item.place?.city ?? item.place?.country, item.rating?.count && `rated ${item.rating.avg.toFixed(1)} out of 5 on Etsy, ${item.rating.count} reviews`].filter(Boolean).join(', ')} onPress={open ? go('/details/[slug]') : show} style={({ pressed }) => [styles.top, pressed && { opacity: 0.6 }]}>
          <View style={{ flex: 1 }}>
            <Txt type="title3" bold numberOfLines={2}>{item.name}</Txt>
            {!!about && <Txt type="subheadline" dim>{about}</Txt>}
          </View>
          <SymbolView name={open ? { ios: 'info.circle', android: 'info' } : { ios: 'chevron.up', android: 'keyboard_arrow_up' }} size={open ? 24 : 20} tintColor={C.tint} />
        </Pressable>
        {both && <Ways item={item} onVersion={version} />}
      </>)}>
        <Choices item={item} onVersion={version} explore={tiles} />
        <View style={[styles.buy, big && styles.stacked]}>
          <View style={big ? undefined : { flex: 1 }}>
            <Txt type={unsold ? 'headline' : 'title2'} bold>{price != null ? money(price) : item.soon ? 'Coming soon' : unsold ? 'Not sold in this colour at this size' : 'Price on Etsy'}{price != null && size && item.sizes.length > 1 && <Txt type="subheadline" dim>{`  for ${len(size.cm)}`}</Txt>}</Txt>
            {least && (
              <Pressable accessibilityRole="button" accessibilityHint="Shows that one" hitSlop={8} onPress={() => (least.v === item ? pick(item.slug, { size: least.s.key }) : version(least.v.slug, least.s.key))} style={({ pressed }) => pressed && { opacity: 0.6 }}>
                <Txt type="subheadline" bold style={{ color: C.tint }}>{cheaper}</Txt>
              </Pressable>
            )}
            {size?.days && !item.soon && !unsold && <Txt type="footnote" dim>Made in {size.days[0]}–{size.days.at(-1)} working days</Txt>}
          </View>
          <Button prominent label={item.soon ? 'Ask Us on Etsy' : 'Buy on Etsy'} onPress={() => void Linking.openURL(item.url)} />
        </View>
        {price != null && item.sizes.length + item.colours.length > 2 && <Txt type="footnote" dim>Pick the same size and colour on Etsy.</Txt>}
      </Split>
    </>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }, buy: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  over: { position: 'absolute', left: 16, right: 16, bottom: 36, flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  // one above the other on an open Duo, so neither's on the fold
  photos: { flexDirection: 'row', gap: 10 },
  note: { position: 'absolute', left: 16, right: 16, bottom: 96, alignItems: 'center' },
  noteText: { color: '#ffffff', textAlign: 'center', backgroundColor: 'rgba(0,0,0,.6)', borderRadius: 16, borderCurve: 'continuous', overflow: 'hidden', paddingHorizontal: 14, paddingVertical: 8 },
  photo: { width: 48, height: 48, borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden', borderWidth: 1.5, borderColor: '#ffffff' }, drawing: { width: 62 },
});

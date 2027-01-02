import * as Haptics from 'expo-haptics';
import { use, useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ImageRequireSource, type ScrollViewInstance } from 'react-native';

import { bothWays, money, priceOf, useCatalog, versionsOf, type Item } from '@/lib/catalog';
import { atScale, measures, useChoice } from '@/lib/choice';
import { usePlace } from '@/lib/places';
import { MOST, usePrefs } from '@/lib/prefs';
import { SCALES, useTowers } from '@/lib/towers';
import { C } from '@/lib/theme';
import { SegmentsView } from '@/modules/drakey-3d';

import { EdgeGap } from './edge-back';
import { Picker } from './picker';
import { Picture as Photo } from './picture';
import { Wraps } from './split';
import { Txt, type Symbol } from './ui';
import { SymbolView } from './symbol';

export function Segments({ names, at, onPick }: { names: string[]; at: number; onPick: (i: number) => void }) {
  return SegmentsView ? <SegmentsView names={names} at={at} onPick={e => onPick(e.nativeEvent.at)} style={styles.segments} /> : <Tabs names={names} at={at} onPick={onPick} />;
}

/** Android's kind. In a row that scrolls, for when the words are big: the one that's picked is brought into view. */
function Tabs({ names, at, onPick }: { names: string[]; at: number; onPick: (i: number) => void }) {
  const row = useRef<ScrollViewInstance>(null), from = useRef<number[]>([]);
  useEffect(() => row.current?.scrollTo({ x: Math.max((from.current[at] ?? 0) - 60, 0) }), [at]);
  return (
    <ScrollView ref={row} horizontal showsHorizontalScrollIndicator={false} style={[styles.bleed, { flexGrow: 0 }]} contentContainerStyle={styles.tabs}>
      {names.map((n, i) => (
        <Pressable key={n} onLayout={e => { from.current[i] = e.nativeEvent.layout.x; }} accessibilityRole="tab" accessibilityState={{ selected: i === at }} onPress={() => { tick(); onPick(i); }} android_ripple={{ color: '#ffffff20' }} style={[styles.tab, i === at && styles.picked]}>
          <Txt type="subheadline" bold={i === at} dim={i !== at}>{n}</Txt>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** A row that scrolls sideways, as tall as its tallest so nothing below it moves when the row changes. short: only as tall as what's in it. In a panel with the height to spare it's as many rows as it needs. */
export function Strip({ children, short, ref }: { children: ReactNode; short?: boolean; ref?: Ref<ScrollViewInstance> }) {
  if (use(Wraps)) return <View style={styles.rows}>{children}</View>;
  return <View style={styles.bleed}><ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={[styles.strip, short && { minHeight: 0 }]}>{children}</ScrollView><EdgeGap /></View>;
}

const tick = () => void Haptics.selectionAsync().catch(() => {});

export function Tile({ label, on, many, onPress, children }: { label: string; on: boolean; many?: boolean; onPress: () => void; children: ReactNode }) {
  const { fontScale } = useWindowDimensions();
  return (
    <Pressable accessibilityRole={many ? 'checkbox' : 'button'} accessibilityState={many ? { checked: on } : { selected: on }} accessibilityLabel={label}
      onPress={() => { tick(); onPress(); }} style={({ pressed }) => [styles.tile, { width: 78 * Math.max(1, fontScale) }, pressed && styles.pressed]}>
      {children}
      <Txt type="caption1" bold={on} style={styles.name}>{label}</Txt>
    </Pressable>
  );
}

export function Picture({ source, on, many }: { source: ImageRequireSource | string; on: boolean; many?: boolean }) {
  return (
    <View style={[styles.ring, styles.square, { borderColor: on ? C.tint : 'transparent' }]}>
      <Photo source={source} style={styles.picture} contentFit="cover" />
      {many && on && <View style={styles.check}><SymbolView name={{ ios: 'checkmark.circle.fill', android: 'check_circle' }} size={20} tintColor={C.tint} /></View>}
    </View>
  );
}

export function Icon({ name, on }: { name: Symbol; on: boolean }) {
  return <View style={[styles.ring, styles.square, styles.more, { borderColor: on ? C.tint : 'transparent' }]}><SymbolView name={name} size={30} tintColor={C.tint} /></View>;
}

export function Sizes({ item, onVersion }: { item: Item; onVersion: (slug: string, size?: string) => void }) {
  const { unit, setUnit, len } = usePrefs();
  const { bySlug } = useCatalog();
  const { size, colour, pickSize } = useChoice(item);
  // the small ones are often in one colour only: that's the other version of it, and it's still theirs to buy
  const has = new Set(item.sizes.map(s => s.ratio)), rest = has.has(null) ? [] : versionsOf(item, bySlug).slice(1).flatMap(v => v.sizes.flatMap(s => (s.ratio && !has.has(s.ratio) ? [{ s, v }] : [])));
  const every = [...item.sizes.map(s => ({ s, v: item })), ...rest.filter((r, i) => rest.findIndex(x => x.s.ratio === r.s.ratio) === i)].sort((a, b) => (rest.length ? a.s.cm - b.s.cm : 0));
  // the one that's picked can be off to the right: start there, with the one before it still showing
  const strip = useRef<ScrollViewInstance>(null), seen = useRef('');
  return (
    <Strip ref={strip}>
      {every.map(({ s, v }) => {
        const mine = v === item, on = mine && s.key === size?.key, price = v.soon ? null : priceOf(v, s.key, mine ? colour : v.colours[0]);
        return (
          <Pressable key={v.slug + s.key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { tick(); if (mine) pickSize(s.key); else onVersion(v.slug, s.key); }}
            onLayout={on ? e => { if (seen.current !== item.slug) { seen.current = item.slug; strip.current?.scrollTo({ x: Math.max(e.nativeEvent.layout.x - 90, 0), animated: false }); } } : undefined}
            style={({ pressed }) => [styles.ring, styles.size, rest.length > 0 && { alignSelf: 'stretch' }, { borderColor: on ? C.tint : 'transparent' }, pressed && styles.pressed]}>
            <Txt type="headline">{s.ratio ? `1:${s.ratio}` : len(s.cm)}</Txt>
            {(s.ratio || measures(item, s)) && <Txt type="footnote" dim>{[s.ratio && len(s.cm), measures(item, s)].filter(Boolean).join(' ')}</Txt>}
            {price != null ? <Txt type="footnote" dim>{money(price)}</Txt> : mine && !item.soon && Object.keys(item.prices).length > 0 && <Txt type="footnote" dim>Not in this colour</Txt>}
            {!mine && <Txt type="footnote" dim>{v.fullColour ? 'In multi-colour' : 'Single colour only'}</Txt>}
          </Pressable>
        );
      })}
      <Pressable accessibilityRole="button" onPress={() => { tick(); setUnit(unit === 'cm' ? 'in' : 'cm'); }} style={({ pressed }) => [styles.unit, pressed && styles.pressed]}>
        <Txt type="subheadline" style={{ color: C.tint }}>{unit === 'cm' ? 'Show inches' : 'Show cm'}</Txt>
      </Pressable>
    </Strip>
  );
}

/** The colours of the plastic, as bands of the disc when there's more than one. */
function Bands({ item, colour }: { item: Item; colour: string }) {
  const { palette } = useCatalog();
  const bands = [...new Set((item.paint[colour] ?? item.paint[''] ?? []).map(n => palette[n]?.hex).filter(Boolean))].slice(0, 4);
  return <View style={styles.disc}>{bands.map(hex => <View key={hex} style={{ flex: 1, backgroundColor: hex }} />)}</View>;
}

export function Swatch({ item, colour, on }: { item: Item; colour: string; on: boolean }) {
  return <View style={[styles.ring, styles.round, { borderColor: on ? C.tint : 'transparent' }]}><Bands item={item} colour={colour} /></View>;
}

/** In one colour or in several, for a model that's sold both ways: always in sight, whichever choices are open. */
export function Ways({ item, onVersion }: { item: Item; onVersion: (slug: string) => void }) {
  const { bySlug } = useCatalog();
  const { picks } = usePrefs();
  const { fontScale } = useWindowDimensions();
  return (
    <View style={[styles.ways, fontScale > 1.5 && { flexDirection: 'column' }]}>
      {bothWays(item, bySlug)?.map(v => {
        const on = v.slug === item.slug;
        return (
          <Pressable key={v.slug} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { if (!on) { tick(); onVersion(v.slug); } }}
            style={({ pressed }) => [styles.ring, styles.way, fontScale <= 1.5 && { flex: 1 }, { borderColor: on ? C.tint : 'transparent' }, pressed && styles.pressed]}>
            <View style={styles.dot}><Bands item={v} colour={picks[v.slug]?.colour ?? v.colours[0] ?? ''} /></View>
            <Txt type="subheadline" bold={on} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ flexShrink: 1 }}>{v.fullColour ? 'Multi-Colour' : 'Single Colour'}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Colours({ item, onVersion }: { item: Item; onVersion: (slug: string) => void }) {
  const { bySlug } = useCatalog();
  const { colour, pickColour } = useChoice(item);
  const others = bothWays(item, bySlug) ? [] : (item.variants ?? []).filter(v => v.slug !== item.slug && bySlug.has(v.slug));   // Ways has them
  const plastics = item.colours.length ? [] : [...new Set(item.paint[''] ?? [])];
  return (
    <Strip>
      {item.colours.length === 0 && <Tile label={item.variants?.find(v => v.slug === item.slug)?.label ?? 'As shown'} on onPress={() => {}}><Swatch item={item} colour="" on /></Tile>}
      {plastics.length > 1 && <Txt type="subheadline" dim style={styles.plastics}>{`Made in ${plastics.slice(0, -1).join(', ')} and ${plastics.at(-1)}.`}</Txt>}
      {item.colours.map(c => <Tile key={c} label={c} on={c === colour} onPress={() => pickColour(c)}><Swatch item={item} colour={c} on={c === colour} /></Tile>)}
      {others.map(v => <Tile key={v.slug} label={v.label} on={false} onPress={() => onVersion(v.slug)}><Swatch item={bySlug.get(v.slug)!} colour="" on={false} /></Tile>)}
    </Strip>
  );
}

export function Places({ items }: { items: Item[] }) {
  const { place, places, pickPlace } = usePlace(items);
  return <Strip>{places.map(p => <Tile key={p.id} label={p.name} on={p.id === place} onPress={() => pickPlace(p.id)}><Picture source={p.picture} on={p.id === place} /></Tile>)}</Strip>;
}

/** Any others, from the whole list. */
function More({ onPress }: { onPress: () => void }) {
  return <Tile label="Add a Model" on={false} onPress={onPress}><View style={[styles.square, styles.more]}><SymbolView name={{ ios: 'plus', android: 'add' }} size={26} tintColor={C.tint} /></View></Tile>;
}

/** Other buildings, to stand next to the ones on show. At most MOST are out at once. */
export function Models({ items, on, onToggle, onMore }: { items: Item[]; on: string[]; onToggle: (slug: string) => void; onMore: () => void }) {
  return <Strip><More onPress={onMore} />{items.map(i => <Tile key={i.slug} many label={i.name} on={on.includes(i.slug)} onPress={() => onToggle(i.slug)}><Picture many source={i.image} on={on.includes(i.slug)} /></Tile>)}</Strip>;
}

/** On, off, or in place of the last one when there's no more room. */
export const swap = (on: string[], slug: string, most = MOST) => (on.includes(slug) ? on.filter(s => s !== slug) : [...on.slice(0, most - 1), slug]);

/** The scale they all stand at, here. The one they collect at is set in Collection. */
export function Scales({ at, mixed, onPick, onMixed, mine, tall }: { at: number; mixed: boolean; /** how tall the tallest would be */ tall: (n: number) => string; onPick: (n: number) => void; onMixed: () => void; mine: boolean }) {
  const { scale } = usePrefs();
  const tile = (name: string, note: string, on: boolean, go: () => void) => (
    <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { tick(); go(); }}
      style={({ pressed }) => [styles.ring, styles.size, { borderColor: on ? C.tint : 'transparent' }, pressed && styles.pressed]}>
      <Txt type="headline">{name}</Txt>
      <Txt type="footnote" dim>{note}</Txt>
    </Pressable>
  );
  return (
    <Strip>
      {[...new Set([...SCALES, at])].sort((a, b) => b - a).map(n => tile(`1:${n}`, scale === n ? `${tall(n)}, yours` : tall(n), !mixed && at === n, () => onPick(n)))}
      {tile('Mixed', mine ? 'As you own them' : 'As you picked them', mixed, onMixed)}
    </Strip>
  );
}

/** Everything about how it's shown. explore: the closer looks (explore.tsx). */
export function Choices({ item, onVersion, explore }: { item: Item; onVersion: (slug: string, size?: string) => void; explore: ReactNode }) {
  const [tab, setTab] = useState(item.sizes.length ? 0 : 1);
  return (
    <>
      <Segments names={[item.sizes.some(s => s.ratio) ? 'Scale' : 'Size', 'Colour', 'Place', 'Next to', 'Explore']} at={tab} onPick={setTab} />
      {tab === 0 ? <Sizes item={item} onVersion={onVersion} /> : tab === 1 ? <Colours item={item} onVersion={onVersion} /> : tab === 2 ? <Places items={[item]} /> : tab === 3 ? <NextTo item={item} /> : explore}
    </>
  );
}

/** A few buildings at the same scale (if we know this one's), everyday things for size, then more buildings. */
export function NextTo({ item }: { item: Item }) {
  const { things, allThings, toggleThing } = usePlace([item]);
  const { picks, pick } = usePrefs();
  const { bySlug } = useCatalog();
  const { rivals } = useTowers();
  const [more, setMore] = useState(false);
  const beside = picks[item.slug]?.beside ?? [];
  // a wall piece hangs alone
  const near = item.model.mount || !atScale(item, 1000) ? [] : rivals(item), others = [...beside.flatMap(s => (near.some(i => i.slug === s) ? [] : bySlug.get(s) ?? [])), ...near];
  const toggle = (slug: string) => pick(item.slug, { beside: swap(beside, slug, MOST - 1) });
  const tiles = (some: Item[]) => some.map(i => <Tile key={i.slug} many label={i.name} on={beside.includes(i.slug)} onPress={() => toggle(i.slug)}><Picture many source={i.image} on={beside.includes(i.slug)} /></Tile>);
  return (
    <>
    <Strip>
      {others.length > 0 && <More onPress={() => setMore(true)} />}
      {tiles(others.slice(0, 2))}
      {allThings.map(t => <Tile key={t.id} many label={t.name} on={things.includes(t.id)} onPress={() => toggleThing(t.id)}><Picture many source={t.picture} on={things.includes(t.id)} /></Tile>)}
      {tiles(others.slice(2))}
    </Strip>
    <Picker open={more} title="Next to It" note={`Up to ${MOST - 1} others, at the same scale.`} on={beside} onToggle={i => i.slug !== item.slug && toggle(i.slug)} onClose={() => setMore(false)} />
    </>
  );
}

export function Things({ items }: { items: Item[] }) {
  const { things, allThings, toggleThing } = usePlace(items);
  return (
    <Strip>
      {allThings.map(t => <Tile key={t.id} many label={t.name} on={things.includes(t.id)} onPress={() => toggleThing(t.id)}><Picture many source={t.picture} on={things.includes(t.id)} /></Tile>)}
    </Strip>
  );
}

const styles = StyleSheet.create({
  segments: { height: 36 }, tabs: { flexGrow: 1, paddingHorizontal: 16 }, tab: { flexGrow: 1, minHeight: 48, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderColor: C.line }, picked: { borderColor: C.tint }, rows: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 14 }, bleed: { marginHorizontal: -16 }, strip: { paddingHorizontal: 16, gap: 10, minHeight: 112, alignItems: 'flex-start' },
  tile: { alignItems: 'center', gap: 4 }, name: { textAlign: 'center' }, pressed: { opacity: 0.6 },
  ring: { borderWidth: 2.5, padding: 3, borderCurve: 'continuous' }, square: { width: 76, height: 76, borderRadius: 20 }, round: { width: 60, height: 60, borderRadius: 30, marginVertical: 4 },
  picture: { flex: 1, borderRadius: 15, backgroundColor: C.soft }, check: { position: 'absolute', right: 2, bottom: 2, borderRadius: 10, backgroundColor: C.bg },
  disc: { flex: 1, borderRadius: 26, overflow: 'hidden', flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderColor: C.dim },
  size: { minWidth: 92, minHeight: 84, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.soft, justifyContent: 'center', gap: 1 },
  more: { alignItems: 'center', justifyContent: 'center', backgroundColor: C.soft, borderCurve: 'continuous' },
  plastics: { width: 220, paddingTop: 12 },
  ways: { flexDirection: 'row', gap: 10, marginTop: 12 }, way: { minHeight: 44, borderRadius: 22, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.soft }, dot: { width: 22, height: 22 },
  unit: { minHeight: 84, justifyContent: 'center', paddingHorizontal: 8 },
});

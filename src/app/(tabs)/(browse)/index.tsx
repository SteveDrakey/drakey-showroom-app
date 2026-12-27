import InfoIcon from '@expo/material-symbols/info.xml';
import { Stack, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';

import { arrangeMenu } from '@/components/arrange-menu';
import { Groups, useColumns } from '@/components/grid';
import { Shelf } from '@/components/shelf';
import { Button, Choice, Txt } from '@/components/ui';
import { FEATURED, groupBy, mixed, NEWEST, sorted, TALLEST, WAYS, type Group, type Way } from '@/lib/arrange';
import { newInShop, priceAt, trendingOf, useCatalog, type Item } from '@/lib/catalog';
import { anyFive } from '@/lib/choice';
import { usePrefs } from '@/lib/prefs';
import { tallest, useTowers } from '@/lib/towers';

/** Christmas comes first from mid November, while there's time to post it, and goes with the decorations. */
const festive = () => { const d = new Date(), m = d.getMonth(); return (m === 10 && d.getDate() > 14) || m === 11; };
const early = () => { const d = new Date(); return festive() && (d.getMonth() === 10 || d.getDate() < 15); };
const ios = Platform.OS === 'ios', ALL = 'All';

/** Every model, the way Photos does it: the lot is there from the start, one from each city first, and a tap at the top narrows it down. */
export default function Browse() {
  const router = useRouter();
  const { items, bySlug, trending, offline, refresh } = useCatalog();
  const { scale } = usePrefs(), { metres } = useTowers(), { cols, page, across } = useColumns(true), top = useRef<() => void>(null);
  const [refreshing, setRefreshing] = useState(false);
  // undefined: whatever suits what's being shown, until they choose
  const [chosenSort, setSort] = useState<string>(), [chosenWay, setWay] = useState<Way | null>(), [only, setOnly] = useState(ALL);
  const cards = useMemo(() => items.filter(i => i.card), [items]);
  const [before, after] = useMemo((): [Group[], Group[]] => [[
    ...(festive() ? [{ name: 'Christmas', items: cards.filter(i => i.category === 'Christmas') }] : []),
    { name: 'Trending', items: trendingOf(trending, bySlug) },
  ].filter(p => p.items.length), [
    { name: 'Tallest', items: tallest(cards, 20) },
    { name: 'New', items: cards.filter(newInShop) },
    ...(scale ? [{ name: `1:${scale}`, items: cards.filter(i => priceAt(i, scale, bySlug) !== undefined) }] : []),
  ].filter(p => p.items.length)], [cards, bySlug, trending, scale]);
  const areas = useMemo(() => groupBy('Area', cards, metres).filter(g => g.items.some(i => i.place)), [cards, metres]);
  const names = [ALL, ...[...before, ...areas, ...after].map(p => p.name)];

  const area = areas.find(p => p.name === only), part = area ?? [...before, ...after].find(p => p.name === only), at = part?.name ?? ALL;
  const sort = chosenSort ?? (at === 'Tallest' ? TALLEST : at === 'New' ? NEWEST : FEATURED);
  // a part of the world is under its cities, unless they want the cheapest of the lot
  const way = chosenWay !== undefined ? chosenWay : area && sort === FEATURED ? 'Area' : null;
  const hot = before.find(p => p.name === 'Trending' && p.items.length > 3), xmas = early() ? before.find(p => p.name === 'Christmas') : undefined;
  const plain = !part && !way && sort === FEATURED;
  const groups = useMemo((): Group[] => {
    const shown = part?.items ?? cards;
    if (way) { const all = groupBy(way, sorted(shown, sort), metres, sort); return all.length > 1 ? all : [{ name: '', items: all[0]?.items ?? [] }]; }
    if (!plain) return [{ name: '', items: sorted(shown, sort) }];
    // two rows from round the world, then what's trending, then the rest. None of them twice in one look
    const busy = new Set<Item>(hot?.items), all = mixed(cards, busy), first = all.filter(i => !busy.has(i)).slice(0, Math.max(4, cols * 2));
    return [{ name: '', items: first }, { name: 'More Models', items: all.filter(i => !first.includes(i)) }];
  }, [part, cards, way, sort, metres, plain, hot, cols]);

  const show = (name: string) => { setOnly(name); top.current?.(); };
  const inset = { marginLeft: page.paddingLeft, marginRight: page.paddingRight };
  const five = (label: string, these: () => Item[]) => <Button symbol={{ ios: 'chart.bar.fill', android: 'bar_chart' }} label={label} onPress={() => router.push({ pathname: '/together', params: { these: these().map(i => i.slug).join() } })} style={inset} />;

  return (
    <>
      <Stack.Screen options={{ title: part ? at : 'Browse' }} />
      <Stack.Toolbar placement="right">
        {arrangeMenu({ ways: WAYS, way, onWay: setWay, sort, onSort: setSort, show: { names, at, onShow: show } })}
        <Stack.Toolbar.Button icon={ios ? 'info' : InfoIcon} accessibilityLabel="About the shop" onPress={() => router.push('/about')} />
      </Stack.Toolbar>
      <Groups small top={top} groups={groups} heights={at === 'Tallest'} refreshing={refreshing} onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }}
        header={
          <View style={[across, { gap: 16 }]}>
            {offline && <Txt type="subheadline" dim accessibilityLiveRegion="polite" style={page}>No connection. Photos and 3D will load when you’re back online.</Txt>}
            {/* ends where a Duo's column of buttons starts: a button can't be pressed under another */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginRight: page.paddingRight - 16 }} contentContainerStyle={{ paddingLeft: page.paddingLeft, paddingRight: 16, gap: 8 }}>
              {names.map(name => <Choice key={name} label={name} on={name === at} onPress={() => show(name)} />)}
            </ScrollView>
            {ios && at === 'Tallest' && five('Stand the 5 Tallest Side by Side', () => tallest(cards))}
          </View>
        }
        between={plain ? (
          <View style={[across, { gap: 16, paddingTop: 4, paddingBottom: 12 }]}>
            {xmas && <Shelf tiles title="Christmas" items={xmas.items} onAll={() => show('Christmas')} />}
            {hot && <Shelf tiles title="Trending" note="Most looked at on Etsy lately" items={hot.items} onAll={() => show('Trending')} />}
            {ios && five('Stand Five Side by Side in 3D', () => anyFive(cards))}
          </View>
        ) : undefined}
        footer={<Txt type="subheadline" dim style={{ textAlign: 'center' }}>{(n => `${n} Model${n === 1 ? '' : 's'}`)((part?.items ?? cards).length)}</Txt>} />
    </>
  );
}

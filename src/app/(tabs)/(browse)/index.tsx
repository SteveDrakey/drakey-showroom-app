import InfoIcon from '@expo/material-symbols/info.xml';
import { Stack, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';

import { arrangeMenu } from '@/components/arrange-menu';
import { Groups } from '@/components/grid';
import { Shelf } from '@/components/shelf';
import { Button, Choice, Txt } from '@/components/ui';
import { FEATURED, groupBy, listOf, mixed, sorted, TALLEST, WAYS, type Group, type Way } from '@/lib/arrange';
import { newInShop, priceAt, trendingOf, useCatalog, type Item } from '@/lib/catalog';
import { anyFive } from '@/lib/choice';
import { useColumns } from '@/lib/edges';
import { usePrefs } from '@/lib/prefs';
import { useTowers } from '@/lib/towers';

/** Christmas comes first from mid November, while there's time to post it, and goes with the decorations. */
const festive = () => { const d = new Date(), m = d.getMonth(); return (m === 10 && d.getDate() > 14) || m === 11; };
const early = () => { const d = new Date(); return festive() && (d.getMonth() === 10 || d.getDate() < 15); };
const ios = Platform.OS === 'ios', ALL = 'All Models';

/** Every model's here from the start: a few from round the world, then a row to swipe through for each part of it. Every name at the top and every heading opens a page of its own, so there's always the same way back. */
export default function Browse() {
  const router = useRouter();
  const { items, bySlug, trending, offline, refresh } = useCatalog();
  const { scale } = usePrefs(), { metres } = useTowers(), { cols, page, across } = useColumns(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sort, setSort] = useState(FEATURED), [chosen, setWay] = useState<Way | null>();
  // by area, unless they want the cheapest of the lot
  const way = chosen !== undefined ? chosen : sort === FEATURED ? 'Area' : null;
  const cards = useMemo(() => items.filter(i => i.card), [items]);
  const hot = useMemo(() => trendingOf(trending, bySlug), [trending, bySlug]), xmas = useMemo(() => (festive() ? cards.filter(i => i.category === 'Christmas') : []), [cards]);
  const pages = useMemo(() => new Map([
    [ALL, listOf('all', ALL)] as const,
    ...(xmas.length ? [['Christmas', listOf('type', 'Christmas')] as const] : []),
    ...(hot.length ? [['Trending', listOf('trending', 'Trending')] as const] : []),
    ...groupBy('Area', cards, metres).filter(g => g.items.some(i => i.place)).map(g => [g.name, listOf('all', ALL, [['Area', g.name]])] as const),
    ['Tallest', listOf('tall', 'Tallest')] as const,
    ...(cards.some(newInShop) ? [['New', listOf('new', 'New')] as const] : []),
    ...(scale && cards.some(i => priceAt(i, scale, bySlug) !== undefined) ? [[`1:${scale}`, listOf('scale', `1:${scale}`)] as const] : []),
  ]), [cards, bySlug, hot, xmas, metres, scale]);
  const open = (name: string) => { const to = pages.get(name); if (to) router.push(to); };

  const plain = way === 'Area' && sort === FEATURED, trends = hot.length > 3;
  const groups = useMemo((): Group[] => {
    if (!way) return [{ name: '', items: sort === FEATURED ? mixed(cards) : sorted(cards, sort) }];
    const parts = groupBy(way, sorted(cards, sort), metres, sort);
    if (!plain) return parts;
    // two rows from round the world, then what's trending, then each part of it. The ones they've just seen wait a turn
    const busy = new Set<Item>(trends ? hot : []), first = mixed(cards, busy).filter(i => !busy.has(i)).slice(0, Math.max(4, cols * 2));
    const seen = new Set([...first, ...busy]);
    return [{ name: '', items: first }, ...parts.map(g => ({ ...g, items: mixed(g.items, seen) }))];
  }, [cards, way, sort, metres, plain, hot, trends, cols]);

  return (
    <>
      <Stack.Toolbar placement="right">
        {arrangeMenu({ ways: WAYS, way, onWay: setWay, sort, onSort: setSort, go: { names: [...pages.keys()], onGo: open } })}
        <Stack.Toolbar.Button icon={ios ? 'info' : InfoIcon} accessibilityLabel="About the shop" onPress={() => router.push('/about')} />
      </Stack.Toolbar>
      {/* put in another order, it starts from the top again: halfway down, nothing would seem to have happened */}
      <Groups key={`${way} ${sort}`} groups={groups} heights={sort === TALLEST} onOpen={name => router.push(listOf('all', ALL, way ? [[way, name]] : [], sort))} refreshing={refreshing} onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }}
        header={
          <View style={[across, { gap: 16 }]}>
            {offline && <Txt type="subheadline" dim accessibilityLiveRegion="polite" style={page}>No connection. Photos and 3D will load when you’re back online.</Txt>}
            {/* ends where a Duo's column of buttons starts: a button can't be pressed under another */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginRight: page.paddingRight - 16 }} contentContainerStyle={{ paddingLeft: page.paddingLeft, paddingRight: 16, gap: 8 }}>
              {[...pages.keys()].map(name => <Choice key={name} label={name} on={false} onPress={() => open(name)} />)}
            </ScrollView>
          </View>
        }
        between={plain ? (
          <View style={[across, { gap: 16, paddingTop: 4, paddingBottom: 12 }]}>
            {early() && xmas.length > 0 && <Shelf tiles title="Christmas" items={xmas} onAll={() => open('Christmas')} />}
            {trends && <Shelf tiles title="Trending" note="Most looked at on Etsy lately" items={hot} onAll={() => open('Trending')} />}
            {ios && <Button symbol={{ ios: 'chart.bar.fill', android: 'bar_chart' }} label="Stand Five Side by Side in 3D" style={{ marginLeft: page.paddingLeft, marginRight: page.paddingRight }}
              onPress={() => router.push({ pathname: '/together', params: { these: anyFive(cards).map(i => i.slug).join() } })} />}
          </View>
        ) : undefined}
        footer={way ? <Button symbol={{ ios: 'square.grid.3x3', android: 'grid_view' }} label={`See All ${cards.length} Models`} onPress={() => open(ALL)} style={{ marginTop: 8 }} />
          : <Txt type="subheadline" dim style={{ textAlign: 'center' }}>{`${cards.length} Models`}</Txt>} />
    </>
  );
}

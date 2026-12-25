import SortIcon from '@expo/material-symbols/sort.xml';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform } from 'react-native';

import { newInShop, priceAt, trendingOf, useCatalog, type Item } from '@/lib/catalog';
import { tally } from '@/lib/search';
import { tallest, useTowers } from '@/lib/towers';

import { Grid, Groups, type Group } from './grid';
import { Button } from './ui';

const SORTS: Record<string, ((a: Item, b: Item) => number) | null> = {
  Standard: null,
  // how many people have hearted it on Etsy
  'Most popular': (a, b) => b.favourites - a.favourites,
  'Newest first': (a, b) => (b.created ?? 0) - (a.created ?? 0),
  'Lowest price': (a, b) => (a.from ?? Infinity) - (b.from ?? Infinity),
  'Tallest building': (a, b) => (b.realHeight ?? 0) - (a.realHeight ?? 0),
  Name: (a, b) => a.name.localeCompare(b.name),
};

const GROUPS = ['Area', 'Type', 'Building height'] as const;
const REST = 'Everything Else', AREA = 3;   // a city needs this many for a heading of its own

function groupBy(what: (typeof GROUPS)[number], items: Item[], metres: (m: number) => string): Group[] {
  const cities = new Set(tally(items, i => i.place?.city).filter(([, n]) => n >= AREA).map(([k]) => k));
  const tall = ['Megatall, ' + metres(600) + ' and Up', `Supertall, ${metres(300)} and Up`, `Under ${metres(300)}`];
  const of = (i: Item) => what === 'Type' ? i.category
    : what === 'Area' ? (!i.place ? REST : i.place.city && cities.has(i.place.city) ? i.place.city : 'Other Places')
    : !i.realHeight || i.model.mount ? REST : tall[i.realHeight >= 600 ? 0 : i.realHeight >= 300 ? 1 : 2];
  const last = (k: string) => (k === REST ? 2 : k === 'Other Places' ? 1 : 0), names = tally(items, of).map(([k]) => k);
  return (what === 'Building height' ? [...tall, REST].filter(k => names.includes(k)) : names.sort((a, b) => last(a) - last(b))).map(name => ({ name, items: items.filter(i => of(i) === name) }));
}

/** All the models, or those of one type, city (set: without its Christmas ones), country or scale, or the new ones, or the tallest. */
export default function ListScreen() {
  const { by, of } = useLocalSearchParams<{ by: string; of: string }>();
  const router = useRouter();
  const { items, bySlug, trending } = useCatalog();
  const [sort, setSort] = useState(by === 'tall' || by === 'ten' ? 'Tallest building' : 'Standard'), [group, setGroup] = useState<(typeof GROUPS)[number] | null>(null), { metres } = useTowers();
  const shown = useMemo(() => {
    const some = by === 'trending' ? trendingOf(trending, bySlug) : by === 'ten' ? tallest(items.filter(i => i.card), 10) : items.filter(i => i.card && (by === 'all' || (by === 'new' ? newInShop(i) : by === 'tall' ? i.realHeight && !i.model.mount : by === 'scale' ? priceAt(i, Number(of.slice(2)), bySlug) !== undefined : by === 'set' ? i.place?.city === of && i.category !== 'Christmas' : (by === 'type' ? i.category : by === 'city' ? i.place?.city : i.place?.country) === of)));
    const s = SORTS[sort];
    return s ? some.sort(s) : some;
  }, [items, bySlug, trending, by, of, sort]);
  // only the ways that split this list up
  const ways = useMemo(() => GROUPS.map(g => [g, groupBy(g, shown, metres)] as const).filter(([, l]) => l.length > 1), [shown, metres]);
  const groups = ways.find(([g]) => g === group)?.[1];
  const top = Platform.OS === 'ios' ? tallest(shown) : [];
  const beside = top.length > 1 ? <Button symbol={{ ios: 'chart.bar.fill', android: 'bar_chart' }} label={`Stand the ${top.length} Tallest Side by Side`}
        onPress={() => router.push({ pathname: '/together', params: { these: top.map(i => i.slug).join() } })} /> : undefined;
  return (
    <>
      <Stack.Screen options={{ title: of }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon={Platform.OS === 'ios' ? 'arrow.up.arrow.down' : SortIcon} accessibilityLabel="Group and sort">
          {ways.length > 0 && (
            <Stack.Toolbar.Menu inline title="Group By">
              {[null, ...ways.map(([g]) => g)].map(g => <Stack.Toolbar.MenuAction key={g ?? 'none'} isOn={g === (groups ? group : null)} onPress={() => setGroup(g)}>{g ?? 'No groups'}</Stack.Toolbar.MenuAction>)}
            </Stack.Toolbar.Menu>
          )}
          <Stack.Toolbar.Menu inline title="Sort By">
            {Object.keys(SORTS).map(s => <Stack.Toolbar.MenuAction key={s} isOn={s === sort} onPress={() => setSort(s)}>{s}</Stack.Toolbar.MenuAction>)}
          </Stack.Toolbar.Menu>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      {groups ? <Groups groups={groups} header={beside} /> : <Grid items={shown} ListHeaderComponent={beside} />}
    </>
  );
}

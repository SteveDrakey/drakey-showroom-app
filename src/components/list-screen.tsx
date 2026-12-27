import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform } from 'react-native';

import { cityOf, FEATURED, groupBy, listOf, mixed, NEWEST, oneEach, sorted, TALLEST, WAYS, type Way } from '@/lib/arrange';
import { newInShop, priceAt, trendingOf, useCatalog, type Item } from '@/lib/catalog';
import { tallest, useTowers } from '@/lib/towers';

import { arrangeMenu } from './arrange-menu';
import { Groups } from './grid';
import { Button, Txt } from './ui';

// in an order of their own, that means something
const RANKED = ['round', 'trending', 'also', 'fits'];

/** What's behind a heading: all the models, or those of one type, city (set: without its Christmas ones), country or scale, the new ones, the tallest, one from each place (round), what's trending, what goes with one model (also) or with all of theirs (fits). */
export default function ListScreen() {
  const { by, of, inside, sort: had } = useLocalSearchParams<{ by: string; of: string; inside?: string; sort?: string }>();
  const router = useRouter();
  const { items, bySlug, trending } = useCatalog(), { metres, also, goesWith } = useTowers();
  const [sort, setSort] = useState(had ?? (by === 'tall' || by === 'ten' ? TALLEST : by === 'new' ? NEWEST : FEATURED)), [chosen, setWay] = useState<Way | null>();
  const cards = items.filter(i => i.card), one = by === 'also' ? bySlug.get(of) : undefined, others = one && also(one);
  const is = (i: Item) => by === 'all' || (by === 'new' ? newInShop(i) : by === 'tall' ? !!i.realHeight && !i.model.mount : by === 'scale' ? priceAt(i, Number(of.slice(2)), bySlug) !== undefined
    : by === 'set' ? i.place?.city === of && i.category !== 'Christmas' : (by === 'type' ? i.category : by === 'city' ? cityOf(i) : i.place?.country) === of);
  const start = by === 'trending' ? trendingOf(trending, bySlug) : by === 'round' ? oneEach(cards, trendingOf(trending, bySlug)) : by === 'also' ? others?.items ?? [] : by === 'fits' ? goesWith() : by === 'ten' ? tallest(cards, 10) : cards.filter(is);
  const into = (inside ? JSON.parse(inside) : []) as [Way, string][];
  const these = into.reduce((l, [w, name]) => groupBy(w, l, metres).find(g => g.name === name)?.items ?? [], start);
  const shown = sort === FEATURED && !RANKED.includes(by) ? mixed(these) : sorted(these, sort);
  // only the ways that split this list up. A part of the world is under its cities, unless they want the cheapest of the lot
  const ways = WAYS.map(w => [w, groupBy(w, shown, metres, sort)] as const).filter(([, l]) => l.length > 1);
  const way = chosen !== undefined ? chosen : into.at(-1)?.[0] === 'Area' && sort === FEATURED ? 'Area' : null, groups = ways.find(([w]) => w === way)?.[1];
  const top = Platform.OS === 'ios' ? tallest(shown) : [];
  return (
    <>
      <Stack.Screen options={{ title: into.at(-1)?.[1] ?? (others ? (others.bought ? 'Also Bought' : 'Goes Well With It') : of) }} />
      <Stack.Toolbar placement="right">{arrangeMenu({ ways: ways.map(([w]) => w), way: groups ? way : null, onWay: setWay, sort, onSort: setSort })}</Stack.Toolbar>
      <Groups key={`${groups ? way : ''} ${sort}`} groups={groups ?? [{ name: '', items: shown }]} heights={by === 'tall' || by === 'ten'} onOpen={name => way && router.push(listOf(by, of, [...into, [way, name]], sort))}
        header={top.length > 1 ? <Button symbol={{ ios: 'chart.bar.fill', android: 'bar_chart' }} label={`Stand the ${top.length} Tallest Side by Side`}
          onPress={() => router.push({ pathname: '/together', params: { these: top.map(i => i.slug).join() } })} /> : undefined}
        footer={<Txt type="subheadline" dim style={{ textAlign: 'center' }}>{`${shown.length} Model${shown.length === 1 ? '' : 's'}`}</Txt>} />
    </>
  );
}

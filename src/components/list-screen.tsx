import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform } from 'react-native';

import { FEATURED, groupBy, sorted, TALLEST, WAYS, type Way } from '@/lib/arrange';
import { newInShop, priceAt, trendingOf, useCatalog } from '@/lib/catalog';
import { tallest, useTowers } from '@/lib/towers';

import { arrangeMenu } from './arrange-menu';
import { Grid, Groups } from './grid';
import { Button } from './ui';

/** All the models, or those of one type, city (set: without its Christmas ones), country or scale, or the new ones, or the tallest. */
export default function ListScreen() {
  const { by, of } = useLocalSearchParams<{ by: string; of: string }>();
  const router = useRouter();
  const { items, bySlug, trending } = useCatalog();
  const [sort, setSort] = useState(by === 'tall' || by === 'ten' ? TALLEST : FEATURED), [way, setWay] = useState<Way | null>(null), { metres } = useTowers();
  const shown = useMemo(() => sorted(by === 'trending' ? trendingOf(trending, bySlug) : by === 'ten' ? tallest(items.filter(i => i.card), 10)
    : items.filter(i => i.card && (by === 'all' || (by === 'new' ? newInShop(i) : by === 'tall' ? i.realHeight && !i.model.mount : by === 'scale' ? priceAt(i, Number(of.slice(2)), bySlug) !== undefined : by === 'set' ? i.place?.city === of && i.category !== 'Christmas' : (by === 'type' ? i.category : by === 'city' ? i.place?.city : i.place?.country) === of))), sort),
  [items, bySlug, trending, by, of, sort]);
  // only the ways that split this list up
  const ways = useMemo(() => WAYS.map(w => [w, groupBy(w, shown, metres, sort)] as const).filter(([, l]) => l.length > 1), [shown, metres, sort]);
  const groups = ways.find(([w]) => w === way)?.[1];
  const top = Platform.OS === 'ios' ? tallest(shown) : [];
  const beside = top.length > 1 ? <Button symbol={{ ios: 'chart.bar.fill', android: 'bar_chart' }} label={`Stand the ${top.length} Tallest Side by Side`}
        onPress={() => router.push({ pathname: '/together', params: { these: top.map(i => i.slug).join() } })} /> : undefined;
  return (
    <>
      <Stack.Screen options={{ title: of }} />
      <Stack.Toolbar placement="right">{arrangeMenu({ ways: ways.map(([w]) => w), way: groups ? way : null, onWay: setWay, sort, onSort: setSort })}</Stack.Toolbar>
      {groups ? <Groups groups={groups} header={beside} /> : <Grid items={shown} ListHeaderComponent={beside} />}
    </>
  );
}

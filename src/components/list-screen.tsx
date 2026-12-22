import SortIcon from '@expo/material-symbols/sort.xml';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform } from 'react-native';

import { newInShop, useCatalog, type Item } from '@/lib/catalog';
import { tallest } from '@/lib/towers';

import { Grid } from './grid';
import { Button } from './ui';

const SORTS: Record<string, ((a: Item, b: Item) => number) | null> = {
  'Our order': null,
  'Newest first': (a, b) => (b.created ?? 0) - (a.created ?? 0),
  'Lowest price': (a, b) => (a.from ?? Infinity) - (b.from ?? Infinity),
  'Tallest building': (a, b) => (b.realHeight ?? 0) - (a.realHeight ?? 0),
  Name: (a, b) => a.name.localeCompare(b.name),
};

/** All the models, or those of one type, city, country or scale, or the new ones, or the tallest. */
export default function ListScreen() {
  const { by, of } = useLocalSearchParams<{ by: string; of: string }>();
  const router = useRouter();
  const { items } = useCatalog();
  const [sort, setSort] = useState(by === 'tall' || by === 'ten' ? 'Tallest building' : 'Our order');
  const shown = useMemo(() => {
    const some = by === 'ten' ? tallest(items.filter(i => i.card), 10) : items.filter(i => i.card && (by === 'all' || (by === 'new' ? newInShop(i) : by === 'tall' ? i.realHeight && !i.model.mount : by === 'scale' ? i.sizes.some(s => `1:${s.ratio}` === of) : (by === 'type' ? i.category : by === 'city' ? i.place?.city : i.place?.country) === of)));
    const s = SORTS[sort];
    return s ? some.sort(s) : some;
  }, [items, by, of, sort]);
  const top = Platform.OS === 'ios' ? tallest(shown) : [];
  return (
    <>
      <Stack.Screen options={{ title: of }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon={Platform.OS === 'ios' ? 'arrow.up.arrow.down' : SortIcon} accessibilityLabel="Sort">
          {Object.keys(SORTS).map(s => <Stack.Toolbar.MenuAction key={s} isOn={s === sort} onPress={() => setSort(s)}>{s}</Stack.Toolbar.MenuAction>)}
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <Grid items={shown} ListHeaderComponent={top.length > 1 ? <Button symbol={{ ios: 'chart.bar.fill', android: 'bar_chart' }} label={`Stand the ${top.length} Tallest Side by Side`}
        onPress={() => router.push({ pathname: '/together', params: { these: top.map(i => i.slug).join() } })} /> : undefined} />
    </>
  );
}

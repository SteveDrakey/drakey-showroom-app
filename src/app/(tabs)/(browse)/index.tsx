import InfoIcon from '@expo/material-symbols/info.xml';
import { Stack, useRouter } from 'expo-router';
import { Fragment, useMemo, useState } from 'react';
import { Platform, RefreshControl, ScrollView, StyleSheet } from 'react-native';

import { Shelf } from '@/components/shelf';
import { Button, Txt } from '@/components/ui';
import { newInShop, priceAt, trendingOf, useCatalog } from '@/lib/catalog';
import { anyFive } from '@/lib/choice';
import { useEdges } from '@/lib/edges';
import { usePrefs } from '@/lib/prefs';
import { tally } from '@/lib/search';
import { C } from '@/lib/theme';
import { tallest } from '@/lib/towers';

/** Christmas comes first from mid November, while there's time to post it, and goes with the decorations. */
const festive = () => { const d = new Date(), m = d.getMonth(); return (m === 10 && d.getDate() > 14) || m === 11; };

export default function Browse() {
  const router = useRouter();
  const { items, bySlug, trending, offline, refresh } = useCatalog();
  const { scale } = usePrefs(), { left, right } = useEdges(), clear = { marginLeft: 16 + left, marginRight: 16 + right };
  const [refreshing, setRefreshing] = useState(false);
  const cards = useMemo(() => items.filter(i => i.card), [items]);
  const shelves = useMemo(() => {
    const types = tally(cards, i => i.category).filter(([k, n]) => n > 2 && (k !== 'Christmas' || festive())).map(([k]) => ({ by: 'type', of: k, items: cards.filter(i => i.category === k) }));
    const fresh = { by: 'new', of: 'New', items: cards.filter(newInShop).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)) };
    const hot = { by: 'trending', of: 'Trending', items: trendingOf(trending, bySlug) };
    const mine = { by: 'scale', of: `1:${scale}`, items: scale ? cards.filter(i => priceAt(i, scale, bySlug) !== undefined) : [] };
    // the two cities with the most, for people who collect a skyline
    const cities = tally(cards, i => i.place?.city).slice(0, 2).map(([k]) => ({ by: 'city', of: k, items: cards.filter(i => i.place?.city === k) }));
    const early = new Date().getMonth() === 10 || new Date().getDate() < 15, xmas = types.filter(s => s.of === 'Christmas');
    return [...(early ? xmas : []), ...(fresh.items.length > 1 ? [fresh] : []), ...(hot.items.length > 3 ? [hot] : []),
      { by: 'tall', of: 'Tallest First', items: tallest(cards, 99) }, ...(mine.items.length ? [mine] : []), ...cities, ...types.filter(s => s.of !== 'Christmas'), ...(early ? [] : xmas)];
  }, [cards, bySlug, trending, scale]);

  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon={Platform.OS === 'ios' ? 'info' : InfoIcon} accessibilityLabel="About the shop" onPress={() => router.push('/about')} />
      </Stack.Toolbar>
      <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: C.bg }} contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }} />}>
        {offline && <Txt type="subheadline" dim accessibilityLiveRegion="polite" style={clear}>No connection. Photos and 3D will load when you’re back online.</Txt>}
        {shelves.map((s, i) => (
          <Fragment key={s.of}>
            <Shelf title={s.by === 'scale' ? `At Your Scale, ${s.of}` : s.of} note={s.by === 'trending' ? 'Most looked at on Etsy lately' : undefined} items={s.items} big={!i} onAll={() => router.push({ pathname: '/list', params: { by: s.by, of: s.of } })} />
            {s.by === 'tall' && Platform.OS === 'ios' && <Button symbol={{ ios: 'dice', android: 'casino' }} label="Stand Five Side by Side" onPress={() => router.push({ pathname: '/together', params: { these: anyFive(cards).map(x => x.slug).join() } })} style={clear} />}
          </Fragment>
        ))}
        <Button label={`See All ${cards.length} Models`} onPress={() => router.push({ pathname: '/list', params: { by: 'all', of: 'All Models' } })} style={clear} />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  page: { paddingVertical: 8, gap: 24 },
});

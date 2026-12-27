import InfoIcon from '@expo/material-symbols/info.xml';
import { Stack, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';

import { arrangeMenu } from '@/components/arrange-menu';
import { Groups, useColumns } from '@/components/grid';
import { Shelf } from '@/components/shelf';
import { Button, Choice, Txt } from '@/components/ui';
import { groupBy, sorted, WAYS, type Group, type Way } from '@/lib/arrange';
import { newInShop, priceAt, trendingOf, useCatalog } from '@/lib/catalog';
import { anyFive } from '@/lib/choice';
import { usePrefs } from '@/lib/prefs';
import { tallest, useTowers } from '@/lib/towers';

/** Christmas comes first from mid November, while there's time to post it, and goes with the decorations. */
const festive = () => { const d = new Date(), m = d.getMonth(); return (m === 10 && d.getDate() > 14) || m === 11; };
const early = () => { const d = new Date(); return festive() && (d.getMonth() === 10 || d.getDate() < 15); };
const ios = Platform.OS === 'ios';

/** Every model, the way Photos does it: the lot is there from the start, under the parts of the world, and a tap at the top narrows it down. */
export default function Browse() {
  const router = useRouter();
  const { items, bySlug, trending, offline, refresh } = useCatalog();
  const { scale } = usePrefs(), { metres } = useTowers(), { page, across } = useColumns(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sort, setSort] = useState('Standard'), [way, setWay] = useState<Way | null>('Area'), [only, setOnly] = useState<string | null>(null);
  const cards = useMemo(() => sorted(items.filter(i => i.card), sort), [items, sort]);
  const picks = useMemo((): Group[] => [
    ...(festive() ? [{ name: 'Christmas', items: cards.filter(i => i.category === 'Christmas') }] : []),
    { name: 'New', items: cards.filter(newInShop).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)) },
    { name: 'Trending', items: trendingOf(trending, bySlug) },
    { name: 'Tallest', items: tallest(cards, 99) },
    ...(scale ? [{ name: `1:${scale}`, items: cards.filter(i => priceAt(i, scale, bySlug) !== undefined) }] : []),
  ].filter(p => p.items.length), [cards, bySlug, trending, scale]);
  const whole = useMemo(() => (way ? groupBy(way, cards, metres, sort) : [{ name: 'All Models', items: cards }]), [way, cards, metres, sort]);
  const parts = way ? whole.filter(g => !picks.some(p => p.name === g.name)) : [];
  // a part of the world opens up into its cities, a type into the parts of the world
  const pick = picks.find(p => p.name === only), part = parts.find(p => p.name === only), inside = part && groupBy('Area', part.items, metres, sort);
  const groups = pick ? [{ ...pick, items: sorted(pick.items, sort) }] : inside ? (inside.length > 1 ? inside : [part]) : whole;
  const xmas = early() ? picks.find(p => p.name === 'Christmas') : undefined, hot = picks.find(p => p.name === 'Trending' && p.items.length > 3), top = pick?.name === 'Tallest' ? tallest(pick.items) : [];

  return (
    <>
      <Stack.Toolbar placement="right">
        {arrangeMenu({ ways: WAYS, way, onWay: w => { setWay(w); setOnly(null); }, sort, onSort: setSort })}
        <Stack.Toolbar.Button icon={ios ? 'info' : InfoIcon} accessibilityLabel="About the shop" onPress={() => router.push('/about')} />
      </Stack.Toolbar>
      <Groups small groups={groups} refreshing={refreshing} onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }}
        header={
          <View style={[across, { gap: 16 }]}>
            {offline && <Txt type="subheadline" dim accessibilityLiveRegion="polite" style={page}>No connection. Photos and 3D will load when you’re back online.</Txt>}
            {/* ends where a Duo's column of buttons starts: a button can't be pressed under another */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginRight: page.paddingRight - 16 }} contentContainerStyle={{ paddingLeft: page.paddingLeft, paddingRight: 16, gap: 8 }}>
              {[null, ...picks.map(p => p.name), ...parts.map(p => p.name)].map(name => <Choice key={name ?? 'All'} label={name ?? 'All'} on={name === (pick ?? part)?.name || (!name && !pick && !part)} onPress={() => setOnly(name)} />)}
            </ScrollView>
            {!pick && !part && (
              <>
                {xmas && <Shelf tiles title="Christmas" items={xmas.items} onAll={() => setOnly('Christmas')} />}
                {hot && <Shelf tiles title="Trending" note="Most looked at on Etsy lately" items={hot.items} onAll={() => setOnly('Trending')} />}
                {ios && <Button symbol={{ ios: 'dice', android: 'casino' }} label="Stand Five Side by Side" onPress={() => router.push({ pathname: '/together', params: { these: anyFive(cards).map(x => x.slug).join() } })} style={{ marginLeft: page.paddingLeft, marginRight: page.paddingRight }} />}
              </>
            )}
            {ios && top.length > 1 && <Button symbol={{ ios: 'chart.bar.fill', android: 'bar_chart' }} label={`Stand the ${top.length} Tallest Side by Side`} onPress={() => router.push({ pathname: '/together', params: { these: top.map(i => i.slug).join() } })} style={{ marginLeft: page.paddingLeft, marginRight: page.paddingRight }} />}
          </View>
        }
        footer={pick || part ? undefined : <Txt type="subheadline" dim style={{ textAlign: 'center' }}>{`${cards.length} Models`}</Txt>} />
    </>
  );
}

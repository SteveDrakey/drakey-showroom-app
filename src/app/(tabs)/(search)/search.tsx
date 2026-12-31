import { Stack, useRouter } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { Linking, Platform, ScrollView, View } from 'react-native';

import { Grid } from '@/components/grid';
import { SearchField } from '@/components/search-field';
import { Empty, Row, Section } from '@/components/ui';
import { cityOf, listOf } from '@/lib/arrange';
import { useCatalog } from '@/lib/catalog';
import { designIn, isCode, quietIn } from '@/lib/designs';
import { usePage } from '@/lib/edges';
import { search, tally } from '@/lib/search';
import { C } from '@/lib/theme';

const HINT = 'Buildings, cities, countries', android = Platform.OS === 'android';

export default function Search() {
  const router = useRouter(), page = usePage();
  const { items, shop } = useCatalog();
  const [typed, setTyped] = useState('');
  const query = useDeferredValue(typed.trim());
  const cards = useMemo(() => items.filter(i => i.card), [items]);
  const found = useMemo(() => search(cards, query), [cards, query]);
  const design = designIn(query);
  const lists = useMemo(() => [
    { title: 'Types', by: 'type', rows: tally(cards, i => i.category) },
    { title: 'Countries', by: 'country', rows: tally(cards, i => i.place?.country) },
    { title: 'Cities', by: 'city', rows: tally(cards, cityOf) },
  ], [cards]);

  return (
    <>
      {!android && <Stack.Screen options={{
        headerSearchBarOptions: {
          placeholder: HINT, autoCapitalize: 'none', hideWhenScrolling: false,
          onChangeText: e => setTyped(e.nativeEvent.text), onCancelButtonPress: () => setTyped(''), onClose: () => setTyped(''),
        },
      }} />}
      {android && <View style={{ backgroundColor: C.bg }}><SearchField value={typed} hint={HINT} onChange={setTyped} /></View>}
      {design && !found.length ? (
        // at the top, clear of the keyboard
        <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" style={{ backgroundColor: C.grouped }} contentContainerStyle={page}>
          <Section title="Private Design" note="It looks like a code or link we send for something being made for you."><Row label="Open the Design" last onPress={() => router.push({ pathname: '/concept/[key]', params: { key: design, ...(!isCode(design) && quietIn(query)) } })} /></Section>
        </ScrollView>
      ) : query ? (   // with nothing found, that's at the top as well
        <Grid items={found} ListEmptyComponent={<View style={{ paddingTop: 24 }}><Empty small symbol={{ ios: 'magnifyingglass', android: 'search' }} title={`No Results for “${query}”`} text="Check the spelling, or try a city or country. If we haven’t made it yet, ask us about it." action="Ask Us on Etsy" onAction={() => void Linking.openURL(shop)} /></View>} />
      ) : (
        <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="on-drag" style={{ backgroundColor: C.grouped }}
          contentContainerStyle={{ ...page, gap: 28 }}>
          {lists.map(l => (
            <Section key={l.by} title={l.title}>
              {l.rows.map(([k, n], i) => <Row key={k} label={k} detail={String(n)} last={i === l.rows.length - 1}
                onPress={() => router.push(listOf(l.by, k))} />)}
            </Section>
          ))}
        </ScrollView>
      )}
    </>
  );
}

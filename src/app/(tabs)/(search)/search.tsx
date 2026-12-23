import { Stack, useRouter } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { ScrollView } from 'react-native';

import { Grid } from '@/components/grid';
import { Empty, Row, Section } from '@/components/ui';
import { useCatalog } from '@/lib/catalog';
import { designIn } from '@/lib/designs';
import { search, tally } from '@/lib/search';
import { C } from '@/lib/theme';

export default function Search() {
  const router = useRouter();
  const { items } = useCatalog();
  const [typed, setTyped] = useState('');
  const query = useDeferredValue(typed.trim());
  const cards = useMemo(() => items.filter(i => i.card), [items]);
  const found = useMemo(() => search(cards, query), [cards, query]);
  const design = designIn(query);
  const lists = useMemo(() => [
    { title: 'Types', by: 'type', rows: tally(cards, i => i.category) },
    { title: 'Cities', by: 'city', rows: tally(cards, i => i.place?.city).slice(0, 8) },
    { title: 'Countries', by: 'country', rows: tally(cards, i => i.place?.country) },
  ], [cards]);

  return (
    <>
      <Stack.Screen options={{
        headerSearchBarOptions: {
          placeholder: 'Buildings, cities, countries', autoCapitalize: 'none', hideWhenScrolling: false,
          onChangeText: e => setTyped(e.nativeEvent.text), onCancelButtonPress: () => setTyped(''), onClose: () => setTyped(''),
        },
      }} />
      {query ? (
        <Grid items={found} ListEmptyComponent={design ? <Empty symbol={{ ios: 'number', android: 'tag' }} title="Is This a Private Design?" text="It looks like a code or link we send for something being made for you." action="Open the Design" onAction={() => router.push({ pathname: '/concept/[key]', params: { key: design } })} />
          : <Empty symbol={{ ios: 'magnifyingglass', android: 'search' }} title={`No Results for “${query}”`} text="Check the spelling, or try a city or country." />} />
      ) : (
        <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="on-drag" style={{ backgroundColor: C.grouped }}
          contentContainerStyle={{ padding: 16, gap: 28, maxWidth: 700, width: '100%', alignSelf: 'center' }}>
          <Section><Row label="All Models" detail={String(cards.length)} last onPress={() => router.push({ pathname: '/list', params: { by: 'all', of: 'All Models' } })} /></Section>
          {lists.map(l => (
            <Section key={l.by} title={l.title}>
              {l.rows.map(([k, n], i) => <Row key={k} label={k} detail={String(n)} last={i === l.rows.length - 1}
                onPress={() => router.push({ pathname: '/list', params: { by: l.by, of: k } })} />)}
            </Section>
          ))}
        </ScrollView>
      )}
    </>
  );
}

import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Picture } from '@/components/picture';
import { LINKS, Row, Section, Txt } from '@/components/ui';
import { useCatalog, type Item } from '@/lib/catalog';
import { ratioOf, useChoice } from '@/lib/choice';
import { earthLink, realView } from '@/lib/real';
import { C } from '@/lib/theme';
import { status, useTowers } from '@/lib/towers';
import { DrakeyMapView } from '@/modules/drakey-3d';

/** Everything to read about a model: its photos, the words, the reviews. */
export default function Details() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const item = useCatalog().bySlug.get(slug);
  return item ? <About item={item} /> : null;
}

function About({ item }: { item: Item }) {
  const router = useRouter(), { slug } = item;
  const { metres, rank } = useTowers();
  const { size, sizeLabel } = useChoice(item), times = ratioOf(item, size), now = status(item);
  const where = [item.place?.city, item.place?.country].filter((x, i, a) => x && a.indexOf(x) === i).join(', ');
  return (
    <>
    <Stack.Screen options={{ title: 'About This Model' }} />
    {/* Android has its own arrow back */}
    {DrakeyMapView && (
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
    )}
    <ScrollView contentInsetAdjustmentBehavior="automatic" onAccessibilityEscape={() => router.back()} style={{ backgroundColor: C.grouped }}>
    <SafeAreaView edges={['left', 'right']} style={styles.page}>
      <View>
        <Txt type="title2" bold accessibilityRole="header">{item.name}</Txt>
        {!!where && <Txt dim>{where}</Txt>}
      </View>
      {item.photos.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.photos}>
          {item.photos.map((p, i) => (
            <Pressable key={p.u} accessibilityRole="imagebutton" accessibilityLabel={`Photo ${i + 1} of ${item.photos.length}`} onPress={() => router.push({ pathname: '/photos/[slug]', params: { slug, at: i } })}>
              <Picture source={p.u} style={styles.photo} contentFit="cover" transition={150} />
            </Pressable>
          ))}
        </ScrollView>
      )}
      {(item.realHeight || item.geo) && (
        <Section title="The Real One">
          {item.realHeight && <Fact label="Height, to the very top" value={metres(item.realHeight)} />}
          {now && <Fact label="Today" value={now[0]} />}
          {item.realHeight && item.category === 'Skyscrapers' && <Fact label="In our shop" value={rank(item)!} />}
          {size && times && <Fact label="This model" value={`${sizeLabel(size)}, ${times.toLocaleString('en')} times smaller`} />}
          {/* the sheet closes first, as Apple asks: the map's a page, and it goes back to the model. Android has no map of its own, so that's Google Earth */}
          {item.geo && <Row label={now?.[1] ?? 'See Where It Stands'} last symbol={DrakeyMapView ? undefined : LINKS.out} onPress={() => (DrakeyMapView ? router.replace({ pathname: '/real/[slug]', params: { slug } }) : void Linking.openURL(earthLink(item, realView(item, null))).catch(() => {}))} />}
        </Section>
      )}
      <Txt selectable>{item.description}</Txt>
      {item.reviews.length > 0 && (
        <View style={{ gap: 10 }}>
          <Txt type="headline" accessibilityRole="header">Reviews on Etsy{item.rating ? ` · ${item.rating.avg.toFixed(1)} from ${item.rating.count}` : ''}</Txt>
          {item.reviews.map((r, i) => (
            <View key={i} style={styles.review}>
              <Txt type="subheadline" style={{ color: C.tint }} accessibilityLabel={`${r.r} out of 5`}>{'★'.repeat(r.r)}</Txt>
              {!!r.t && <Txt>{r.t}</Txt>}
            </View>
          ))}
        </View>
      )}
      <Section note="You pay on Etsy, never in this app, and the price there is the one that counts. Prices here are in pounds; Etsy can show them in your own currency. Colours vary a little between screens.">
        <Row label="See It on Etsy" symbol={LINKS.out} last onPress={() => void Linking.openURL(item.url)} />
      </Section>
    </SafeAreaView>
    </ScrollView>
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}, ${value}`} style={styles.fact}>
      <Txt>{label}</Txt>
      <Txt dim style={styles.value}>{value}</Txt>
      <View style={styles.rule} />
    </View>
  );
}

const styles = StyleSheet.create({
  fact: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16, paddingVertical: 12, minHeight: 50, alignItems: 'center' }, value: { flex: 1, textAlign: 'right' },
  rule: { position: 'absolute', left: 16, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: C.line },
  page: { padding: 16, paddingTop: 28, paddingBottom: 48, gap: 20 }, bleed: { marginHorizontal: -16 }, photos: { gap: 10, paddingHorizontal: 16 },
  photo: { width: 200, height: 200, borderRadius: 20, borderCurve: 'continuous', backgroundColor: C.soft },
  review: { backgroundColor: C.card, borderRadius: 20, borderCurve: 'continuous', padding: 16, gap: 4 },
});

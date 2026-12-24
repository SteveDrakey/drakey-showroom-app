import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Choice, Offline, Row, Section, Txt } from '@/components/ui';
import { SITE, useCatalog, type Cut, type Item } from '@/lib/catalog';
import { useChoice } from '@/lib/choice';
import { EXAMPLE, isBig, nearestCut, tooBig } from '@/lib/making';
import { usePrefs } from '@/lib/prefs';
import { C } from '@/lib/theme';

/** How a model comes apart, drawn from the file we print: its own cut, or the Burj Khalifa's when we haven't drawn its own. */
export default function CutPage() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { bySlug } = useCatalog(), item = bySlug.get(slug), example = bySlug.get(EXAMPLE);
  return item ? <HowItsCut item={item} from={item.cuts?.length ? item : example} /> : null;
}

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const joinedBy = ({ keys, dowels }: Cut) => (keys + dowels
  ? `joined by ${[keys && many(keys, 'printed key'), dowels && many(dowels, 'small dowel')].filter(Boolean).join(' and ')}` : 'and they slot together');

function HowItsCut({ item, from }: { item: Item; from?: Item }) {
  const router = useRouter();
  const { len, unit } = usePrefs(), { joint } = useCatalog(), { size } = useChoice(item);
  const own = from === item, cuts = from?.cuts ?? [];
  const [picked, setPicked] = useState<string>();
  const cut = cuts.find(c => c.u === picked) ?? (own ? nearestCut(cuts, size) : cuts.find(c => c.ratio === 1200) ?? cuts[0]);
  if (!cut) return null;
  const at = (s: { ratio: number | null; cm: number }) => (s.ratio ? `1:${s.ratio} (${len(s.cm)})` : len(s.cm));
  const comes = `${cut.pieces} pieces, ${joinedBy(cut)}`;
  // the size they've picked, when that isn't one we've drawn
  const theirs = size && !cuts.some(c => (c.ratio ? c.ratio === size.ratio : Math.abs(c.cm - size.cm) < 0.2)) ? size : null;
  return (
    <>
    <Stack.Screen options={{ title: 'How It’s Cut' }} />
    {/* Android has its own arrow back */}
    {Platform.OS === 'ios' && (
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
    )}
    <ScrollView contentInsetAdjustmentBehavior="automatic" onAccessibilityEscape={() => router.back()} style={{ backgroundColor: C.grouped }} contentContainerStyle={styles.page}>
      <View style={styles.gap}>
        {own && <Txt type="title2" bold accessibilityRole="header">{item.name}</Txt>}
        {own && <Txt>At {at(cut)} it comes in {comes}.</Txt>}
        {own && theirs && <Txt>{tooBig(item, theirs) ? `We work out the cuts for each size, so at ${at(theirs)} the joins may be in other places.` : `At ${at(theirs)} it ${isBig(item, theirs) ? 'may print' : 'usually prints'} in one piece.`}</Txt>}
        {!own && <Txt>We haven’t drawn the cuts for this one yet, so here’s our {from!.name} at {at(cut)}. It comes in {comes}.</Txt>}
        {!own && <Txt>We make our other tall models the same way. Anything under about {unit === 'cm' ? '25 cm' : '10 in'} usually prints in one piece.</Txt>}
      </View>
      {own && cuts.length > 1 && (
        <View style={styles.sizes}>
          {cuts.map(c => <Choice key={c.u} label={c.ratio ? `1:${c.ratio}` : len(c.cm)} on={c === cut} onPress={() => setPicked(c.u)} />)}
        </View>
      )}
      <View style={styles.gap}>
        <Picture key={cut.u} of={cut} tall={460} says={`${from!.name} at ${at(cut)}, put together, and beside it the ${cut.pieces} pieces apart`} />
        <Txt type="footnote" dim style={styles.under}>Drawn from the file we print. It’s together on the left and apart on the right.</Txt>
      </View>
      <Words title="Where We Cut">We follow lines the building already has, like a ledge or a band between floors. That makes the joins hard to spot.</Words>
      <Words title="How It Goes Together">Half of a printed key sits in each piece. One side of the key is flat, so the pieces only line up one way round. You push them together by hand and don’t need glue. Slim towers have small round dowels, and some models slot straight into each other.</Words>
      {joint && <Picture of={joint} tall={260} says="A printed key standing in the lower piece, and the next piece above it ready to go on" />}
      <Words title="Why We Cut">Our biggest printer makes pieces up to {len(32.5)} tall. Shorter pieces are also easier to pack for the post.</Words>
      {item.guide && (
        <Section>
          <Row label="Instructions" last onPress={() => void WebBrowser.openBrowserAsync(`${SITE}/guide/${item.slug}`).catch(() => {})} />
        </Section>
      )}
    </ScrollView>
    </>
  );
}

/** A drawing from the website, with nothing behind it so it suits light and dark. */
function Picture({ of: { u, w, h }, tall, says }: { of: { u: string; w: number; h: number }; tall: number; says: string }) {
  const [failed, setFailed] = useState(false);
  const width = Math.min(useWindowDimensions().width - 32, tall * w / h, 620);   // 620: an iPad shows this page narrower than its screen
  if (failed) return <Offline what="These drawings come" onRetry={() => setFailed(false)} />;
  return <Image source={u} accessible accessibilityLabel={says} contentFit="contain" transition={150} onError={() => setFailed(true)} style={{ width, height: width * h / w, alignSelf: 'center' }} />;
}

function Words({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 4 }}>
      <Txt type="headline" accessibilityRole="header">{title}</Txt>
      <Txt>{children}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, paddingTop: 28, paddingBottom: 48, gap: 20 }, gap: { gap: 8 }, under: { textAlign: 'center' },
  sizes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

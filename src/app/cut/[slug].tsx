import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Choice, Offline, Row, Section, Txt } from '@/components/ui';
import { SITE, useCatalog, type Cut, type Item } from '@/lib/catalog';
import { useChoice } from '@/lib/choice';
import { EXAMPLE, isBig, nearestCut, tooBig } from '@/lib/making';
import { usePrefs } from '@/lib/prefs';
import { C } from '@/lib/theme';

/** The pieces a model's made in and how they lie on the printer, drawn from the file we print. The Burj Khalifa's when we haven't drawn its own. */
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
    <Stack.Screen options={{ title: 'How It’s Made' }} />
    {/* Android has its own arrow back */}
    {Platform.OS === 'ios' && (
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
    )}
    <ScrollView contentInsetAdjustmentBehavior="automatic" onAccessibilityEscape={() => router.back()} style={{ backgroundColor: C.grouped }}>
    <SafeAreaView edges={['left', 'right']} style={styles.page}>
      <View style={styles.gap}>
        {own && <Txt type="title2" bold accessibilityRole="header">{item.name}</Txt>}
        {own && <Txt>At {at(cut)} it comes in {comes}.</Txt>}
        {own && theirs && <Txt>{tooBig(item, theirs) ? `We choose the joins for each size, so at ${at(theirs)} they may be in other places.` : `At ${at(theirs)} it ${isBig(item, theirs) ? 'may print' : 'usually prints'} in one piece.`}</Txt>}
        {!own && <Txt>We haven’t drawn this one’s pieces yet, so here’s our {from!.name} at {at(cut)}. It comes in {comes}.</Txt>}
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
      {!!cut.plates?.length && <OnThePrinter key={`${cut.u} plates`} cut={cut} plates={cut.plates} name={from!.name} />}
      <Words title="Where the Joins Go">They follow lines the building already has, like a ledge or a band between floors. That makes them hard to spot.</Words>
      <Words title="How It Goes Together">Half of a printed key sits in each piece. One side of the key is flat, so the pieces only line up one way round. You push them together by hand and don’t need glue. Slim towers have small round dowels, and some models slot straight into each other.</Words>
      {joint && <Picture of={joint} tall={260} says="A printed key standing in the lower piece, and the next piece above it ready to go on" />}
      <Words title="Why It’s in Pieces">Our biggest printer makes pieces up to {len(32.5)} tall. Shorter pieces are also easier to pack for the post.</Words>
      {item.guide && (
        <Section>
          <Row label="Instructions" last onPress={() => void WebBrowser.openBrowserAsync(`${SITE}/guide/${item.slug}`).catch(() => {})} />
        </Section>
      )}
    </SafeAreaView>
    </ScrollView>
    </>
  );
}

const hours = (t: string) => { const [, h = 0, m = 0] = (/^(?:(\d+)h)?\s*(?:(\d+)m)?$/.exec(t) ?? []).map(x => +(x ?? 0)); return h + m / 60; };
const weight = (g: number) => (g < 995 ? `${Math.round(g)} g` : `${(g / 1000).toFixed(1)} kg`);

/** Each print, with everything on it where it lies. */
function OnThePrinter({ cut, plates, name }: { cut: Cut; plates: NonNullable<Cut['plates']>; name: string }) {
  const n = plates.length, long = Math.max(1, Math.round(plates.reduce((t, p) => t + hours(p.time), 0))), heavy = weight(plates.reduce((t, p) => t + p.grams, 0));
  const all = cut.keys || cut.dowels ? `All ${cut.pieces} pieces print together, with the ${[cut.keys && 'keys', cut.dowels && 'dowels'].filter(Boolean).join(' and ')} that join them.` : `All ${cut.pieces} pieces print together.`;
  return (
    <View style={styles.gap}>
      <Words title="On the Printer">{n === 1 ? all : `It takes ${n} prints.`} {`That’s about ${many(long, 'hour')} of printing and ${heavy} of plastic.`}</Words>
      {plates.map((p, i) => (
        <View key={p.u} style={styles.gap}>
          <Picture of={p} tall={420} says={`${n > 1 ? `Print ${i + 1} of ${n}: the` : 'The'} pieces of ${name} standing on the printer`} />
          {n > 1 && <Txt type="footnote" dim style={styles.under}>Print {i + 1} of {n}, {p.time}, {weight(p.grams)}</Txt>}
        </View>
      ))}
    </View>
  );
}

/** A drawing from the website, with nothing behind it so it suits light and dark. */
function Picture({ of: { u, w, h }, tall, says }: { of: { u: string; w: number; h: number }; tall: number; says: string }) {
  const [failed, setFailed] = useState(false);
  const [room, setRoom] = useState(0), width = Math.min(room, tall * w / h);
  if (failed) return <Offline what="These drawings come" onRetry={() => setFailed(false)} />;
  return (
    <View onLayout={e => setRoom(e.nativeEvent.layout.width)}>
      {room > 0 && <Image source={u} accessible accessibilityLabel={says} contentFit="contain" transition={150} onError={() => setFailed(true)} style={{ width, height: width * h / w, alignSelf: 'center' }} />}
    </View>
  );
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

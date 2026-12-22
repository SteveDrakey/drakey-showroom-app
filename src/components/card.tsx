import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { money, newInShop, type Item } from '@/lib/catalog';
import { useMine } from '@/lib/choice';
import { usePrefs } from '@/lib/prefs';
import { shareModel } from '@/lib/share';
import { C } from '@/lib/theme';
import { useTowers } from '@/lib/towers';

import { Disc, Heart, Txt } from './ui';

/** note: said in place of the price. onEdit: a button to change how they have it, where the heart was. */
export function Card({ item, note, onEdit }: { item: Item; note?: string; onEdit?: () => void }) {
  const { len, isSaved, toggle, isOwned, own, scale } = usePrefs();
  const { metres } = useTowers(), asMine = useMine();
  const a = item.sizes[0], b = item.sizes.at(-1);
  const range = !a || !b ? '' : a === b ? len(a.cm) : `${len(a.cm)} – ${len(b.cm)}`;
  const badge = newInShop(item) ? 'New' : item.soon ? 'Coming soon' : item.fullColour && item.category !== 'Christmas' ? 'Full colour' : null;
  const real = [item.place?.city ?? item.place?.country, item.realHeight && metres(item.realHeight)].filter(Boolean).join(' · ');
  // the price at the scale they collect, or the smallest size's would mislead
  const at = scale && item.from ? item.sizes.find(s => s.ratio === scale) : null, there = at ? Math.min(...Object.entries(item.prices).flatMap(([k, v]) => (k.startsWith(`${at.key}|`) || k.startsWith('|') ? [v] : []))) : Infinity;
  const price = note ?? (there < Infinity ? `From ${money(there)} at 1:${scale}` : null) ?? (item.from ? `From ${money(item.from)}` : item.soon ? 'Coming soon' : 'See Etsy');
  const saved = isSaved(item.slug), mine = isOwned(item.slug), { fontScale } = useWindowDimensions();
  return (
    <View>
      <Link href={{ pathname: '/model/[slug]', params: { slug: item.slug } }} asChild>
        <Link.Trigger>
          <Pressable accessibilityRole="link" accessibilityLabel={[item.name, badge, mine && !onEdit && 'on your shelf', real, range, price].filter(Boolean).join(', ')}
            style={styles.card}>
            <Image source={item.image} style={styles.image} contentFit="cover" transition={150} recyclingKey={item.slug} />
            <View style={styles.body}>
              <Txt type="headline" numberOfLines={fontScale > 1.5 ? undefined : 2}>{item.name}</Txt>
              <Txt type="footnote" dim numberOfLines={fontScale > 1.5 ? undefined : 1}>{real || range}</Txt>
              <Txt type="subheadline">{price}</Txt>
            </View>
          </Pressable>
        </Link.Trigger>
        <Link.Preview />
        <Link.Menu>
          <Link.MenuAction title={saved ? 'Remove from Wish List' : 'Add to Wish List'} icon={saved ? 'heart.slash' : 'heart'} onPress={() => toggle(item.slug)} />
          <Link.MenuAction title={mine ? 'I Don’t Own This' : 'I Own This One'} icon="checkmark.seal" onPress={() => own(item.slug, mine ? null : asMine(item))} />
          <Link.MenuAction title="Share" icon="square.and.arrow.up" onPress={() => shareModel(item)} />
        </Link.Menu>
      </Link>
      {badge && <View pointerEvents="none" accessibilityElementsHidden style={styles.badge}><Txt type="caption1" bold style={{ color: '#ffffff' }}>{badge}</Txt></View>}
      {onEdit ? <Disc label={`Change your ${item.name}`} symbol={{ ios: 'slider.horizontal.3', android: 'tune' }} onPress={onEdit} style={styles.heart} />
        : mine ? <View pointerEvents="none" accessibilityElementsHidden style={styles.heart}><Disc label="On your shelf" symbol={{ ios: 'checkmark.seal.fill', android: 'verified' }} /></View>
        : <Heart slug={item.slug} name={item.name} style={styles.heart} />}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, overflow: 'hidden', backgroundColor: C.bg },
  image: { width: '100%', aspectRatio: 1, borderRadius: 16, backgroundColor: C.soft }, body: { paddingVertical: 8, paddingHorizontal: 4, gap: 2 },
  badge: { position: 'absolute', left: 8, top: 8, backgroundColor: 'rgba(0,0,0,.6)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  heart: { position: 'absolute', right: 2, top: 2 },
});

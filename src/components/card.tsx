import { Link } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { money, newInShop, priceAt, useCatalog, versionsOf, type Item } from '@/lib/catalog';
import { useMine } from '@/lib/choice';
import { usePrefs } from '@/lib/prefs';
import { shareModel } from '@/lib/share';
import { C } from '@/lib/theme';
import { useTowers } from '@/lib/towers';

import { Picture } from './picture';
import { Disc, Heart, Txt } from './ui';

/** Without the city, which is said underneath: One Vanderbilt (New York), Palais de Justice, Brussels. */
const short = (name: string, city?: string) => name.replace(/(?: \(([^)]*)\)|, ([^,()]*))$/, (all, a, b) => (city && (b === city || a === city || a?.endsWith(`, ${city}`)) ? '' : all));

/** note: said in place of the price. onEdit: a button to change how they have it, where the heart was. small: one of many. height: the building's, where its city would be. */
export function Card({ item, note, onEdit, small, height }: { item: Item; note?: string; onEdit?: () => void; small?: boolean; height?: boolean }) {
  const { len, isSaved, toggle, isOwned, own, scale } = usePrefs();
  const { metres } = useTowers(), { bySlug } = useCatalog(), asMine = useMine();
  const a = item.sizes[0], b = item.sizes.at(-1);
  const range = !a || !b ? '' : a === b ? len(a.cm) : `${len(a.cm)} – ${len(b.cm)}`;
  const badge = newInShop(item) ? 'New' : item.soon ? 'Coming soon' : item.fullColour && item.category !== 'Christmas' ? 'Multi-colour' : null;
  const where = item.place?.city ?? item.place?.country, under = height && item.realHeight ? metres(item.realHeight) : where, real = [where, item.realHeight && metres(item.realHeight)].filter(Boolean).join(' · ');
  // the price at the scale they collect, or the smallest size's would mislead. Else the least it costs, and how big that one is
  const there = scale && item.from ? priceAt(item, scale, bySlug) : null;
  const least = versionsOf(item, bySlug).flatMap(v => v.sizes.filter(s => Object.entries(v.prices).some(([k, p]) => p === item.from && k.startsWith(`${s.key}|`)))).sort((x, y) => x.cm - y.cm)[0];
  const price = note ?? (there != null ? `From ${money(there)} at 1:${scale}` : null) ?? (item.from ? `From ${money(item.from)}${least && item.sizes.length > 1 ? ` · ${len(least.cm)}` : ''}` : item.soon ? 'Coming soon' : 'Price on Etsy');
  const lowest = there ?? item.from, brief = lowest ? `From ${money(lowest)}` : price;
  const saved = isSaved(item.slug), mine = isOwned(item.slug), { fontScale } = useWindowDimensions();
  return (
    <View>
      <Link href={{ pathname: '/model/[slug]', params: { slug: item.slug } }} asChild>
        <Link.Trigger>
          <Pressable accessibilityRole="link" accessibilityLabel={[item.name, badge, mine && !onEdit && 'on your shelf', real, range, price].filter(Boolean).join(', ')}
            style={styles.card}>
            <Picture source={item.image} style={[styles.image, small && styles.tall]} contentFit="cover" contentPosition={small ? 'top' : 'center'} transition={150} recyclingKey={item.slug} />
            <View style={[styles.body, small && { gap: 0, paddingVertical: 6, paddingHorizontal: 2 }]}>
              <Txt type={small ? 'footnote' : 'headline'} bold numberOfLines={fontScale > 1.15 ? undefined : small ? 3 : 2}>{small ? short(item.name, where) : item.name}</Txt>
              {(!small || !!under) && <Txt type="footnote" dim numberOfLines={fontScale > 1.5 ? undefined : 1}>{small ? under : real || range}</Txt>}
              <Txt type={small ? 'footnote' : 'subheadline'}>{small ? brief : price}</Txt>
            </View>
          </Pressable>
        </Link.Trigger>
        <Link.Preview />
        <Link.Menu>
          <Link.MenuAction title={saved ? 'Remove from Wish List' : 'Add to Wish List'} icon={saved ? 'heart.slash' : 'heart'} onPress={() => toggle(item.slug, saved ? undefined : asMine(item))} />
          <Link.MenuAction title={mine ? 'I Don’t Own This' : 'I Own This One'} icon="cabinet" onPress={() => own(item.slug, mine ? null : asMine(item))} />
          <Link.MenuAction title="Share" icon="square.and.arrow.up" onPress={() => shareModel(item)} />
        </Link.Menu>
      </Link>
      {badge && !(small && badge === 'Multi-colour') && <View pointerEvents="none" accessibilityElementsHidden style={styles.badge}><Txt type="caption1" bold style={{ color: '#ffffff' }}>{badge}</Txt></View>}
      {onEdit ? <Disc label={`Change your ${item.name}`} symbol={{ ios: 'slider.horizontal.3', android: 'tune' }} onPress={onEdit} style={styles.heart} />
        : mine ? <View pointerEvents="none" accessibilityElementsHidden style={styles.heart}><Disc small={small} label="On your shelf" symbol={{ ios: 'cabinet.fill', android: 'shelves' }} /></View>
        : <Heart small={small} slug={item.slug} name={item.name} as={asMine(item)} style={small ? styles.corner : styles.heart} />}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, overflow: 'hidden', backgroundColor: C.bg },
  image: { width: '100%', aspectRatio: 1, borderRadius: 16, backgroundColor: C.soft }, body: { paddingVertical: 8, paddingHorizontal: 4, gap: 2 },
  badge: { position: 'absolute', left: 8, top: 8, backgroundColor: 'rgba(0,0,0,.6)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  heart: { position: 'absolute', right: 2, top: 2 },
  corner: { position: 'absolute', right: -4, top: -4 },
  // towers are taller than they're wide, and so are most of the photos: the top's what tells them apart
  tall: { aspectRatio: 0.8, borderRadius: 12 },
});

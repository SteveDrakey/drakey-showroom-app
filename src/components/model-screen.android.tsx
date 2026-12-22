import FavoriteIcon from '@expo/material-symbols/favorite.xml';
import SavedIcon from '@expo/material-symbols/heart_check.xml';
import ShareIcon from '@expo/material-symbols/share.xml';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { FlatList, Linking, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Button, Choice, Empty, Txt } from '@/components/ui';
import { money, priceOf, SITE, useCatalog, type Item } from '@/lib/catalog';
import { useChoice } from '@/lib/choice';
import { usePrefs } from '@/lib/prefs';
import { shareModel } from '@/lib/share';
import { C } from '@/lib/theme';
import { roomSupported } from '@/modules/drakey-3d';

export default function ModelScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const item = useCatalog().bySlug.get(slug);
  if (!item) {
    return <Empty symbol={{ ios: 'building.2', android: 'apartment' }} title="Model Not Found" text="It may have been taken out of the shop."
      action="See all models" onAction={() => router.dismissTo('/')} />;
  }
  return <Model key={slug} item={item} />;
}

function Model({ item }: { item: Item }) {
  const router = useRouter();
  const { palette } = useCatalog();
  const { unit, setUnit, isSaved, toggle } = usePrefs();
  const { size, colour, pickSize, pickColour, sizeLabel } = useChoice(item);
  const ios = Platform.OS === 'ios';
  const saved = isSaved(item.slug);
  const { width, height } = useWindowDimensions();
  const [photo, setPhoto] = useState(0);
  const [all, setAll] = useState(false);

  const price = item.soon ? null : priceOf(item, size?.key, colour);
  const photos = item.photos.length ? item.photos : [{ u: item.image, w: 1, h: 1 }];
  const tall = Math.min(width * 1.1, height * 0.55);
  const query = (extra?: Record<string, string>) => {
    const q = new URLSearchParams({ v: '3d', u: unit, ...extra });
    if (size?.ratio) q.set('s', String(size.ratio));
    if (colour) q.set('c', colour);
    return q.toString();
  };
  const view3d = () => router.push({ pathname: '/view/[slug]', params: { slug: item.slug } });
  // Android: the website's AR, in Chrome
  const viewRoom = () => ios ? router.push({ pathname: '/view/[slug]', params: { slug: item.slug, room: '1' } })
    : void WebBrowser.openBrowserAsync(`${SITE}/model/${item.slug}?${query({ ar: '1' })}`, { toolbarColor: '#111214' });

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: item.name }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon={ios ? 'square.and.arrow.up' : ShareIcon} accessibilityLabel="Share" onPress={() => shareModel(item, query())} />
        <Stack.Toolbar.Button icon={ios ? (saved ? 'heart.fill' : 'heart') : saved ? SavedIcon : FavoriteIcon}
          accessibilityLabel={saved ? 'Remove from Saved' : 'Save'} onPress={() => toggle(item.slug)} />
      </Stack.Toolbar>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 24 }}>
        <FlatList
          horizontal pagingEnabled data={photos} keyExtractor={(p, i) => `${i}-${p.u}`} showsHorizontalScrollIndicator={false}
          initialNumToRender={1} windowSize={3} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={e => setPhoto(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item: p, index }) => (
            <Image source={p.u} style={{ width, height: tall, backgroundColor: C.soft }} contentFit="contain" transition={150}
              accessibilityLabel={`${item.name}, photo ${index + 1} of ${photos.length}`} />
          )}
        />
        {photos.length > 1 && <Txt type="footnote" dim style={styles.count}>{photo + 1} / {photos.length}</Txt>}

        <View style={styles.body}>
          <Txt type="title1" bold accessibilityRole="header">{item.name}</Txt>
          {item.place && <Txt dim>{[item.place.city, item.place.country].filter((x, i, a) => x && a.indexOf(x) === i).join(', ')}{item.realHeight ? ` · ${Math.round(item.realHeight)} m tall for real` : ''}</Txt>}
          {item.rating && item.rating.count > 0 && <Txt dim>★ {item.rating.avg.toFixed(1)} from {item.rating.count} {item.rating.count === 1 ? 'review' : 'reviews'}</Txt>}

          <View style={styles.pair}>
            {(roomSupported || !ios) && <Button symbol={{ ios: 'arkit', android: 'view_in_ar' }} label="View in your room" onPress={viewRoom} style={styles.half} />}
            <Button symbol={{ ios: 'rotate.3d', android: '3d_rotation' }} label="View in 3D" onPress={view3d} style={styles.half} />
          </View>

          {item.variants && item.variants.length > 1 && (
            <>
              <Txt type="headline" style={styles.head} accessibilityRole="header">Version</Txt>
              <View style={styles.wrap}>
                {item.variants.map(v => <Choice key={v.slug} label={v.label} on={v.slug === item.slug} onPress={() => { if (v.slug !== item.slug) router.setParams({ slug: v.slug }); }} />)}
              </View>
            </>
          )}
          {item.sizes.length > 0 && (
            <>
              <View style={styles.sizeHead}>
                <Txt type="headline" accessibilityRole="header">Size</Txt>
                <Txt type="subheadline" style={styles.unit} accessibilityRole="button" suppressHighlighting onPress={() => setUnit(unit === 'cm' ? 'in' : 'cm')}>{unit === 'cm' ? 'Show inches' : 'Show cm'}</Txt>
              </View>
              <View style={styles.wrap}>
                {item.sizes.map(s => <Choice key={s.key} on={s.key === size?.key} onPress={() => pickSize(s.key)} label={sizeLabel(s)} />)}
              </View>
            </>
          )}
          {item.colours.length > 0 && (
            <>
              <Txt type="headline" style={styles.head} accessibilityRole="header">Colour</Txt>
              <View style={styles.wrap}>
                {item.colours.map(c => <Choice key={c} label={c} on={c === colour} onPress={() => pickColour(c)}
                  before={palette[c] ? <View style={[styles.dot, { backgroundColor: palette[c].hex }]} /> : undefined} />)}
              </View>
            </>
          )}

          <View style={styles.buy}>
            <View style={{ flex: 1 }}>
              <Txt type="title2" bold>{price != null ? money(price) : item.soon ? 'Coming soon' : 'See Etsy'}</Txt>
              {size?.days && !item.soon && <Txt type="footnote" dim>Made in {size.days[0]}–{size.days.at(-1)} days</Txt>}
            </View>
            <Button prominent label={item.soon ? 'Ask on Etsy' : 'Buy on Etsy'} onPress={() => void Linking.openURL(item.url)} />
          </View>

          <Txt style={styles.head} numberOfLines={all ? undefined : 6}>{item.description}</Txt>
          {item.description.length > 300 && <Txt bold onPress={() => setAll(!all)} accessibilityRole="button" style={styles.more}>{all ? 'Show less' : 'Read more'}</Txt>}

          <Txt style={styles.more} accessibilityRole="link" onPress={() => void WebBrowser.openBrowserAsync(`${SITE}/model/${item.slug}`)}>Plans and more on our website</Txt>

          {item.reviews.length > 0 && <Txt type="headline" style={styles.head} accessibilityRole="header">Reviews</Txt>}
          {item.reviews.map((r, i) => (
            <View key={i} style={styles.review}>
              <Txt style={{ color: C.tint }} accessibilityLabel={`${r.r} out of 5`}>{'★'.repeat(r.r)}</Txt>
              {!!r.t && <Txt>{r.t}</Txt>}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 }, half: { flexGrow: 1, flexBasis: 150 },
  count: { textAlign: 'center', paddingTop: 6 },
  body: { padding: 16, gap: 10, maxWidth: 760, width: '100%', alignSelf: 'center' }, head: { marginTop: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: C.line },
  more: { color: C.tint, paddingVertical: 8 }, review: { backgroundColor: C.soft, borderRadius: 12, padding: 12, gap: 4 },
  sizeHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }, unit: { color: C.tint, paddingVertical: 12, paddingLeft: 12 },
  buy: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 20 },
});

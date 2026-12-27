import { SymbolView } from 'expo-symbols';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import type { Item } from '@/lib/catalog';
import { useEdges } from '@/lib/edges';
import { C } from '@/lib/theme';

import { Card } from './card';
import { useColumns } from './grid';
import { LINKS, Txt } from './ui';

/** A heading that opens the whole list, over a row to swipe through - the way the App Store does it. small: it's in a panel, not right across the page. tiles: the small cards, lined up with a page of them. */
export function Shelf({ title, note, items, small, tiles, onAll }: { title: string; note?: string; items: Item[]; small?: boolean; tiles?: boolean; onAll?: () => void }) {
  const { left, right, room } = useEdges(), page = useColumns(true), usual = small ? 136 : 164, gap = tiles ? page.gap : 14;
  // a column down one side (iPhone Duo): as many whole cards as fit beside it, so it's only the next one that's underneath
  // tiles are as wide as the page's, or a bit less where the next one has to show that there's more
  const n = Math.max(2, Math.round((room - 18) / (usual + 14))), even = left === right, wide = tiles ? Math.floor(page.wide * (even ? 0.92 : 1)) : small || even ? usual : Math.floor((room - 32 - 14 * (n - 1)) / n);
  const clear = small ? undefined : { paddingLeft: 16 + left, paddingRight: 16 + right };
  return (
    <View style={{ gap: 4 }}>
      <Pressable disabled={!onAll} accessibilityRole="header" accessibilityHint={onAll && 'Opens the whole list'} accessibilityLabel={onAll ? `${title}, see all ${items.length}` : title} onPress={onAll}
        style={({ pressed }) => [styles.head, clear, small && { minHeight: 32 }, pressed && { opacity: 0.6 }]}>
        <View style={styles.title}>
          <Txt type={small ? 'headline' : 'title2'} bold>{title}</Txt>
          {onAll && <SymbolView name={LINKS.next} size={16} tintColor={C.dim} />}
        </View>
        {note && <Txt type="subheadline" dim>{note}</Txt>}
      </Pressable>
      <FlatList horizontal data={items.slice(0, 12)} keyExtractor={i => i.slug} showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.row, { gap }, clear]}
        snapToInterval={wide + gap} decelerationRate="fast" initialNumToRender={tiles ? page.cols + 1 : 3} windowSize={3}
        renderItem={({ item }) => <View style={{ width: wide }}><Card item={item} small={tiles} /></View>} />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' }, title: { flexDirection: 'row', alignItems: 'center', gap: 6 }, row: { paddingHorizontal: 16 },
});

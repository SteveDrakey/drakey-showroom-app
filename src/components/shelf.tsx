import { SymbolView } from 'expo-symbols';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import type { Item } from '@/lib/catalog';
import { useEdges } from '@/lib/edges';
import { C } from '@/lib/theme';

import { Card } from './card';
import { LINKS, Txt } from './ui';

/** A heading that opens the whole list, over a row to swipe through - the way the App Store does it. small: it's in a panel, not right across the page. */
export function Shelf({ title, note, items, big, small, onAll }: { title: string; note?: string; items: Item[]; big?: boolean; small?: boolean; onAll?: () => void }) {
  const { left, right, room } = useEdges(), usual = big && (room < 600 || items.length > Math.round((room - 18) / 294)) ? 280 : small ? 136 : 164;   // big ones only where they fill the row
  // a column down one side (iPhone Duo): as many whole cards as fit beside it, so it's only the next one that's underneath
  const n = Math.max(2, Math.round((room - 18) / (usual + 14))), wide = small || left === right ? usual : Math.floor((room - 32 - 14 * (n - 1)) / n);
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
      <FlatList horizontal data={items.slice(0, 12)} keyExtractor={i => i.slug} showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.row, clear]}
        snapToInterval={wide + 14} decelerationRate="fast" initialNumToRender={3} windowSize={3}
        renderItem={({ item }) => <View style={{ width: wide }}><Card item={item} /></View>} />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' }, title: { flexDirection: 'row', alignItems: 'center', gap: 6 }, row: { gap: 14, paddingHorizontal: 16 },
});

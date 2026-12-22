import { SymbolView } from 'expo-symbols';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import type { Item } from '@/lib/catalog';
import { C } from '@/lib/theme';

import { Card } from './card';
import { LINKS, Txt } from './ui';

/** A heading that opens the whole list, over a row to swipe through - the way the App Store does it. */
export function Shelf({ title, note, items, big, onAll }: { title: string; note?: string; items: Item[]; big?: boolean; onAll?: () => void }) {
  return (
    <View style={{ gap: 4 }}>
      <Pressable disabled={!onAll} accessibilityRole="header" accessibilityHint={onAll && 'Opens the whole list'} accessibilityLabel={onAll ? `${title}, see all ${items.length}` : title} onPress={onAll}
        style={({ pressed }) => [styles.head, pressed && { opacity: 0.6 }]}>
        <View style={styles.title}>
          <Txt type="title2" bold>{title}</Txt>
          {onAll && <SymbolView name={LINKS.next} size={16} tintColor={C.dim} />}
        </View>
        {note && <Txt type="subheadline" dim>{note}</Txt>}
      </Pressable>
      <FlatList horizontal data={items.slice(0, 12)} keyExtractor={i => i.slug} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}
        snapToInterval={(big ? 280 : 164) + 14} decelerationRate="fast" initialNumToRender={3} windowSize={3}
        renderItem={({ item }) => <View style={{ width: big ? 280 : 164 }}><Card item={item} /></View>} />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' }, title: { flexDirection: 'row', alignItems: 'center', gap: 6 }, row: { gap: 14, paddingHorizontal: 16 },
});

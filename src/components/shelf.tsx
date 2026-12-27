import { FlatList, View } from 'react-native';

import type { Item } from '@/lib/catalog';
import { useColumns, useEdges } from '@/lib/edges';

import { Card } from './card';
import { EdgeGap } from './edge-back';
import { Heading } from './ui';

/** A heading that opens the whole list, over a row to swipe through - the way the App Store does it. small: it's in a panel, not right across the page. tiles: the small cards, lined up with a page of them. heights: how tall each building is, where its city would be. */
export function Shelf({ title, note, items, small, tiles, heights, onAll }: { title: string; note?: string; items: Item[]; small?: boolean; tiles?: boolean; heights?: boolean; onAll: () => void }) {
  const { left, right, room } = useEdges(), page = useColumns(true), usual = small ? 136 : 164, gap = tiles ? page.gap : 14;
  // a column down one side (iPhone Duo): as many whole cards as fit beside it, so it's only the next one that's underneath
  // tiles are as wide as the page's, or a bit less where the next one has to show that there's more
  const n = Math.max(2, Math.round((room - 18) / (usual + 14))), even = left === right, wide = tiles ? Math.floor(page.wide * (even ? 0.92 : 1)) : small || even ? usual : Math.floor((room - 32 - 14 * (n - 1)) / n);
  const clear = small ? { paddingHorizontal: 16 } : { paddingLeft: 16 + left, paddingRight: 16 + right };
  return (
    <View style={{ gap: 4 }}>
      <Heading small={small} title={title} count={items.length} note={note} onPress={onAll} style={clear} />
      <View><FlatList horizontal data={items} keyExtractor={i => i.slug} showsHorizontalScrollIndicator={false} contentContainerStyle={[{ gap }, clear]}
        snapToInterval={wide + gap} decelerationRate="fast" initialNumToRender={tiles ? page.cols + 1 : 3} windowSize={3}
        renderItem={({ item }) => <View style={{ width: wide }}><Card item={item} small={tiles} height={heights} /></View>} /><EdgeGap /></View>
    </View>
  );
}

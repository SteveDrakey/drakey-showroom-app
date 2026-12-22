import type { ReactElement } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View, type FlatListProps } from 'react-native';

import type { Item } from '@/lib/catalog';
import { C } from '@/lib/theme';

import { Card } from './card';

export function Grid({ items, note, onEdit, ...rest }: { items: Item[]; onEdit?: (item: Item) => void; ListHeaderComponent?: ReactElement; ListFooterComponent?: ReactElement; note?: (item: Item) => string | undefined; ListEmptyComponent?: ReactElement } & Pick<FlatListProps<Item>, 'refreshing' | 'onRefresh'>) {
  const { width, fontScale } = useWindowDimensions();
  const cols = Math.max(fontScale > 1.5 ? 1 : 2, Math.floor(width / 200 / Math.max(1, fontScale)));
  return (
    <FlatList
      // a button under the keyboard's field works on the first tap, not the second
      keyboardShouldPersistTaps="handled"
      {...rest}
      key={cols}
      data={items}
      numColumns={cols}
      keyExtractor={i => i.slug}
      // the width is set so the last row's cards don't stretch
      renderItem={({ item }) => <View style={{ width: (width - 32 - 16 * (cols - 1)) / cols }}><Card item={item} note={note?.(item)} onEdit={onEdit && (() => onEdit(item))} /></View>}
      columnWrapperStyle={styles.row}
      contentContainerStyle={styles.list}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag"
      style={{ backgroundColor: C.bg }}
    />
  );
}

const styles = StyleSheet.create({ list: { padding: 16, gap: 16, flexGrow: 1 }, row: { gap: 16 } });

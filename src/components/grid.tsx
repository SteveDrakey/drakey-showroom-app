import type { ReactElement } from 'react';
import { FlatList, SectionList, StyleSheet, useWindowDimensions, View, type FlatListProps } from 'react-native';

import type { Item } from '@/lib/catalog';
import { C } from '@/lib/theme';

import { Card } from './card';
import { Txt } from './ui';

export type Group = { name: string; items: Item[] };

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

/** The same cards under headings. */
export function Groups({ groups, header }: { groups: Group[]; header?: ReactElement }) {
  const { width, fontScale } = useWindowDimensions();
  const cols = Math.max(fontScale > 1.5 ? 1 : 2, Math.floor(width / 200 / Math.max(1, fontScale))), wide = (width - 32 - 16 * (cols - 1)) / cols;
  const sections = groups.map(g => ({ ...g, data: g.items.flatMap((_, i) => (i % cols ? [] : [g.items.slice(i, i + cols)])) }));
  return (
    <SectionList
      key={cols}
      sections={sections}
      keyExtractor={row => row[0].slug}
      renderSectionHeader={({ section }) => <Txt type="title3" bold accessibilityRole="header" style={styles.head}>{section.name}<Txt type="subheadline" dim>{`  ${section.items.length}`}</Txt></Txt>}
      renderItem={({ item }) => <View style={[styles.row, { flexDirection: 'row' }]}>{item.map(i => <View key={i.slug} style={{ width: wide }}><Card item={i} /></View>)}</View>}
      ListHeaderComponent={header}
      stickySectionHeadersEnabled={false}
      contentContainerStyle={styles.list}
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: C.bg }}
    />
  );
}

const styles = StyleSheet.create({ head: { paddingTop: 8 }, list: { padding: 16, gap: 16, flexGrow: 1 }, row: { gap: 16 } });

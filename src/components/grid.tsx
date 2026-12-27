import type { ReactElement } from 'react';
import { FlatList, SectionList, StyleSheet, View, type FlatListProps } from 'react-native';

import type { Group } from '@/lib/arrange';
import type { Item } from '@/lib/catalog';
import { useColumns } from '@/lib/edges';
import { C } from '@/lib/theme';

import { Card } from './card';
import { Shelf } from './shelf';

export function Grid({ items, note, onEdit, ...rest }: { items: Item[]; onEdit?: (item: Item) => void; ListHeaderComponent?: ReactElement; ListFooterComponent?: ReactElement; note?: (item: Item) => string | undefined; ListEmptyComponent?: ReactElement } & Pick<FlatListProps<Item>, 'refreshing' | 'onRefresh'>) {
  const { cols, gap, wide, page } = useColumns();
  return (
    <FlatList
      // a button under the keyboard's field works on the first tap, not the second
      keyboardShouldPersistTaps="handled"
      {...rest}
      key={cols}
      data={items}
      numColumns={cols}
      keyExtractor={i => i.slug}
      renderItem={({ item }) => <View style={{ width: wide }}><Card item={item} note={note?.(item)} onEdit={onEdit && (() => onEdit(item))} /></View>}
      columnWrapperStyle={{ gap }}
      contentContainerStyle={[styles.list, page]}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag"
      style={{ backgroundColor: C.bg }}
    />
  );
}

/** Small ones: a page of them, or a row to swipe through under each heading, which opens the lot. Every one under every heading was a long way to scroll. between: goes after the first lot. heights: how tall each building is, where its city would be. */
export function Groups({ groups, onOpen, header, between, footer, heights, ...rest }: { groups: Group[]; onOpen: (name: string) => void; header?: ReactElement; between?: ReactElement; footer?: ReactElement; heights?: boolean } & Pick<FlatListProps<Item>, 'refreshing' | 'onRefresh'>) {
  const { cols, gap, wide, page, across } = useColumns(true);
  const sections = groups.map(g => ({ ...g, data: g.name ? [g.items] : g.items.flatMap((_, i) => (i % cols ? [] : [g.items.slice(i, i + cols)])) }));
  return (
    <SectionList
      {...rest}
      key={cols}
      sections={sections}
      keyExtractor={row => row[0].slug}
      renderItem={({ item, section }) => section.name
        ? <View style={[across, styles.shelf]}><Shelf tiles title={section.name} items={item} heights={heights} onAll={() => onOpen(section.name)} /></View>
        : <View style={[styles.row, { gap }]}>{item.map(i => <View key={i.slug} style={{ width: wide }}><Card item={i} small height={heights} /></View>)}</View>}
      renderSectionFooter={({ section }) => (between && section.items === groups[0].items ? between : null)}
      ListHeaderComponent={header}
      ListHeaderComponentStyle={header && styles.top}
      ListFooterComponent={footer}
      stickySectionHeadersEnabled={false}
      contentContainerStyle={[styles.groups, page]}
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: C.bg }}
    />
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: 16, gap: 16, flexGrow: 1 },
  // no gap here: a lot with no heading would still leave room for one
  groups: { paddingTop: 8, paddingBottom: 16, flexGrow: 1 }, top: { paddingBottom: 16 }, row: { flexDirection: 'row', paddingBottom: 16 }, shelf: { paddingBottom: 12 },
});

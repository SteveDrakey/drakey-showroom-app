import { useImperativeHandle, useRef, type ReactElement, type Ref } from 'react';
import { FlatList, SectionList, StyleSheet, View, type FlatListProps } from 'react-native';

import type { Group } from '@/lib/arrange';
import type { Item } from '@/lib/catalog';
import { useEdges } from '@/lib/edges';
import { C } from '@/lib/theme';

import { Card } from './card';
import { Txt } from './ui';

/** How many across, and how wide that makes each. The width's set so the last row's cards don't stretch. small: more of them, for looking over the lot. */
export function useColumns(small?: boolean) {
  const { room, left, right, fontScale } = useEdges(), gap = small ? 10 : 16, big = Math.max(1, fontScale);
  // on a big screen an even number of small ones, not lots of tiny ones
  const cols = Math.max(small ? (fontScale > 2 ? 1 : fontScale > 1.15 ? 2 : 3) : fontScale > 1.5 ? 1 : 2, small && room > 700 ? 2 * Math.floor(room / 285 / big) : Math.floor(room / (small ? 130 : 200) / big));
  return { cols, gap, wide: (room - 32 - gap * (cols - 1)) / cols, page: { paddingLeft: 16 + left, paddingRight: 16 + right }, across: { marginLeft: -16 - left, marginRight: -16 - right } };
}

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

/** The same cards under headings. between: goes after the first lot. heights: how tall each building is, where its city would be. top: takes it back to the start. */
export function Groups({ groups, header, between, footer, small, heights, top, ...rest }: { groups: Group[]; header?: ReactElement; between?: ReactElement; footer?: ReactElement; small?: boolean; heights?: boolean; top?: Ref<() => void> } & Pick<FlatListProps<Item>, 'refreshing' | 'onRefresh'>) {
  const { cols, gap, wide, page } = useColumns(small);
  const list = useRef<SectionList<Item[]>>(null), start = useRef<{ cols: number; y: number }>(undefined);
  // where it rests is above nought, by however tall the bar is: that's where it was when they first moved it
  useImperativeHandle(top, () => () => { if (start.current?.cols === cols) list.current?.getScrollResponder()?.scrollTo({ y: start.current.y, animated: false }); }, [cols]);
  const sections = groups.map(g => ({ ...g, data: g.items.flatMap((_, i) => (i % cols ? [] : [g.items.slice(i, i + cols)])) }));
  return (
    <SectionList
      {...rest}
      ref={list}
      scrollToOverflowEnabled   // or it stops at nought, with the first row under the bar
      onScrollBeginDrag={e => { if (start.current?.cols !== cols) start.current = { cols, y: e.nativeEvent.contentOffset.y }; }}
      key={cols}
      sections={sections}
      keyExtractor={row => row[0].slug}
      renderSectionHeader={({ section }) => !section.name ? null : <Txt type={small ? 'title2' : 'title3'} bold accessibilityRole="header" style={styles.head}>{section.name}<Txt type="subheadline" dim>{`  ${section.items.length}`}</Txt></Txt>}
      renderItem={({ item }) => <View style={[styles.row, { gap }]}>{item.map(i => <View key={i.slug} style={{ width: wide }}><Card item={i} small={small} height={heights} /></View>)}</View>}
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
  head: { paddingTop: 12, paddingBottom: 12 }, list: { paddingVertical: 16, gap: 16, flexGrow: 1 },
  // no gap here: a lot with no heading would still leave room for one
  groups: { paddingTop: 8, paddingBottom: 16, flexGrow: 1 }, top: { paddingBottom: 16 }, row: { flexDirection: 'row', paddingBottom: 16 },
});

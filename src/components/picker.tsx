import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { useCatalog, type Item } from '@/lib/catalog';
import { atScale } from '@/lib/choice';
import { search } from '@/lib/search';
import { C } from '@/lib/theme';
import { useTowers } from '@/lib/towers';

import { Picture } from './picture';
import { Txt } from './ui';
import { SymbolView } from './symbol';

/** Models to tick, tallest first, the ones already ticked before the rest. all: the ones with no known scale too, which can't stand with the others. more: shown under a ticked one. */
export function Picker({ open, title, note, on, all, more, onToggle, onClose }: { open: boolean; title: string; note?: string; on: string[]; all?: boolean; more?: (item: Item) => ReactNode; onToggle: (item: Item) => void; onClose: () => void }) {
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      {open && <SafeAreaProvider><List title={title} note={note} on={on} all={all} more={more} onToggle={onToggle} onClose={onClose} /></SafeAreaProvider>}
    </Modal>
  );
}

function List({ title, note, on, all, more, onToggle, onClose }: { title: string; note?: string; on: string[]; all?: boolean; more?: (item: Item) => ReactNode; onToggle: (item: Item) => void; onClose: () => void }) {
  const { items } = useCatalog();
  const { metres } = useTowers();
  const [words, setWords] = useState('');
  const [was] = useState(() => new Set(on));   // when it opened: one that's ticked now doesn't jump to the top
  const some = useMemo(() => items.filter(i => (i.card || was.has(i.slug)) && (all || (!i.model.mount && atScale(i, 1000)))).sort((a, b) => Number(was.has(b.slug)) - Number(was.has(a.slug)) || (b.realHeight ?? 0) - (a.realHeight ?? 0)), [items, all, was]);
  return (
    <SafeAreaView edges={Platform.OS === 'ios' ? ['left', 'right'] : ['left', 'right', 'top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={styles.head}>
        <View style={styles.bar}>
          <Txt type="title3" bold accessibilityRole="header" style={{ flex: 1 }}>{title}</Txt>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={onClose} style={({ pressed }) => [styles.done, pressed && { opacity: 0.6 }]}><Txt type="headline" style={{ color: C.tint }}>Done</Txt></Pressable>
        </View>
        {!!note && <Txt type="subheadline" dim>{note}</Txt>}
        <TextInput value={words} onChangeText={setWords} autoCorrect={false} clearButtonMode="while-editing" returnKeyType="done" accessibilityLabel="Find a building" placeholder="Find a building or city" placeholderTextColor={C.dim} style={styles.input} />
      </View>
      <FlatList data={search(some, words)} extraData={on} keyExtractor={i => i.slug} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: 40 }}
        renderItem={({ item }) => {
          const has = on.includes(item.slug), about = [item.place?.city ?? item.place?.country, item.realHeight && metres(item.realHeight)].filter(Boolean).join(' · ');
          return (
            <View>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: has }} accessibilityLabel={[item.name, about].filter(Boolean).join(', ')} onPress={() => onToggle(item)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
              <Picture source={item.image} style={styles.picture} contentFit="cover" recyclingKey={item.slug} />
              <View style={{ flex: 1 }}>
                <Txt type="headline">{item.name}</Txt>
                {!!about && <Txt type="subheadline" dim>{about}</Txt>}
              </View>
              <SymbolView name={{ ios: has ? 'checkmark.circle.fill' : 'circle', android: has ? 'check_circle' : 'circle' }} size={26} tintColor={has ? C.tint : C.dim} />
            </Pressable>
            {has && more && <View style={styles.more}>{more(item)}</View>}
            </View>
          );
        }}
        ListEmptyComponent={<Txt dim style={{ textAlign: 'center', padding: 24 }}>Nothing found. Try a shorter word.</Txt>} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  head: { padding: 16, paddingTop: 20, gap: 10 }, bar: { flexDirection: 'row', alignItems: 'center', gap: 12 }, done: { minHeight: 44, justifyContent: 'center' },
  input: { backgroundColor: C.soft, color: C.text, borderRadius: 14, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 11, fontSize: 17 },
  more: { paddingHorizontal: 16, paddingTop: 2, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 8 }, picture: { width: 60, height: 60, borderRadius: 14, backgroundColor: C.soft },
});

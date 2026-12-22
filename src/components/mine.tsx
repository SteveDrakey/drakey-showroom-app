import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { useCatalog, type Item } from '@/lib/catalog';
import { measures } from '@/lib/choice';
import { usePrefs } from '@/lib/prefs';
import { C } from '@/lib/theme';

import { Strip } from './options';
import { Button, Choice, Txt } from './ui';

const Short = ({ children }: { children: ReactNode }) => <Strip short>{children}</Strip>;
const Wrap = ({ children }: { children: ReactNode }) => <View style={styles.wrap}>{children}</View>;

/** Which size and colour theirs is. all: every choice in view, where there's room, not in rows that scroll. */
export function MineChoices({ item, all }: { item: Item; all?: boolean }) {
  const { owned, own, len } = usePrefs();
  const { palette } = useCatalog();
  const mine = owned.find(o => o.slug === item.slug);
  if (!mine) return null;
  const Row = all ? Wrap : Short;
  return (
    <View style={{ gap: all ? 20 : 8 }}>
      {item.sizes.length > 0 && (
        <Row>
          {item.sizes.map(s => <Choice key={s.key} on={mine.size === s.key} label={[s.ratio && `1:${s.ratio}`, [len(s.cm), measures(item, s)].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
            onPress={() => own(item.slug, { ...mine, size: mine.size === s.key ? undefined : s.key })} />)}
        </Row>
      )}
      {item.colours.length > 1 && (
        <Row>
          {item.colours.map(c => <Choice key={c} on={mine.colour === c} label={c} onPress={() => own(item.slug, { ...mine, colour: mine.colour === c ? undefined : c })}
            before={<View style={styles.dot}>{[...new Set((item.paint[c] ?? item.paint[''] ?? []).map(n => palette[n]?.hex).filter(Boolean))].slice(0, 3).map(hex => <View key={hex} style={{ flex: 1, backgroundColor: hex }} />)}</View>} />)}
        </Row>
      )}
    </View>
  );
}

/** One they own, to put right or take away. */
export function MineSheet({ item, onClose }: { item: Item | null; onClose: () => void }) {
  const { own } = usePrefs();
  return (
    <Modal visible={!!item} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {item && (
        <SafeAreaProvider>
          <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.sheet}>
            <View style={styles.bar}>
              <Txt type="title3" bold accessibilityRole="header" style={{ flex: 1 }}>{item.name}</Txt>
              <Pressable accessibilityRole="button" hitSlop={8} onPress={onClose} style={({ pressed }) => [styles.done, pressed && { opacity: 0.6 }]}><Txt type="headline" style={{ color: C.tint }}>Done</Txt></Pressable>
            </View>
            <Txt type="subheadline" dim>Pick the size and colour you have, so it stands right on your shelf.</Txt>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 16 }}><MineChoices item={item} all /></ScrollView>
            <Button symbol={{ ios: 'minus.circle', android: 'remove' }} label="Take It Off My Shelf" onPress={() => { onClose(); own(item.slug, null); }} />
          </SafeAreaView>
        </SafeAreaProvider>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  dot: { width: 22, height: 22, borderRadius: 11, overflow: 'hidden', flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderColor: C.dim },
  sheet: { flex: 1, backgroundColor: C.bg, padding: 16, paddingTop: 20, gap: 16 }, bar: { flexDirection: 'row', alignItems: 'center', gap: 12 }, done: { minHeight: 44, justifyContent: 'center' },
});

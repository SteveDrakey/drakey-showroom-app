import type { ReactNode } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { SITE, useCatalog, type Item } from '@/lib/catalog';
import { measures } from '@/lib/choice';
import { usePrefs, type Pick } from '@/lib/prefs';
import { C } from '@/lib/theme';

import { Strip } from './options';
import { Button, Choice, Txt } from './ui';

const Short = ({ children }: { children: ReactNode }) => <Strip short>{children}</Strip>;
const Wrap = ({ children }: { children: ReactNode }) => <View style={styles.wrap}>{children}</View>;

/** Which size and colour theirs is. */
export function MineChoices({ item, all }: { item: Item; all?: boolean }) {
  const { owned, own } = usePrefs(), mine = owned.find(o => o.slug === item.slug);
  return mine ? <Which item={item} all={all} as={mine} onPick={as => own(item.slug, as)} /> : null;
}

/** A size and a colour. all: every choice in view, where there's room, not in rows that scroll. */
function Which({ item, all, as, onPick }: { item: Item; all?: boolean; as: Pick; onPick: (as: Pick) => void }) {
  const { len } = usePrefs();
  const { palette } = useCatalog();
  const Row = all ? Wrap : Short;
  return (
    <View style={{ gap: all ? 20 : 8 }}>
      {item.sizes.length > 0 && (
        <Row>
          {item.sizes.map(s => <Choice key={s.key} on={as.size === s.key} label={[s.ratio && `1:${s.ratio}`, [len(s.cm), measures(item, s)].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
            onPress={() => onPick({ ...as, size: as.size === s.key ? undefined : s.key })} />)}
        </Row>
      )}
      {item.colours.length > 1 && (
        <Row>
          {item.colours.map(c => <Choice key={c} on={as.colour === c} label={c} onPress={() => onPick({ ...as, colour: as.colour === c ? undefined : c })}
            before={<View style={styles.dot}>{[...new Set((item.paint[c] ?? item.paint[''] ?? []).map(n => palette[n]?.hex).filter(Boolean))].slice(0, 3).map(hex => <View key={hex} style={{ flex: 1, backgroundColor: hex }} />)}</View>} />)}
        </Row>
      )}
    </View>
  );
}

/** One they own, to put right or take away; or one they want, and wish: how. */
export function MineSheet({ item, wish, onClose }: { item: Item | null; wish?: Pick; onClose: () => void }) {
  const { own, toggle, want } = usePrefs();
  return (
    <Modal visible={!!item} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      {item && (
        <SafeAreaProvider>
          <SafeAreaView edges={Platform.OS === 'ios' ? ['left', 'right', 'bottom'] : ['left', 'right', 'bottom', 'top']} style={styles.sheet}>
            <View style={styles.bar}>
              <Txt type="title3" bold accessibilityRole="header" style={{ flex: 1 }}>{item.name}</Txt>
              <Pressable accessibilityRole="button" hitSlop={8} onPress={onClose} style={({ pressed }) => [styles.done, pressed && { opacity: 0.6 }]}><Txt type="headline" style={{ color: C.tint }}>Done</Txt></Pressable>
            </View>
            <Txt type="subheadline" dim>{wish ? 'Pick the size and colour you’d like, so nobody buys the wrong one.' : 'Pick the size and colour you have, so it stands right on your shelf.'}</Txt>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 16 }}>{wish ? <Which item={item} all as={wish} onPick={as => want(item.slug, as)} /> : <MineChoices item={item} all />}</ScrollView>
            {!wish && item.guide && <Button symbol={{ ios: 'book', android: 'menu_book' }} label="Instructions" onPress={() => void WebBrowser.openBrowserAsync(`${SITE}/guide/${item.slug}`).catch(() => {})} />}
            <Button symbol={{ ios: 'minus.circle', android: 'remove' }} label={wish ? 'Take It Off My Wish List' : 'Take It Off My Shelf'} onPress={() => { onClose(); if (wish) toggle(item.slug); else own(item.slug, null); }} />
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

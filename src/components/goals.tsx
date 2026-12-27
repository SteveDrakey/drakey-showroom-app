import { SymbolView } from 'expo-symbols';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { listOf } from '@/lib/arrange';
import { C } from '@/lib/theme';
import type { Goal } from '@/lib/towers';

import { LINKS, Section, Txt } from './ui';

/** Sets to collect, and how far along they are. */
export function Goals({ goals }: { goals: Goal[] }) {
  const router = useRouter();
  return (
    <Section title="Sets to Collect">
      {goals.map((g, i) => {
        const all = g.items.length, done = g.have === all;
        return (
          <Pressable key={g.name} accessibilityRole="link" accessibilityLabel={`${g.name}, ${done ? 'complete' : `you have ${g.have} of ${all}`}`} onPress={() => router.push(listOf(g.by, g.of))}
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
            <View style={{ flex: 1, gap: 8 }}>
              <View style={styles.words}>
                <Txt style={{ flex: 1 }}>{g.name}</Txt>
                {done ? <SymbolView name={{ ios: 'checkmark.circle.fill', android: 'check_circle' }} size={20} tintColor={C.tint} /> : <Txt type="subheadline" dim>{`${g.have} of ${all}`}</Txt>}
              </View>
              <View style={styles.track}><View style={[styles.bar, { width: `${100 * g.have / all}%` }]} /></View>
            </View>
            <SymbolView name={LINKS.next} size={14} tintColor={C.dim} />
            {i < goals.length - 1 && <View style={styles.rule} />}
          </Pressable>
        );
      })}
    </Section>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 62, backgroundColor: C.soft }, words: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { height: 6, borderRadius: 3, backgroundColor: C.line, overflow: 'hidden' }, bar: { height: 6, borderRadius: 3, backgroundColor: C.fill },
  rule: { position: 'absolute', left: 16, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: C.line },
});

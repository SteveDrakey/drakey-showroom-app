import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, View } from 'react-native';

import { Txt, type Symbol } from './ui';

const liquid = isLiquidGlassAvailable();

/** A button over the 3D: Liquid Glass, or a dark disc before iOS 26. */
export function GlassButton({ symbol, label, words, on, onPress }: { symbol: Symbol; label: string; words?: string; on?: boolean; onPress: () => void }) {
  const inside = (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityShowsLargeContentViewer accessibilityLargeContentTitle={words ?? label} accessibilityState={on === undefined ? undefined : { selected: on }} onPress={onPress}
      style={[styles.inside, words ? styles.wide : styles.round]}>
      <SymbolView name={symbol} size={20} tintColor="#ffffff" />
      {words && <Txt type="subheadline" bold maxFontSizeMultiplier={1.6} style={styles.words}>{words}</Txt>}
    </Pressable>
  );
  return liquid ? <GlassView isInteractive colorScheme="dark" tintColor="rgba(0,0,0,.28)" style={styles.pill}>{inside}</GlassView>
    : <View style={[styles.pill, styles.plain]}>{inside}</View>;
}

const styles = StyleSheet.create({
  pill: { borderRadius: 24, overflow: 'hidden' }, plain: { backgroundColor: 'rgba(0,0,0,.55)' },
  inside: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, round: { width: 48 }, wide: { paddingHorizontal: 18 },
  words: { color: '#ffffff' },
});

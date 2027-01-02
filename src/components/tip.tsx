import { useHeaderHeight } from 'expo-router/react-navigation';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, StyleSheet } from 'react-native';

import { useEdges } from '@/lib/edges';

import { Txt } from './ui';

const told = new Set<string>();   // once each, until the app's opened again

/** Did you know: beside the model for a moment, then gone. Nothing under it stops working. */
export function Tip({ id, words, when }: { id: string; words?: string; when: boolean }) {
  const top = useHeaderHeight(), { side, column } = useEdges(), [on, setOn] = useState(false), fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!words || !when || told.has(id)) return;
    const to = (toValue: number, then?: () => void) => Animated.timing(fade, { toValue, duration: 450, useNativeDriver: true }).start(then);
    const start = setTimeout(() => { told.add(id); setOn(true); to(1); AccessibilityInfo.announceForAccessibility(`Did you know? ${words}`); }, 1800);
    const stop = setTimeout(() => to(0, () => setOn(false)), 9000);
    return () => { clearTimeout(start); clearTimeout(stop); fade.stopAnimation(); fade.setValue(0); setOn(false); };
  }, [id, words, when, fade]);
  if (!on) return null;
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden style={[styles.tip, { top: (Platform.OS === 'ios' ? top : 0) + 10, opacity: fade }, side && column > 0 && { left: 76 }]}>
      <Txt type="caption1" bold maxFontSizeMultiplier={1.4} style={styles.words}>Did you know?</Txt>
      <Txt type="caption1" maxFontSizeMultiplier={1.4} style={styles.words}>{words}</Txt>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tip: { position: 'absolute', left: 16, maxWidth: 136, gap: 2, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 14, borderCurve: 'continuous', backgroundColor: 'rgba(0,0,0,.55)' },
  words: { color: '#ffffff' },
});

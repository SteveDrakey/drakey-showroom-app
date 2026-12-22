import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderHeight } from 'expo-router/react-navigation';

import { C } from '@/lib/theme';

/** 3D above, choices below; side by side where there's room (iPad, and iPhone on its side). */
export function Split({ stage, children }: { stage: ReactNode; children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const inset = useSafeAreaInsets(), top = useHeaderHeight();
  const side = width > 700 || width > height;
  return (
    <View style={{ flex: 1, flexDirection: side ? 'row' : 'column', backgroundColor: C.bg }}>
      <View style={{ flex: 1 }}>{stage}</View>
      <SafeAreaView edges={side ? ['bottom', 'right'] : ['bottom']} style={[styles.panel, side ? { width: Math.min(380, width * 0.46), paddingTop: Math.max(top, inset.top) } : [styles.sheet, { maxHeight: height * 0.62 }]]}>
        <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.body}>{children}</ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: C.bg }, sheet: { marginTop: -24, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderCurve: 'continuous', overflow: 'hidden' },
  body: { padding: 16, paddingTop: 18, gap: 14 },
});

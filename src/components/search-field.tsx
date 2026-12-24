import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback } from 'react';
import { BackHandler, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { C } from '@/lib/theme';

/** Android: the field at the top of Search. iPhone's is part of its bar. Back empties it before it leaves. */
export function SearchField({ value, hint, onChange }: { value: string; hint: string; onChange: (s: string) => void }) {
  useFocusEffect(useCallback(() => {
    if (!value) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onChange(''); return true; });
    return () => sub.remove();
  }, [value, onChange]));
  return (
    <View style={styles.box}>
      <SymbolView name={{ ios: 'magnifyingglass', android: 'search' }} size={22} tintColor={C.dim} />
      <TextInput value={value} onChangeText={onChange} autoCapitalize="none" autoCorrect={false} returnKeyType="search" accessibilityLabel={hint} placeholder={hint} placeholderTextColor={C.dim} selectionColor={C.tint} style={styles.words} />
      {!!value && (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear" hitSlop={12} onPress={() => onChange('')}>
          <SymbolView name={{ ios: 'xmark', android: 'close' }} size={22} tintColor={C.dim} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, marginHorizontal: 16, marginTop: 4, marginBottom: 8, paddingHorizontal: 16, borderRadius: 26, backgroundColor: C.soft },
  words: { flex: 1, color: C.text, fontSize: 17, paddingVertical: 10 },
});

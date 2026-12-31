import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { useCatalog } from '@/lib/catalog';
import { designIn, isCode, quietIn, TRY, useDesigns } from '@/lib/designs';
import { C } from '@/lib/theme';

import { Picture } from './picture';
import { Button, LINKS, Txt } from './ui';

/** Private designs, opened with the link we send. */
export function DesignsList() {
  const router = useRouter();
  const { list, reload, forget } = useDesigns();
  const example = useCatalog().bySlug.get(TRY.slug);
  const [link, setLink] = useState('');
  const [wrong, setWrong] = useState(false);
  useFocusEffect(useCallback(() => { void reload(); }, [reload]));
  const open = () => {
    const key = link.trim() ? designIn(link) : TRY.key;   // no code: the example
    setWrong(!key);
    if (key) { setLink(''); Keyboard.dismiss();   // or it's back up over the list afterwards
      router.push({ pathname: '/concept/[key]', params: { key, ...(!isCode(key) && key !== TRY.key && quietIn(link)) } }); }
  };
  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 10 }}>
        <Txt dim>Having something made? Open the private link we sent you, or type your 4-digit code here. Every design you look at is kept below, with what’s changed since.</Txt>
        <TextInput value={link} onChangeText={t => { setLink(t); setWrong(false); }} onSubmitEditing={open} returnKeyType="go" autoCapitalize="none" autoCorrect={false} keyboardType="numbers-and-punctuation" clearButtonMode="while-editing"
          accessibilityLabel="Your code or private link" placeholder="4-digit code or private link" placeholderTextColor={C.dim} style={styles.input} />
        {wrong && <Txt type="footnote" accessibilityLiveRegion="polite" style={{ color: '#e5484d' }}>That isn’t a code or one of our links. A code is 4 numbers.</Txt>}
        <Button label="Open Design" onPress={open} />
      </View>
      {!list.length && example && (
        <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/concept/[key]', params: { key: TRY.key } })} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
          <Picture source={example.image} style={styles.picture} contentFit="cover" />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt type="headline">No code? Try an example</Txt>
            <Txt type="subheadline" dim>{`The ${example.name}, set out the way we’d show you a design of your own`}</Txt>
          </View>
          <SymbolView name={LINKS.next} size={14} tintColor={C.dim} />
        </Pressable>
      )}
      {list.map(d => (
        <Pressable key={d.key} accessibilityRole="link" accessibilityLabel={[d.name, d.news].filter(Boolean).join(', ')} accessibilityHint="Press and hold to take it off this list"
          onPress={() => router.push({ pathname: '/concept/[key]', params: { key: d.key } })}
          onLongPress={() => Alert.alert(`Take ${d.name} off your list?`, 'The design stays where it is. You can open it again with its link.', [{ text: 'Keep', style: 'cancel' }, { text: 'Take Off', style: 'destructive', onPress: () => void forget(d.key) }])}
          style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
          <Picture source={d.image} style={styles.picture} contentFit="cover" />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt type="headline">{d.name}</Txt>
            <Txt type="subheadline" dim={!d.news} bold={!!d.news} style={d.news ? { color: C.tint } : undefined}>{d.news || (d.wrote ? `${d.wrote} comment${d.wrote > 1 ? 's' : ''} from you · nothing new` : 'Nothing new since you looked')}</Txt>
          </View>
          <SymbolView name={LINKS.next} size={14} tintColor={C.dim} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { backgroundColor: C.soft, color: C.text, borderRadius: 16, borderCurve: 'continuous', padding: 14, fontSize: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 }, picture: { width: 76, height: 76, borderRadius: 16, backgroundColor: C.soft },
});

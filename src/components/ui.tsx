import type { SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View, type StyleProp, type TextProps, type ViewStyle } from 'react-native';

import { usePrefs, type Pick } from '@/lib/prefs';
import { C } from '@/lib/theme';
import { SymbolView } from './symbol';

export type Symbol = SymbolViewProps['name'];

// Apple's text styles at the standard size. The ramp makes each grow the way iOS grows it for larger text.
const TYPE = {
  title1: { fontSize: 28, lineHeight: 34 }, title2: { fontSize: 22, lineHeight: 28 }, title3: { fontSize: 20, lineHeight: 25 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' }, body: { fontSize: 17, lineHeight: 22 }, subheadline: { fontSize: 15, lineHeight: 20 },
  footnote: { fontSize: 13, lineHeight: 18 }, caption1: { fontSize: 12, lineHeight: 16 },
} as const;

export function Txt({ type = 'body', bold, dim, style, ...rest }: TextProps & { type?: keyof typeof TYPE; bold?: boolean; dim?: boolean }) {
  return <Text dynamicTypeRamp={type} {...rest} style={[TYPE[type], { color: dim ? C.dim : C.text }, bold && styles.bold, style]} />;
}

export function Button({ label, symbol, onPress, prominent, style }: { label: string; symbol?: Symbol; onPress: () => void; prominent?: boolean; style?: StyleProp<ViewStyle> }) {
  const color = prominent ? C.onFill : C.tint;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} android_ripple={{ color: '#ffffff30' }}
      style={({ pressed }) => [styles.button, { backgroundColor: prominent ? C.fill : C.soft }, pressed && styles.pressed, style]}>
      {symbol && <SymbolView name={symbol} size={20} tintColor={color} />}
      <Txt type="headline" style={[styles.label, { color }]}>{label}</Txt>
    </Pressable>
  );
}

/** One of a set of choices. The picked one is outlined as well as coloured, so it doesn't rely on colour. */
export function Choice({ label, on, onPress, before }: { label: string; on: boolean; onPress: () => void; before?: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}
      style={({ pressed }) => [styles.choice, { borderColor: on ? C.tint : 'transparent' }, pressed && styles.pressed]}>
      {before}
      <Txt type="subheadline" bold={on}>{label}</Txt>
    </Pressable>
  );
}

/** A small round button that sits on a picture. small: on a small one. It looks smaller, but there's as much of it to press. */
export function Disc({ label, symbol, on, small, onPress, style }: { label: string; symbol: Symbol; on?: boolean; small?: boolean; onPress?: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.heart, pressed && styles.pressed, style]}>
      <View style={[styles.heartDisc, small && styles.smallDisc]}><SymbolView name={symbol} size={small ? 14 : 18} tintColor="#ffffff" /></View>
    </Pressable>
  );
}

/** as: the size and colour they'd want it in. */
export function Heart({ slug, name, as, small, style }: { slug: string; name: string; as?: Pick; small?: boolean; style?: StyleProp<ViewStyle> }) {
  const { isSaved, toggle } = usePrefs();
  const on = isSaved(slug);
  return <Disc small={small} label={`${on ? 'Remove' : 'Save'} ${name}`} symbol={{ ios: on ? 'heart.fill' : 'heart', android: on ? 'heart_check' : 'favorite' }} on={on} onPress={() => toggle(slug, on ? undefined : as)} style={style} />;
}

/** Nothing to show here: a symbol, what's going on, and what to do about it. */
/** small: it's in part of a page, like the top half of a model's. */
export function Empty({ symbol, title, text, action, onAction, small, children }: { symbol: Symbol; title: string; text: string; action?: string; onAction?: () => void; small?: boolean; children?: ReactNode }) {
  return (
    <View style={[styles.empty, small && { minHeight: 0, paddingVertical: 4 }]}>
      <SymbolView name={symbol} size={52} tintColor={C.dim} />
      <Txt type="title2" bold style={styles.centre} accessibilityRole="header">{title}</Txt>
      <Txt type="subheadline" dim style={styles.centre}>{text}</Txt>
      {action && onAction && <Button label={action} onPress={onAction} style={{ marginTop: 12 }} />}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  bold: { fontWeight: '600' }, centre: { textAlign: 'center' }, pressed: { opacity: 0.6 },
  button: { minHeight: 50, borderRadius: 25, paddingHorizontal: 20, paddingVertical: 12, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  label: { textAlign: 'center', flexShrink: 1 },
  choice: { minHeight: 44, flexDirection: 'row', gap: 8, borderRadius: 22, borderWidth: 2, paddingHorizontal: 14, paddingVertical: 8, alignItems: 'center', backgroundColor: C.soft },
  heart: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heartDisc: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,.65)' },
  smallDisc: { width: 26, height: 26, borderRadius: 13 },
  heading: { minHeight: 44, justifyContent: 'center' }, headingRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  section: { gap: 8 }, sectionLabel: { paddingHorizontal: 16 }, box: { backgroundColor: C.card, borderRadius: 22, overflow: 'hidden' },
  row: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingVertical: 12, minHeight: 50, alignItems: 'center' },
  rule: { position: 'absolute', left: 16, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: C.line },
  empty: { flexGrow: 1, minHeight: 360, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32 },
});

/** what: the thing that comes from the internet. */
export function Offline({ onRetry, what = 'The 3D models load', small }: { onRetry: () => void; what?: string; small?: boolean }) {
  return <Empty small={small} symbol={{ ios: 'wifi.slash', android: 'wifi_off' }} title="No Connection"
    text={`${what} from the internet. Check your signal or Wi-Fi, then try again.`} action="Try Again" onAction={onRetry} />;
}

export const LINKS: Record<'out' | 'next', Symbol> = {
  out: { ios: 'arrow.up.right', android: 'open_in_new' }, next: { ios: 'chevron.right', android: 'chevron_right' },
};

/** A heading over some models. It opens them as a page of their own, with a way back: the arrow says so, on every one. small: it's in a panel. */
export function Heading({ title, count, note, small, onPress, style }: { title: string; count: number; note?: string; small?: boolean; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="header" accessibilityLabel={`${title}, ${count}`} accessibilityHint="Opens them as a list" onPress={onPress} style={({ pressed }) => [styles.heading, small && { minHeight: 32 }, pressed && styles.pressed, style]}>
      <View style={styles.headingRow}>
        <Txt type={small ? 'headline' : 'title2'} bold style={{ flexShrink: 1 }}>{title}</Txt>
        {!small && <Txt type="subheadline" dim>{count}</Txt>}
        <SymbolView name={LINKS.next} size={small ? 14 : 16} tintColor={C.dim} />
      </View>
      {note && <Txt type="subheadline" dim>{note}</Txt>}
    </Pressable>
  );
}

/** iOS's inset grouped list: a heading, rounded rows, and a note underneath. */
export function Section({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      {title && <Txt type="headline" style={styles.sectionLabel} accessibilityRole="header">{title}</Txt>}
      <View style={styles.box}>{children}</View>
      {note && <Txt type="footnote" dim style={styles.sectionLabel}>{note}</Txt>}
    </View>
  );
}

/** One that's on or off. */
export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (on: boolean) => void }) {
  return (
    <View style={styles.row}>
      <Txt style={{ flex: 1 }}>{label}</Txt>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} />
    </View>
  );
}

export function Row({ label, detail, symbol = LINKS.next, last, onPress }: { label: string; detail?: string; symbol?: Symbol; last?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={[label, detail].filter(Boolean).join(', ')} onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: C.soft }]}>
      <Txt style={{ flex: 1 }}>{label}</Txt>
      {detail && <Txt dim>{detail}</Txt>}
      <SymbolView name={symbol} size={14} tintColor={C.dim} />
      {!last && <View style={styles.rule} />}
    </Pressable>
  );
}

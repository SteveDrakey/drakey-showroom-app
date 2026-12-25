import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter, type ErrorBoundaryProps } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { FEED_KEY } from '@/lib/keys';
import { C } from '@/lib/theme';

import { Button, Empty } from './ui';

const words = { symbol: { ios: 'exclamationmark.triangle', android: 'warning' }, title: 'Something Went Wrong' } as const;

/** In place of a screen that couldn't be drawn. Without it the whole app would close. */
export function Trouble({ retry }: ErrorBoundaryProps) {
  const router = useRouter();
  // some screens have no way out but the button they'd have drawn
  const home = () => { if (router.canDismiss()) router.dismissAll(); router.replace('/'); };
  return (
    <View style={styles.fill}>
      <Empty {...words} text="Sorry, this page stopped working. Everything you’ve saved is still here." action="Try Again" onAction={() => void retry()} />
      <Button label="Back to Browse" onPress={home} style={styles.home} />
    </View>
  );
}

/** In place of the whole app. The list of models it was sent last may be what's wrong, so it goes back to the one it came with. */
export function BigTrouble({ retry }: ErrorBoundaryProps) {
  const again = () => void AsyncStorage.removeItem(FEED_KEY).catch(() => {}).then(retry);
  return <View style={styles.fill}><Empty {...words} text="Sorry about that. Everything you’ve saved is still here." action="Try Again" onAction={again} /></View>;
}

const styles = StyleSheet.create({ fill: { flex: 1, backgroundColor: C.bg }, home: { margin: 32, marginTop: 0 } });

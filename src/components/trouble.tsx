import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter, type ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { FEED_KEY, packed } from '@/lib/keys';
import { mistake } from '@/lib/reports';
import { isOpen } from '@/lib/steady';
import { C } from '@/lib/theme';

import { Button, Empty } from './ui';

const words = { symbol: { ios: 'exclamationmark.triangle', android: 'warning' }, title: 'Something Went Wrong' } as const;
// it scrolls, so the buttons can be reached with the phone on its side, or with big text
const scroll = { contentInsetAdjustmentBehavior: 'automatic', alwaysBounceVertical: false } as const;

/** In place of a screen that couldn't be drawn. Without it the whole app would close. */
export function Trouble({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => mistake(error), [error]);
  const router = useRouter();
  // some screens have no way out but the button they'd have drawn
  const home = () => {
    if (!router.canDismiss()) return router.replace('/');
    router.dismissAll();   // the pages over the tabs, then the ones inside this tab. Going straight to Browse would leave a way back to the broken page
    setTimeout(() => { if (router.canDismiss()) router.dismissAll(); router.navigate('/'); }, 100);
  };
  return (
    <ScrollView {...scroll} style={styles.fill} contentContainerStyle={styles.page}>
      <Empty {...words} text="Sorry, this page stopped working. Everything you’ve saved is still here." action="Try Again" onAction={() => void retry()}>
        {/* right under the other one: on a half-height page, the bottom of the page is off the screen */}
        <Button label="Back to Browse" onPress={home} />
      </Empty>
    </ScrollView>
  );
}

/** In place of the whole app. The list of models from the site may be what's wrong, so it goes back to the one it came with, until it's next opened. */
export function BigTrouble({ error, retry }: ErrorBoundaryProps) {
  useEffect(isOpen, []);
  useEffect(() => mistake(error), [error]);
  const again = () => { packed.only = true; void AsyncStorage.removeItem(FEED_KEY).catch(() => {}).then(retry); };
  return (
    <ScrollView {...scroll} style={styles.fill} contentContainerStyle={styles.page}>
      <Empty {...words} text="Sorry about that. Everything you’ve saved is still here." action="Try Again" onAction={again} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, backgroundColor: C.bg }, page: { flexGrow: 1 } });

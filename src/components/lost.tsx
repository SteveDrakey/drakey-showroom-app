import { Stack, useRouter } from 'expo-router';

import { bar } from '@/lib/icons';

import { Empty, type Symbol } from './ui';

/** A full screen with nothing to show on it, and its Close button. page: it has a Back button already. */
export function Lost({ symbol = { ios: 'building.2', android: 'apartment' }, title = 'Model Not Found', text = 'It may have been taken out of the shop.', page }: { symbol?: Symbol; title?: string; text?: string; page?: boolean }) {
  const router = useRouter();
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <>
      {!page && <Stack.Toolbar placement="left"><Stack.Toolbar.Button icon={bar('xmark')} accessibilityLabel="Close" onPress={close} /></Stack.Toolbar>}
      <Empty symbol={symbol} title={title} text={text} action={page ? 'Go Back' : 'Close'} onAction={close} />
    </>
  );
}

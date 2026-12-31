import { Alert, Platform, Share, ToastAndroid } from 'react-native';

import { savePicture, sendPicture } from '@/modules/drakey-3d';

import { money, SITE, type Item } from './catalog';
import { codeFor } from './designs';
import type { Pick } from './prefs';

/** Android shares words, not addresses, so there it's the words. */
const link = (url: string, name?: string) => (Platform.OS === 'ios' ? { url } : { message: name ? `${name}\n${url}` : url, title: name });

export const shareDesign = (key: string, quiet?: boolean) => void Share.share(link(`${SITE}/concept/${key}${quiet ? '?comments=0' : ''}`)).catch(() => {});

/** Four numbers to read out or send, instead of the long link. */
export async function shareCode(key: string) {
  const got = await codeFor(key).catch(() => null);
  if (!got?.code) return Alert.alert('No Code Just Now', got?.error ?? 'Check your signal or Wi-Fi, then try again.');
  const web = `${SITE.replace('https://', '')}/${got.code}`, day = new Date(got.until ?? Date.now()).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
  Alert.alert(got.code, `Type it in this app under Collection, My Designs, or go to ${web}. It works until ${day}.`, [
    { text: 'Done', style: 'cancel' },
    { text: 'Share', onPress: () => void Share.share({ message: `The code for your design is ${got.code}. Type it in our app under My Designs, or open https://${web}. It works until ${day}.` }).catch(() => {}) },
  ]);
}

/** A picture's file, to whoever they pick. */
export const shareFile = (url: string) => (Platform.OS === 'ios' ? Share.share({ url }).then(() => {}) : sendPicture(url)).catch(() => {});

type Pictured = { picture(): Promise<string | null> } | null;
/** A picture of the models as they are on screen. */
export async function sharePicture(view: Pictured) {
  const url = await view?.picture().catch(() => null);
  if (url) await shareFile(url);
}

/** Android: straight in with their photos. Its share sheet doesn't offer that, as Apple's does. */
export async function keepPhoto(view: Pictured) {
  const url = await view?.picture().catch(() => null);
  if (!url) return;
  if (await savePicture(url).catch(() => false)) ToastAndroid.show('Saved to your photos', ToastAndroid.SHORT);
  else await shareFile(url);
}

export function shareModel(item: Item, query = 'v=3d') {
  const url = `${SITE}/model/${item.slug}?${query}`;
  void Share.share(link(url, item.name)).catch(() => {});
}

/** Several models side by side, as one link: it opens them here in the app, or on the website without it. */
export function shareTogether(items: Item[], ratio: number | null, colours: Record<string, string>) {
  const names = items.map(i => (colours[i.slug]?.includes(',') ? '' : colours[i.slug] ?? ''));   // a colour with a comma in its own name comes in the usual one
  const url = `${SITE}/together?these=${items.map(i => i.slug).join()}${ratio ? `&at=${ratio}` : ''}${names.some(Boolean) ? `&c=${names.map(encodeURIComponent).join()}` : ''}`;
  void Share.share(link(url)).catch(() => {});
}

/** Their wish list as a message, with each one's page on the website at the size and colour they want. */
export function shareWishes(list: { item: Item; as: Pick; price: number | null; words: string }[]) {
  const line = (w: (typeof list)[number]) => {
    const s = w.item.sizes.find(x => x.key === w.as.size), q = new URLSearchParams({ v: '3d' });
    if (s) q.set('s', s.ratio ? String(s.ratio) : `i${w.item.sizes.indexOf(s)}`);
    if (w.as.colour) q.set('c', w.as.colour);
    return `${[w.item.name, w.words, w.price != null && money(w.price)].filter(Boolean).join(' · ')}\n${SITE}/model/${w.item.slug}?${q}`;
  };
  void Share.share({ message: `My wish list from Drakey 3D Prints\n\n${list.map(line).join('\n\n')}` }).catch(() => {});
}

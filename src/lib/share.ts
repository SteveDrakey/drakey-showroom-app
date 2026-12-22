import { Platform, Share } from 'react-native';

import { money, SITE, type Item } from './catalog';
import type { Pick } from './prefs';

export const shareDesign = (key: string) => void Share.share({ url: `${SITE}/concept/${key}` }).catch(() => {});

/** A picture of the models as they are on screen. */
export async function sharePicture(view: { picture(): Promise<string | null> } | null) {
  const url = await view?.picture().catch(() => null);
  if (url) await Share.share({ url }).catch(() => {});
}

export function shareModel(item: Item, query = 'v=3d') {
  const url = `${SITE}/model/${item.slug}?${query}`;
  void Share.share(Platform.OS === 'ios' ? { url } : { message: `${item.name}\n${url}`, title: item.name }).catch(() => {});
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

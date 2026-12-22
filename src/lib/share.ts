import { Platform, Share } from 'react-native';

import { SITE, type Item } from './catalog';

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

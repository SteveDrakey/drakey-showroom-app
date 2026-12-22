import type { ImageRequireSource } from 'react-native';

import lists from '@/assets/places.json';

import type { Item } from './catalog';
import { usePrefs } from './prefs';

// the pictures are made with the rooms (scripts/places)
const PICTURES: Record<string, ImageRequireSource> = {
  studio: require('@/assets/places/studio.webp'), living: require('@/assets/places/living.webp'), office: require('@/assets/places/office.webp'),
  bookcase: require('@/assets/places/bookcase.webp'), mantel: require('@/assets/places/mantel.webp'), christmas: require('@/assets/places/christmas.webp'),
  can: require('@/assets/places/can.webp'), mug: require('@/assets/places/mug.webp'), phone: require('@/assets/places/phone.webp'),
  book: require('@/assets/places/book.webp'), cat: require('@/assets/places/cat.webp'), bottle: require('@/assets/places/bottle.webp'), person: require('@/assets/places/person.webp'),
};
const FIRST = ['office', 'living', 'bookcase', 'mantel', 'christmas', 'studio'];

export const PLACES = lists.rooms.map(r => ({ ...r, picture: PICTURES[r.id] })).sort((a, b) => FIRST.indexOf(a.id) - FIRST.indexOf(b.id));
export const THINGS = lists.props.map(p => ({ ...p, picture: PICTURES[p.id] }));

/** Where the models stand: what was picked here, else the model's own place (the Christmas ones), else the last place picked. */
export function usePlace(items: Item[]) {
  const { picks, pick, place, setPlace, things, setThings } = usePrefs();
  const key = items.length === 1 ? items[0].slug : 'saved';
  const at = picks[key]?.place ?? (items.length === 1 ? items[0].model.room : null) ?? place;
  const wall = items.length === 1 && items[0].model.mount === 'wall';   // the studio has no wall to hang one on
  return {
    places: wall ? PLACES.filter(p => p.id !== 'studio') : PLACES,
    place: wall && at === 'studio' ? 'living' : at,
    pickPlace: (id: string) => { pick(key, { place: id }); setPlace(id); },
    things: items[0]?.design ? things.filter(t => t !== 'can') : things,
    allThings: items[0]?.design ? THINGS.filter(t => t.id !== 'can') : THINGS,
    toggleThing: (id: string) => setThings(things.includes(id) ? things.filter(t => t !== id) : [...things, id]),
  };
}

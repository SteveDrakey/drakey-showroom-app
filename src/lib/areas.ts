import type { Item } from './catalog';

const COUNTRIES: Record<string, string> = {
  Asia: 'China,Hong Kong,Macau,Taiwan,Japan,South Korea,North Korea,Mongolia,Malaysia,Singapore,Indonesia,Thailand,Vietnam,Cambodia,Laos,Myanmar,Philippines,Brunei,India,Pakistan,Bangladesh,Sri Lanka,Nepal,Bhutan,Kazakhstan,Uzbekistan,Turkmenistan,Azerbaijan,Georgia,Armenia',
  'North America': 'United States,Canada,Mexico,Cuba,Panama,Guatemala,Costa Rica,Jamaica,The Bahamas,Dominican Republic',
  Europe: 'United Kingdom,England,Scotland,Wales,Northern Ireland,Ireland,France,Germany,Italy,Vatican City,Spain,Portugal,Belgium,Netherlands,Luxembourg,Switzerland,Austria,Denmark,Sweden,Norway,Finland,Iceland,Poland,Czech Republic,Czechia,Slovakia,Hungary,Romania,Bulgaria,Greece,Croatia,Slovenia,Serbia,Bosnia and Herzegovina,Montenegro,Albania,North Macedonia,Malta,Monaco,Estonia,Latvia,Lithuania,Ukraine,Russia,Turkey',
  'Middle East': 'United Arab Emirates,Saudi Arabia,Qatar,Kuwait,Bahrain,Oman,Yemen,Iran,Iraq,Israel,Palestine,Jordan,Lebanon,Syria,Egypt',
  Africa: 'South Africa,Morocco,Algeria,Tunisia,Libya,Nigeria,Ghana,Senegal,Mali,Ivory Coast,Kenya,Ethiopia,Tanzania,Uganda,Rwanda,Zimbabwe,Zambia,Namibia,Botswana',
  'South America': 'Brazil,Argentina,Chile,Peru,Colombia,Ecuador,Bolivia,Uruguay,Paraguay,Venezuela',
  'Australia & New Zealand': 'Australia,New Zealand',
};
const AREA = new Map(Object.entries(COUNTRIES).flatMap(([area, all]) => all.split(',').map(c => [c, area] as const)));

/** The part of the world it's in. Undefined for one that isn't a building, or somewhere that's not on the list yet. */
export const areaOf = (i: Item) => AREA.get(i.place?.country ?? '');

// buildings the site's list has no place for
const MISSING: Record<string, Item['place']> = {
  'empire-state-wall': { city: 'New York', country: 'United States' }, 'metropolitan-life-north': { city: 'New York', country: 'United States' },
  'the-address-downtown': { city: 'Dubai', country: 'United Arab Emirates' }, 'scrabo-tower': { city: 'Newtownards', country: 'United Kingdom' },
};
export const placeOf = (i: Item) => i.place ?? MISSING[i.slug.replace(/-colour$/, '')] ?? null;

import type { Item } from './catalog';

/** Did you know: something true about a model, shown for a moment on its page. Only what orders and custom jobs say, and never who. {207}: that many cm. */
const asked = 'This was a custom design. A customer asked us for it.';
const airport = 'This was a custom design. A customer sent us a photo of the towers.';
const TIPS: Record<string, string> = {
  'burj-khalifa': 'Someone ordered this one {207} tall.',
  'jeddah-tower': 'Two people have ordered this one {250} tall.',
  'one-wtc': 'Someone ordered this one {173} tall. That’s as tall as a person.',
  'merdeka-118': 'Someone had this one made to measure, {163} tall.',
  'jin-mao-tower': 'Someone had this one made to measure, {101.6} tall.',
  'lotte-world-tower': 'Someone had this one made to measure, {133.4} tall.',
  'goldin-finance-117': 'Someone ordered this one {149.3} tall.',
  'oriental-pearl-tower': 'Someone ordered this one {117} tall.',
  'st-peters-square': 'Someone ordered this one {123} long.',
  'exchange-106': 'Someone ordered 10 of these at once, then came back for 10 more.',
  'two-ifc': 'Someone ordered three of these at once.',
  'world-trade-center': 'More people have ordered this than anything else we make.',
  'empire-state-building': 'We once made this building small enough to go round a top hat.',
  'london-skyline-bundle': 'We once made these small enough to fit in a tin.',
  'empire-state-wall': 'This was a custom design. A customer wanted to stitch yarn through the windows.',
  'frankfurt-airport-towers': airport, 'frankfurt-airport-towers-colour': airport,
  'palais-de-justice-brussels': asked, 'palais-de-justice-brussels-colour': asked,
  'space-needle': asked, 'space-needle-colour': asked,
  'burj-binghatti': asked, 'burj-binghatti-colour': asked,
  'metropolitan-life-north': asked, 'metropolitan-life-north-colour': asked,
};

const feet = (cm: number) => { const inches = Math.floor(cm / 2.54 + 0.05), ft = Math.floor(inches / 12); return ft < 3 ? `${inches} in` : inches % 12 ? `${ft} ft ${inches % 12}` : `${ft} ft`; };
export const tipFor = (item: Item, unit: 'cm' | 'in') => TIPS[item.slug]?.replace(/\{([\d.]+)\}/, (_, cm) => (unit === 'cm' ? `${Math.round(+cm)} cm` : feet(+cm)));

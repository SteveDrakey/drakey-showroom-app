// writes look.json: the scenes to photograph, with real models at the site's sizes and colours
import { readFileSync, writeFileSync } from 'node:fs';
const site = 'https://print-showcase.drakey.co.uk', feed = JSON.parse(readFileSync(new URL('../../../../assets/catalog.json', import.meta.url), 'utf8'));
const live = (await (await fetch(`${site}/live.json`)).json()).models, by = Object.fromEntries(feed.items.map(i => [i.slug, i]));
const m = (slug, colour, ratio, i = by[slug]) => {
  const s = i.sizes.find(s => (ratio ? s.ratio === ratio : s.key === i.start)) ?? i.sizes[0], [w, d, h] = i.model.size;
  return { slug, url: `${site}/${live[slug]?.file ?? i.model.file}`, scale: s.cm / 100 / (s.dim === 'width' ? Math.max(w, d) : i.model.basis ?? h), turn: i.model.turn, crease: i.model.crease,
    mount: i.model.mount ?? '', keepsFront: !!i.model.keepsFront, lamps: i.model.lamps, glows: i.model.glows, colours: (i.paint[colour] ?? i.paint['']).map(c => [feed.palette[c]?.hex ?? '#D1D3D5', feed.palette[c]?.finish ?? 'basic']), pieces: i.model.pieces };
};
const esb = m('empire-state-building', 'Light Grey'), willis = m('willis-tower-colour', 'Full Colour');
const EIGHT = ['merdeka-118', 'willis-tower-colour', 'one-wtc', 'burj-khalifa', 'the-shard', 'empire-state-building', 'the-gherkin', 'ryugyong-hotel'];
writeFileSync(process.argv[2], JSON.stringify([
  { name: '01-office', models: [willis], place: 'office', things: ['can'] },
  { name: '02-living', models: [esb], place: 'living', things: ['can'] },
  { name: '03-bookcase', models: [m('jeddah-tower', 'Jade White')], place: 'bookcase' },
  { name: '04-mantel', models: [m('chrysler-building-colour', 'Full Colour')], place: 'mantel', things: ['book', 'mug'] },
  { name: '05-christmas', models: [m('gherkin-lantern', '')], place: 'christmas' },
  { name: '06-studio', models: [m('goldin-finance-117', 'Silver')], place: 'studio' },
  { name: '07-office-dark', models: [willis], place: 'office', dark: true },
  { name: '08-flat', models: [m('wrigley-field', 'Light Grey')], place: 'living' },
  { name: '09-wall', models: [m('empire-state-wall', 'Iron Gray Metallic')], place: 'living' },
  { name: '10-tree', models: [m('skyscraper-baubles-chrysler', '')], place: 'christmas' },
  { name: '11-lantern-lit', models: [m('gherkin-lantern', '')], place: 'christmas', dark: true },
  { name: '12-twin-towers-lit', models: [m('world-trade-center', 'Light Grey')], place: 'office', dark: true },
  { name: '13-wall-lit', models: [m('empire-state-wall', 'Iron Gray Metallic')], place: 'living', dark: true },
  { name: '14-ryugyong-lit', models: [m('ryugyong-hotel', '')], place: 'living', dark: true },
  { name: '15-five-tallest', models: ['jeddah-tower', 'burj-khalifa', 'merdeka-118', 'shanghai-tower', 'one-wtc'].map(s => m(s, 'Silver', 2000)), place: 'office', things: ['can'] },
  { name: '15a-shelf-of-eight', models: EIGHT.map(s => m(s, '', 1000)), place: 'office', things: ['can'] },
  { name: '15b-shelf-of-ten', models: [...EIGHT, 'chrysler-building-colour', 'q1-tower'].map(s => m(s, '', 2000)), place: 'mantel' },
  { name: '15c-shelf-of-ten-dark', models: [...EIGHT, 'chrysler-building-colour', 'q1-tower'].map(s => m(s, '', 2000)), place: 'bookcase', dark: true },
  { name: '16-from-behind', models: [m('burj-binghatti-colour', '')], place: 'living', view: 'back' },
  { name: '17-person-dark', models: [esb], place: 'living', things: ['person'], dark: true },
  { name: '18-bigger', models: [esb], place: 'office', things: ['can'], then: 1.5 },
  { name: '19-much-smaller', models: [willis], place: 'office', things: ['can'], then: 0.4 },
  { name: '23-patch', models: [willis], place: 'studio', look: [0, 0.6, 350, 0, 0] },
  // the closer looks (ONLY=3 for just these)
  { name: '30-measure', models: [esb], place: 'office', things: ['can'], measure: 'cm', rides: true },
  { name: '31-measure-flat', models: [m('wrigley-field', 'Light Grey')], place: 'living', measure: 'in', rides: true },
  { name: '32-measure-small', models: [m('chrysler-building', 'Light Grey', 3000)], place: 'office', things: ['can'], measure: 'cm', view: 'front' },
  { name: '33-lines', models: [esb], place: 'office', lines: true },
  { name: '34-lines-close', models: [m('chrysler-building', 'Jade White', 1000)], place: 'office', lines: true, view: 'detail' },
  { name: '35-lines-most', models: [m('the-address-downtown-colour', '')], place: 'office', lines: true, view: 'detail' },
  { name: '36-ride-top', models: [m('burj-khalifa', 'Silver', 1000)], place: 'living', rides: true, measure: '', ride: 1 },
  { name: '37-ride-foot', models: [m('burj-khalifa', 'Silver', 1000)], place: 'living', rides: true, measure: '', ride: 0.05 },
  { name: '38-prints', models: [m('jeddah-tower', 'Jade White', 1000)], place: 'office', plan: [1, 4, 1] },
  { name: '39-prints-wide', models: [m('st-peters-square', '')], place: 'living', plan: [2, 1, 2] },
  { name: '3a-apart', models: [m('st-peters-square', '')], place: 'living', apart: true },
  { name: '3b-apart-wall', models: [m('empire-state-wall', 'Iron Gray Metallic')], place: 'living', apart: true },
  // one page slid over another, and back again: each as bright as the first, still there, and no flash on the way (ONLY=4; slides.mp4)
  { name: '40-page', models: [willis], place: 'office', page: 'push' },
  { name: '41-over-it', models: [esb], place: 'office', page: 'push' },
  { name: '42-over-that', models: [willis], place: 'living', page: 'push' },
  { name: '43-back', models: [], place: '', page: 'pop' },
  { name: '44-back-again', models: [], place: '', page: 'pop' },
  { name: '47-after-the-camera', models: [esb], place: 'living', page: 'camera' },
  { name: '48-after-a-list', models: [], place: '', page: 'list' },
  { name: '49-changed-your-mind', models: [esb], place: 'living', page: 'cover' },
  // being printed (ONLY=5): how far up, and close in to see the lines
  { name: '50-prints-start', models: [willis], place: 'office', prints: 0.02 },
  { name: '51-prints-half', models: [willis], place: 'office', things: ['can'], prints: 0.5 },
  { name: '52-prints-lines', models: [willis], place: 'office', prints: 0.5, close: true },
  { name: '53-prints-grey', models: [esb], place: 'office', prints: 0.7, close: true },
  { name: '54-prints-first-lines', models: [m('chrysler-building-colour', '')], place: 'living', prints: 0.0005, close: true },
  { name: '55-prints-flat', models: [m('wrigley-field', 'Light Grey')], place: 'living', prints: 0.4 },
  { name: '56-prints-hollow', models: [m('world-trade-center', 'Light Grey')], place: 'studio', prints: 0.4, close: true },
  { name: '57-prints-dense', models: [m('the-address-downtown-colour', '')], place: 'office', prints: 0.6 },
  { name: '58-prints-running', models: [m('burj-khalifa', 'Silver', 1000)], place: 'living', prints: -1 },
  { name: '60-prints-topples', models: [m('burj-khalifa', 'Silver', 1000)], place: 'office', things: ['can'], prints: -1, fails: 'topples', after: 0.9 },
  { name: '61-prints-toppled', models: [willis], place: 'living', things: ['can'], prints: -1, fails: 'topples', after: 2.6 },
  { name: '62-prints-spaghetti', models: [m('wrigley-field', 'Light Grey')], place: 'office', prints: -1, fails: 'spaghetti', after: 2.6 },
  { name: '63-prints-spaghetti-tall', models: [m('chrysler-building-colour', '')], place: 'living', prints: -1, fails: 'spaghetti', after: 2.6 },
  { name: '64-prints-sent-again', models: [willis], place: 'office', prints: -1, fails: 'topples', after: 9 },
  { name: '59-prints-big-flat', models: [m('st-peters-square', '')], place: 'living', prints: 0.25, close: true },
].filter(s => s.models.every(Boolean) && s.name.startsWith(process.env.ONLY ?? ''))));

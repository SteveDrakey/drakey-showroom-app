// Brings over what the app shares with the website: its list of models, the code that reads one, and the drawings page.
// The website lives in a repo of its own, so this needs a copy of that beside this one, with its packages in (npm ci):
//   npm run site            or            SHOWROOM=/path/to/drakey-showroom npm run site
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const site = path.resolve(process.env.SHOWROOM || here('../../drakey-showroom')), from = p => path.join(site, p).replaceAll('\\', '/');
if (!fs.existsSync(from('build/app-feed.js'))) throw new Error(`No website code in ${site}. Say where it is with SHOWROOM=`);
const { build } = await import(pathToFileURL(createRequire(from('package.json')).resolve('vite')).href);
const pack = async (entry, format, more = {}) => {
  const out = await build({
    root: here('.'), configFile: false, logLevel: 'warn', publicDir: false,
    resolve: { alias: [{ find: /^site\//, replacement: from('src/') }, { find: /^three(?=\/|$)/, replacement: from('node_modules/three') }] },
    build: { write: false, target: 'safari17', assetsInlineLimit: 1e9, lib: { entry, formats: [format], name: 'site' }, ...more },
  });
  return (Array.isArray(out) ? out[0] : out).output.find(o => o.type === 'chunk').code;
};

const feedCode = await pack(from('build/app-feed.js'), 'es', { minify: false });
const plain = feedCode.replace(/^\s*\/\/.*\n/gm, '').replace(/^\s*\/\*[\s\S]*?\*\/\n/gm, '');
fs.writeFileSync(here('../src/lib/app-feed.js'), `// Made by scripts/site.mjs from the website's own code: change it there.\n${plain}`);
const { appFeed } = await import(pathToFileURL(here('../src/lib/app-feed.js')).href);
const list = p => JSON.parse(fs.readFileSync(from(p), 'utf8'));
const feed = appFeed(list('src/catalog.json'), 'https://print-showcase.drakey.co.uk', list('src/cuts.json'), list('src/trending.json'));
fs.writeFileSync(here('../assets/catalog.json'), JSON.stringify(feed));

// plain ASCII, so the app keeps it at a byte a letter; and nothing in it may end the script early
const script = (await pack(here('drawings/page.js'), 'iife')).replace(/[^\x00-\x7f]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).replace(/<\/script/gi, '<\\/script');
fs.writeFileSync(here('../assets/drawings.json'), JSON.stringify({
  html: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover"></head><body><script>${script}</script></body></html>`,
}));
console.log(`${feed.items.length} models, drawings page ${(script.length / 1024).toFixed(0)} KB`);

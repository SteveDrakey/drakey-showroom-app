// Android only: runs inside the website's 3D page (stage.android.tsx, site-design.tsx). It's handed over as the page opens, which is nearly always before the
// site's own script. When the app's just been started, the site can be quicker: each of these has to work then too.

/** What the app wants to see. Everything's in the page's own address too, so it opens that way. */
export type Want = {
  slug: string; /** the address after ?, to open it with */ query: string; unit: 'cm' | 'in'; place: string; things: string[];
  /** which of its sizes, or how many cm */ size: { n: number } | { cm: number } | null; colour?: string;
  dark: boolean; measure: boolean; lines: boolean; apart: boolean; rides: boolean;
  /** the ones beside it: slug~size~colour, as in the address */ others: string;
};

const HOST = 'print-showcase.drakey.co.uk';

// the site's own bars, buttons and cards go: the app has them. What they'd cover at the bottom is kept clear (.viewbar), so the model sits above ours
const STAGE_CSS = `
  .top,.site-foot,.trust-strip,.phonebar,.intro-bar,.panel,.stage>button,.stage>a,.quick,.qmenu,.vhint,.hang-m,.plancard,.partcard,.plans-dock,.mcard,.roombar,
  .hint,.loading,.poster,.lamp-toast,.arhint,.photo-swap,.vphoto,.ar-toast,.stage>.realphoto { display: none !important }
  html,body { background: #1a1b1e !important; overscroll-behavior: none }
  .view,.view.full { display: block !important }
  .view .stage,.view.full .stage { position: fixed !important; inset: 0 !important; width: auto !important; height: auto !important; min-height: 0 !important; border-radius: 0 !important }
  .stage .viewbar { visibility: hidden !important; left: 0 !important; right: 0 !important; bottom: 0 !important; height: 92px !important; pointer-events: none !important }
  html:not(.rides) .ride { display: none !important }`;

// the test build only (droid.yml): when each touch happened and when the page heard of it, for the phone's log
const TOUCHES = process.env.EXPO_PUBLIC_TOUCHES ? `
  for (const t of ['focus', 'pointerdown', 'pointerup', 'pointercancel', 'contextmenu', 'click']) addEventListener(t, e => tell({ t: 'touch', what: t, at: Math.round(e.timeStamp), heard: Math.round(performance.now()),
    x: Math.round(e.clientX), y: Math.round(e.clientY), on: String(e.target.className || e.target.tagName || 'page').slice(0, 30) }), { capture: true, passive: true });` : '';

const START = `
  if (location.host !== '${HOST}' || window.Drakey) return;
  const tell = m => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(m));
  const css = text => { const add = () => { const s = document.createElement('style'); s.textContent = text; document.documentElement.appendChild(s); }; if (document.documentElement) add(); else document.addEventListener('readystatechange', add, { once: true }); };
  // the site draws the 3D again all the time, moving or not. On a phone that's battery: left alone for a few seconds it's drawn twice a second, and with
  // another screen over it, not at all. Nor while a finger's down and hasn't moved: a slow phone would be drawing when it should be noticing a tap
  const frame = requestAnimationFrame.bind(window), drop = cancelAnimationFrame.bind(window), held = new Map();
  let resting = false, open = false, still = false, last = performance.now(), count = 0;
  const wake = () => { still = false; last = performance.now(); if (resting) return; const now = [...held.values()]; held.clear(); now.forEach(f => frame(f)); };
  window.requestAnimationFrame = f => {
    if (!resting && !still && (!open || performance.now() - last < 4000)) return frame(f);
    const id = -(++count);
    held.set(id, f);
    if (!resting) setTimeout(() => { if (!resting && !still && held.delete(id)) frame(f); }, 500);
    return id;
  };
  window.cancelAnimationFrame = id => (id < 0 ? void held.delete(id) : drop(id));
  let down = 0;
  addEventListener('pointerdown', () => { still = open; clearTimeout(down); down = setTimeout(wake, 700); }, { capture: true, passive: true });
  for (const t of ['pointerup', 'pointercancel', 'pointermove', 'touchmove', 'wheel', 'input', 'scroll', 'resize']) addEventListener(t, wake, { capture: true, passive: true });
  addEventListener('model-ready', () => { open = true; wake(); });
  const rest = yes => { resting = yes; wake(); };
  const loaded = () => { const l = document.querySelector('.stage .loading'); return !!document.querySelector('.stage') && !(l && l.textContent.startsWith('Loading')); };${TOUCHES}`;

/** The 3D and nothing else. The app says what it wants with Drakey.want(...), and the page's own controls do it. */
export const STAGE_SCRIPT = `(() => {${START}
  css(${JSON.stringify(STAGE_CSS)});
  const $ = s => document.querySelector(s), all = s => [...document.querySelectorAll(s)], on = e => !!e && e.classList.contains('on');
  let want = null, ready = false;
  const press = (e, to) => { if (e && on(e) !== to) e.click(); };
  // another model, or others beside it: the page goes there itself, without loading again
  const go = () => {
    ready = open = false; wake(); tell({ t: 'loading' });
    history.replaceState(null, '', '/model/' + want.slug + '?' + want.query);
    dispatchEvent(new PopStateEvent('popstate', { state: null }));
  };
  const size = q => { const p = new URLSearchParams(q); return p.get('s') + ' ' + p.get('h'); };
  const beside = () => (new URLSearchParams(location.search).get('a') || '').split(',').filter(Boolean).map(x => x.split('~').slice(0, 2).join('~')).sort().join();
  const same = () => location.pathname === '/model/' + want.slug && beside() === want.others.split(',').filter(Boolean).map(x => x.split('~').slice(0, 2).join('~')).sort().join();
  const apply = () => {
    if (!want || !ready) return;
    if (!same()) return go();
    document.documentElement.classList.toggle('rides', want.rides);
    press($('[data-unit="' + want.unit + '"]'), true);
    const was = location.search;
    if (want.size && 'n' in want.size) press($('.sizes .size[data-i="' + want.size.n + '"]'), true);
    else if (want.size) {
      const box = $('.custom input'), v = String(+(want.unit === 'in' ? want.size.cm / 2.54 : want.size.cm).toFixed(1));
      if (box && (box.value !== v || all('.sizes .size.on').length)) { box.value = v; box.dispatchEvent(new Event('input')); }
    }
    if (ready === 2 && size(was) !== size(location.search)) window.Drakey.fit();   // a bigger one can be out of the picture
    if (want.colour) press(all('.colour-section .primary .sw').find(b => b.dataset.c === want.colour), true);
    press($('.roombar [data-room="' + want.place + '"]'), true);
    for (const b of all('.props [data-prop]')) press(b, want.things.includes(b.dataset.prop));
    press($('.explode-btn'), want.apart);
    press($('.measure-btn'), want.measure && !want.apart);
    press($('.viewbar .lines-btn'), want.lines);
    press($('.light-btn'), want.dark);
  };
  addEventListener('model-ready', () => {
    const l = $('.stage .loading');
    if (l) return tell({ t: navigator.onLine ? 'failed' : 'offline' });
    ready = 1; tell({ t: 'ready' }); apply(); ready = 2;
    // a tap on the model does what it says it does, but a long press never selects or opens anything
    $('.stage').addEventListener('contextmenu', e => e.preventDefault());
  });
  // the site shows its list instead of a model it hasn't got
  setInterval(() => { if (!ready && document.readyState === 'complete' && $('#app').children.length && !$('.stage')) tell({ t: 'missing' }); }, 1500);
  window.Drakey = {
    rest, want: w => { want = w; wake(); apply(); },
    look: name => { wake(); const b = $('[data-view="' + name + '"]'); if (b) b.click(); },
    // the box has changed shape: fit the model to it again, once it's stopped
    fit: () => { const b = $('.pb-options'); if (ready && b) { b.click(); b.click(); } },
  };
  if (loaded()) dispatchEvent(new Event('model-ready'));   // it's been said already
})(); true;`;

const DESIGN_CSS = `
  .top,.site-foot,.trust-strip,.intro-bar,.ar-btn,.arhint,.panel>.back,.private-note,.plans-mini,.plans-dock,.earth-btn,.sv-btn,.photo-swap,.copy-link { display: none !important }
  html,body { overscroll-behavior: none }
  button { user-select: none; -webkit-user-select: none }
  .view.full .stage { height: calc(100dvh - 64px) !important }
  .view:not(.full) .stage { top: 0 !important }`;

/** A private design's own page, with its comments and changes. Its links to other pages open in the app. */
export const DESIGN_SCRIPT = `(() => {${START}
  css(${JSON.stringify(DESIGN_CSS)});
  window.Drakey = { rest };
  // (the example's own page of the shop can open first: that's not it yet)
  addEventListener('model-ready', () => location.pathname.startsWith('/concept/') && tell({ t: document.querySelector('.stage .loading') ? (navigator.onLine ? 'failed' : 'offline') : 'ready' }));
  // a button that's held a bit long is still pressed, like the rest of the app's. Android would select its words instead, and nothing would happen
  let slow = null;
  const button = e => (e.target.closest ? e.target.closest('button') : null);
  addEventListener('contextmenu', e => { slow = button(e); if (slow) e.preventDefault(); }, true);
  addEventListener('pointercancel', () => { slow = null; }, true);
  addEventListener('click', e => { if (e.isTrusted) slow = null; }, true);
  addEventListener('pointerup', e => { const b = slow; if (b && button(e) === b) setTimeout(() => { if (slow === b) { slow = null; b.click(); } }, 60); else slow = null; }, true);
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="/"]');
    if (!a) return;
    e.preventDefault(); e.stopImmediatePropagation();
    tell({ t: 'open', path: a.getAttribute('href') });
  }, true);
  if (loaded()) dispatchEvent(new Event('model-ready'));   // it's been said already
})(); true;`;

/** The example: a shop model set out as a design, on the same page. The page asks for the design and its comments as it would for a real one, and it's
 *  answered here, so nothing written on it leaves the phone. */
export const exampleScript = (design: { slug: string }, first: object[]) => `(() => {
  if (location.host !== '${HOST}' || window.fetch.example) return;
  const here = () => history.replaceState(null, '', '/concept/${design.slug}'), stage = document.querySelector('.stage'), l = document.querySelector('.stage .loading');
  // if the site's started, it's opening the shop's page: that has to finish before it can be sent to another
  const turn = () => setTimeout(() => { here(); dispatchEvent(new PopStateEvent('popstate', { state: null })); });
  if (!stage) here(); else if (l && l.textContent.startsWith('Loading')) addEventListener('model-ready', turn, { once: true }); else turn();
  const real = window.fetch.bind(window), KEY = 'example-comments';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } };
  const say = (body, status) => Promise.resolve(new Response(JSON.stringify(body), { status: status || 200, headers: { 'Content-Type': 'application/json' } }));
  window.fetch = (at, how) => {
    const url = new URL(typeof at === 'string' ? at : at.url, location.href), way = (how && how.method) || 'GET';
    if (url.pathname === '/c/${design.slug}.json') return say(${JSON.stringify(design)});
    if (!url.pathname.startsWith('/api/comments')) return url.pathname === '/api/code' ? say({ error: 'The example has no code of its own.' }, 400) : real(at, how);
    const all = read(), b = how && how.body ? JSON.parse(how.body) : {}, keep = x => localStorage.setItem(KEY, JSON.stringify(x));
    if (way === 'GET') return say({ comments: ${JSON.stringify(first)}.concat(all) });
    if (way === 'DELETE') { keep(all.filter(c => c.id !== b.id && c.parent !== b.id)); return say({ ok: true }); }
    if (b.report) return say({ reported: b.report }, 201);
    const text = String(b.text || '').trim();
    if (!text) return say({ error: 'Write something first.' }, 400);
    if (way === 'PATCH') { const c = all.find(x => x.id === b.id); if (!c) return say({ error: 'That comment has gone.' }, 404); c.text = text; c.edited = new Date().toISOString(); keep(all); return say({ comment: c }); }
    const c = { id: String(Date.now()), created: new Date().toISOString(), text, name: String(b.name || '').trim() || undefined, parent: b.parent, point: b.point, normal: b.normal, area: b.area, view: b.view };
    keep(all.concat(c));
    return say({ comment: c, secret: 'here' });
  };
  window.fetch.example = true;
  // its welcome is for the person a design was made for
  const greet = setInterval(() => {
    const words = document.querySelector('.ccard .ctext');
    if (!words) return;
    clearInterval(greet);
    words.textContent = 'This is an example, so you can see how it works. Nothing you write here is sent to us.';
  }, 100);
})();`;

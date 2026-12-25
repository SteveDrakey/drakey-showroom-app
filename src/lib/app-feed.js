// Made by scripts/site.mjs from the website's own code: change it there.
var isNew = (x, now = Date.now()) => x.new_in_shop || x.created && now / 1e3 - x.created < 2592e3;
var lead = (x, now) => isNew(x, now) ? 2 : x.coming_soon ? 1 : 0;
var galleryOrder = (items, now = Date.now()) => items.sort((a, b) => lead(b, now) - lead(a, now));
var priceValues = (it) => {
	const sizes = new Set(it.scales.map((s) => s.key)), colours = new Set(it.colours);
	return Object.entries(it.prices).filter(([k]) => {
		const [s, c] = k.split("|");
		return (!s || !sizes.size || sizes.has(s)) && (!c || !colours.size || colours.has(c));
	}).map(([, v]) => v);
};
var fromPrice = (it) => priceValues(it).length ? Math.min(...priceValues(it)) : null;
var sortedScales = (it) => [...it.scales].sort((a, b) => (a.cm ?? -1) - (b.cm ?? -1));
function listedCm(it, s) {
	if (s.cm != null) return s.cm;
	const [w, d, h] = it.model.size_mm;
	return (s.dim === "width" ? Math.max(w, d) : h) / 10;
}
var isFullColour = (it) => it.model.slots.length > 1 && (it.colours.length === 0 || it.colours.includes("Full Colour") || /full.?colou?r|multi.?colou?r|two-tone|in colour/i.test(it.title));
var groupKey = (x) => x.variants ? x.variants[0].slug : x.slug;
var imageUrl = (i) => /^https?:/.test(i.image) ? i.image : "/" + i.image;
function oneCardEach(list) {
	const seen = /* @__PURE__ */ new Set();
	return list.filter((i) => {
		const k = groupKey(i);
		if (seen.has(k)) return false;
		seen.add(k);
		return true;
	});
}
var plain = (s) => s.replace(/&(quot|amp|lt|gt|#39|#x27|nbsp);/g, (_, k) => ({
	quot: "\"",
	amp: "&",
	lt: "<",
	gt: ">",
	nbsp: " "
})[k] ?? "’");
var sizes = (i) => sortedScales(i).map((s, n) => ({
	key: s.key || String(s.ratio ?? n),
	ratio: s.ratio ?? null,
	cm: +listedCm(i, s).toFixed(1),
	dim: s.dim,
	days: s.made_days ?? i.made_days ?? null
}));
var start = (i) => {
	const off = (s) => Math.abs(s.cm - (i.default_cm || 30));
	return sizes(i).reduce((best, s) => best && off(best) <= off(s) ? best : s, null)?.key ?? null;
};
function lamps({ lamp, lamp_point, lamp_fairy, lamp_light, lamp_shell, size_mm: [, , h] }) {
	if (lamp_point) return [lamp_point];
	if (lamp_fairy?.length) {
		const up = [...lamp_fairy].sort((a, b) => a[1] - b[1]);
		return [
			1,
			3,
			5,
			7
		].map((n) => up[Math.floor(up.length * n / 8)]);
	}
	if (!lamp || lamp_shell) return [];
	return lamp.flatMap(([x, z]) => (lamp_light === "tealight" ? [.14] : [.2, .6]).map((k) => [
		x,
		+(h * k).toFixed(1),
		z
	])).slice(0, 4);
}
var lampNote = ({ lamp, lamp_note, lamp_fairy, lamp_ask, lamp_light }) => lamp_note ?? (!lamp ? null : lamp_fairy ? "Lights not included. Any string of LED fairy lights works, tucked in from behind." : lamp_ask ? "Light not included. Tell us if you need a hole for one." : lamp_light === "tealight" ? "Light not included. Any LED tea light works." : "Light not included. Any USB LED puck light works.");
function paint(i) {
	const slots = i.model.slots, made = slots.map((s) => s.default);
	const out = { "": made };
	for (const c of i.colours) out[c] = i.colourways?.[c] || (c === "Full Colour" || isFullColour(i) && !i.colours.includes("Full Colour") ? made : slots.map((s) => s.fixed || s.choices ? s.default : c));
	return out;
}
var abs = (u, site) => /^https?:/.test(u) ? u : new URL(u, site + "/").href;
function realHeight(i) {
	const s = sizes(i).find((s) => s.ratio && s.dim !== "width"), h = i.model.size_mm[2], said = i.real_height_m;
	const by = s && s.ratio * s.cm / 100 * h / (i.model.basis_mm ?? h);
	return said && by && Math.abs(by / said - 1) > .1 ? Math.round(by) : said ?? null;
}
var minutes = (t) => {
	const [, h = 0, m = 0] = /^(\d+)h (\d+)m$/.exec(t) || [];
	return +h * 60 + +m;
};
var cutPrints = (cuts) => Object.fromEntries((cuts || []).filter((c) => c.ratio && c.plates).map((c) => {
	const all = c.plates.reduce((t, p) => t + minutes(p.time), 0);
	return [c.ratio, {
		cm: c.cm,
		pieces: c.pieces,
		nozzle: c.nozzle,
		time: `${Math.floor(all / 60)}h ${String(all % 60).padStart(2, "0")}m`,
		grams: Math.round(c.plates.reduce((t, p) => t + p.grams, 0) * 10) / 10
	}];
}));
function feedItem(i, site, card = false, cuts = null) {
	return {
		slug: i.slug,
		name: i.name,
		category: i.category,
		url: i.url,
		card,
		image: abs(imageUrl(i), site),
		photos: (i.photos || []).map((p) => ({
			u: abs(p.u, site),
			w: p.w,
			h: p.h
		})),
		created: i.created ?? null,
		isNew: !!i.new_in_shop,
		soon: !!i.coming_soon,
		favourites: i.favourites ?? 0,
		from: i.new_in_shop || i.coming_soon ? null : fromPrice(i),
		prices: i.prices,
		colours: i.colours,
		fullColour: isFullColour(i),
		sizes: sizes(i),
		start: start(i),
		description: plain(i.description || ""),
		place: i.place ?? null,
		geo: i.geo ? {
			lat: i.geo.lat,
			lng: i.geo.lng,
			north: i.geo.north ?? null,
			ground: i.geo.ground_m ?? 0,
			area: !!i.geo.area
		} : null,
		sizeWord: i.size_word ?? null,
		realHeight: realHeight(i),
		rating: i.rating ?? null,
		reviews: (i.reviews || []).slice(0, 6),
		variants: i.variants ?? null,
		tags: i.tags || [],
		model: {
			file: i.model.file,
			size: i.model.size_mm,
			basis: i.model.basis_mm ?? null,
			turn: i.model.yaw ?? 0,
			crease: i.model.crease_deg ?? 32,
			mount: i.model.mount ?? null,
			keepsFront: !!i.model.no_turn,
			room: i.room ?? null,
			basisTo: i.model.basis_to ?? null,
			lamps: lamps(i.model),
			glows: !!i.model.lamp,
			lampNote: lampNote(i.model),
			pieces: (i.model.parts ?? []).map((p) => p.offset)
		},
		print: i.print || cuts?.some((c) => c.plates && c.ratio) ? {
			...i.print,
			...cutPrints(cuts)
		} : null,
		guide: !!i.guide,
		drawing: !!i.plans_card,
		...cuts && { cuts: cuts.map(({ nozzle, ...c }) => ({
			...c,
			u: abs(c.u, site),
			...c.plates && { plates: c.plates.map((p) => ({
				...p,
				u: abs(p.u, site)
			})) }
		})) },
		paint: paint(i)
	};
}
function appFeed(catalog, site, cuts, trending) {
	const items = galleryOrder([...catalog.items]);
	const cards = new Set(oneCardEach(items).map((i) => i.slug));
	return {
		version: 3,
		made: Date.now(),
		shop: catalog.shop,
		palette: Object.fromEntries(Object.entries(catalog.palette).map(([k, v]) => [k, {
			hex: v.hex,
			finish: v.finish
		}])),
		joint: cuts && {
			...cuts.joint,
			u: abs(cuts.joint.u, site)
		},
		trending: (trending?.slugs ?? []).filter((s) => cards.has(s)),
		items: items.map((i) => feedItem(i, site, cards.has(i.slug), cuts?.models[i.slug]))
	};
}
export { appFeed, feedItem };

// Draws ../floorplan.svg from OpenStreetMap: building footprints, roads (with names on the major ones), paths, parking and green space.
// Data © OpenStreetMap contributors (ODbL 1.0), https://www.openstreetmap.org/copyright
//
//   node goals/world/energy/tools/floorplan.mjs              fetches the area from the OSM API, then writes the file
//   node goals/world/energy/tools/floorplan.mjs map.json     uses a saved copy of that answer instead
//
// The viewBox is in scene units, as tech-square-map.js projects them (origin 33.77688° N, 84.3912° W, 4 m a unit, +X east, +Z south),
// so the shared panel (../../panels.js) puts the hotspot pins on it with no conversion.
import { readFile, writeFile } from 'node:fs/promises';
import { landmarks, deckBounds } from '../tech-square-map.js';

const LAT0 = 33.77688, LON0 = -84.3912, UNIT = 4;
const MX = 111320 * Math.cos(LAT0 * Math.PI / 180), MZ = 110574;
const VIEW = [-126, -81, 255, 158], [VX, VZ, VW, VH] = VIEW;
const project = (lat, lon) => [(lon - LON0) * MX / UNIT, -(lat - LAT0) * MZ / UNIT];
const unproject = (x, z) => [LAT0 - z * UNIT / MZ, LON0 + x * UNIT / MX];

async function osm() {
  if (process.argv[2]) return JSON.parse(await readFile(process.argv[2], 'utf8'));
  const pad = 12, [s, w] = unproject(VX - pad, VZ + VH + pad), [n, e] = unproject(VX + VW + pad, VZ - pad);
  const url = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${[w, s, e, n].map((v) => v.toFixed(5)).join(',')}`;
  const r = await fetch(url, { headers: { 'User-Agent': 'goals-world-floorplan/1.0' } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

const data = await osm();
const nodes = new Map(), ways = new Map(), relations = [];
for (const e of data.elements) {
  if (e.type === 'node') nodes.set(e.id, project(e.lat, e.lon));
  else if (e.type === 'way') ways.set(e.id, e);
  else relations.push(e);
}
const pts = (w) => w.nodes.map((id) => nodes.get(id)).filter(Boolean);
const closed = (w) => w.nodes.length > 3 && w.nodes[0] === w.nodes.at(-1);

// ---- Geometry helpers
function simplify(p, tol) { // Douglas-Peucker
  if (p.length < 3) return p;
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1;
  const go = (a, b) => { let d = tol, n = -1; const dx = p[b][0] - p[a][0], dz = p[b][1] - p[a][1], l = Math.hypot(dx, dz);
    for (let i = a + 1; i < b; i++) { const e = l ? Math.abs((p[i][0] - p[a][0]) * dz - (p[i][1] - p[a][1]) * dx) / l : Math.hypot(p[i][0] - p[a][0], p[i][1] - p[a][1]); if (e > d) { d = e; n = i; } }
    if (n > 0) { keep[n] = 1; go(a, n); go(n, b); } };
  go(0, p.length - 1); return p.filter((_, i) => keep[i]);
}
const f = (n) => { const s = (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, ''); return s === '-0' ? '0' : s; };
function d(p, ring) { // absolute first point, then relative steps
  let s = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 1; i < p.length; i++) s += `l${f(p[i][0] - p[i - 1][0])} ${f(p[i][1] - p[i - 1][1])}`;
  return (ring ? s + 'z' : s).replace(/ -/g, '-');
}
const M = 20, near = (p) => p.some(([x, z]) => x > VX - M && x < VX + VW + M && z > VZ - M && z < VZ + VH + M);
const length = (p) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
function clip(p, inset) { // the longest run of a line inside the view, less an inset
  const x0 = VX + inset, x1 = VX + VW - inset, z0 = VZ + inset, z1 = VZ + VH - inset, inside = ([x, z]) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  let best = [], run = [];
  for (const q of p) { if (inside(q)) run.push(q); else { if (length(run) > length(best)) best = run; run = []; } }
  return length(run) > length(best) ? run : best;
}
function joinRings(memberWays) { // multipolygon members into closed rings
  const lines = memberWays.map((w) => [...w.nodes]), rings = [];
  while (lines.length) {
    let r = lines.shift();
    for (let grew = true; grew && r[0] !== r.at(-1);) {
      grew = false;
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (l[0] === r.at(-1)) r = r.concat(l.slice(1)); else if (l.at(-1) === r.at(-1)) r = r.concat(l.slice(0, -1).reverse());
        else if (l.at(-1) === r[0]) r = l.concat(r.slice(1)); else if (l[0] === r[0]) r = l.slice(1).reverse().concat(r); else continue;
        lines.splice(i, 1); grew = true; break;
      }
    }
    if (r[0] === r.at(-1) && r.every((id) => nodes.has(id))) rings.push(r.map((id) => nodes.get(id)));
  }
  return rings;
}

// ---- Areas: every closed way or multipolygon, with its tags
const areas = [], inRelation = new Set();
for (const r of relations) {
  if (r.tags?.type !== 'multipolygon') continue;
  const ring = (role) => joinRings(r.members.filter((m) => m.type === 'way' && m.role === role && ways.has(m.ref)).map((m) => ways.get(m.ref)));
  const outer = ring('outer'); if (!outer.length) continue;
  r.members.forEach((m) => m.type === 'way' && inRelation.add(m.ref));
  areas.push({ id: r.id, tags: r.tags, rings: [...outer, ...ring('inner')] });
}
for (const w of ways.values()) if (closed(w) && w.tags && !(inRelation.has(w.id) && !w.tags.building)) areas.push({ id: w.id, tags: w.tags, rings: [pts(w)] });
const area = (a) => a.rings.reduce((s, p) => s + Math.abs(p.slice(1).reduce((t, q, i) => t + p[i][0] * q[1] - q[0] * p[i][1], 0)) / 2, 0);
const shape = (a, tol = .12) => a.rings.filter(near).map((p) => d(simplify(p, tol).slice(0, -1), true)).join('');

const GREEN = /^(grass|recreation_ground|park|garden|pitch|meadow|village_green|track|sports_centre|shrubbery|scrub|wood)$/;
const green = areas.filter((a) => GREEN.test(a.tags.landuse || a.tags.leisure || a.tags.natural || '') && !a.tags.building);
const water = areas.filter((a) => a.tags.natural === 'water' || a.tags.leisure === 'swimming_pool');
const lots = areas.filter((a) => a.tags.amenity === 'parking' && !a.tags.building && a.tags.parking !== 'underground');
const plazas = areas.filter((a) => (a.tags.highway === 'pedestrian' || a.tags.place === 'square') && a.tags.area === 'yes');

// Buildings, by what the scene shows: brick, glass, or a parking deck
const family = new Map(landmarks.map(([id, , , kind]) => [id, kind]));
const buildings = areas.filter((a) => a.tags.building && a.tags.building !== 'roof' && a.rings.some(near) && area(a) > .5);
const kind = (a) => family.get(a.id) || (a.tags.building === 'parking' || a.tags.amenity === 'parking' ? 'deck' : /^(university|dormitory|house|residential)$/.test(a.tags.building) || a.tags.amenity === 'social_centre' ? 'brick' : 'glass');
const deck = buildings.find((a) => a.tags.name === 'Centergy Parking Deck');

// ---- Roads
const CLASS = { motorway: 5.2, motorway_link: 2, trunk: 4, primary: 3.8, secondary: 3.6, tertiary: 3.1, unclassified: 2.7, residential: 2.4, living_street: 2, service: 1.3 };
const roads = [...ways.values()].filter((w) => CLASS[w.tags?.highway] && w.tags.area !== 'yes' && near(pts(w)));
const paths = [...ways.values()].filter((w) => /^(footway|path|pedestrian|cycleway|steps)$/.test(w.tags?.highway) && w.tags.area !== 'yes' && !closed(w) && near(pts(w)));
const order = ['service', 'living_street', 'residential', 'unclassified', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway_link', 'motorway'];
const byClass = (list) => order.map((c) => [c, list.filter((w) => w.tags.highway === c)]).filter(([, l]) => l.length);
const line = (w, tol = .15) => d(simplify(pts(w), tol));

// Names for the major roads: each named road's ways chained end to end, labeled along its longest run in view
const short = (n) => n.replace(/\bNorth(west|east)\b/, (m, s) => 'N' + s[0].toUpperCase()).replace(/\bStreet\b/, 'St').replace(/\bDrive\b/, 'Dr').replace(/\bPlace\b/, 'Pl').replace(/\bAvenue\b/, 'Ave');
const MAJOR = /^(motorway|trunk|primary|secondary|tertiary|unclassified)$/;
const named = new Map();
for (const w of roads) {
  if (!MAJOR.test(w.tags.highway)) continue;
  const label = w.tags.highway === 'motorway' ? 'I-75/85 Downtown Connector' : w.tags.name && short(w.tags.name);
  if (label) (named.get(label) || named.set(label, []).get(label)).push(w);
}
function chains(list) {
  const lines = list.map((w) => [...w.nodes]), out = [];
  while (lines.length) {
    let c = lines.shift();
    for (let grew = true; grew;) { grew = false;
      for (let i = 0; i < lines.length; i++) { const l = lines[i];
        if (l[0] === c.at(-1)) c = c.concat(l.slice(1)); else if (l.at(-1) === c[0]) c = l.concat(c.slice(1)); else continue;
        lines.splice(i, 1); grew = true; break; } }
    out.push(c.map((id) => nodes.get(id)).filter(Boolean));
  }
  return out;
}
// A label sits on the longest stretch of its road clear of cross streets and of the district names
const DISTRICTS = [['GEORGIA TECH', -62, -60], ['TECH SQUARE', 73, 38], ['MIDTOWN', 111, 52]];
const segDist = ([x, z], a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0; return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
function clearRun(p, text) {
  const others = roads.filter((w) => w.tags.highway !== 'service' && !named.get(text).includes(w)).map((w) => [pts(w), CLASS[w.tags.highway] / 2 + 1.6]);
  const boxes = DISTRICTS.map(([t, x, z]) => [x - t.length * 1.9, z - 5, x + t.length * 1.9, z + 2]);
  const blocked = (q) => others.some(([o, r]) => o.some((a, i) => i && segDist(q, o[i - 1], a) < r)) || boxes.some(([x0, z0, x1, z1]) => q[0] > x0 && q[0] < x1 && q[1] > z0 && q[1] < z1);
  let best = [], run = [];
  for (let i = 1; i < p.length; i++) {
    const [a, b] = [p[i - 1], p[i]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) { const q = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n];
      if (blocked(q)) { if (length(run) > length(best)) best = run; run = []; } else run.push(q); }
  }
  return length(run) > length(best) ? run : best;
}
const SIZE = 4, labels = [];
for (const [text, list] of named) {
  let p = chains(list).map((c) => clip(c, 5)).sort((a, b) => length(b) - length(a))[0];
  const need = text.length * SIZE * .58 + 2;
  if (!p || length(p) < need) continue;
  const clear = clearRun(p, text), mid = clear.length ? clear[clear.length >> 1] : null;
  p = simplify(p, 1.4);
  const [a, b] = [p[0], p.at(-1)], dx = b[0] - a[0], dz = b[1] - a[1];
  if (Math.abs(dx) >= Math.abs(dz) ? dx < 0 : dz > 0) p.reverse(); // reads left to right, or up the page
  // Centered on the clear stretch, along the whole road so no letter runs past the path's end
  let at = length(p) / 2;
  if (mid) { let best = Infinity, run = 0;
    for (let i = 1; i < p.length; i++) { const [a, b] = [p[i - 1], p[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), t = l ? Math.max(0, Math.min(1, ((mid[0] - a[0]) * (b[0] - a[0]) + (mid[1] - a[1]) * (b[1] - a[1])) / l / l)) : 0, e = Math.hypot(mid[0] - a[0] - t * (b[0] - a[0]), mid[1] - a[1] - t * (b[1] - a[1]));
      if (e < best) { best = e; at = run + t * l; } run += l; } }
  at = Math.max(need / 2, Math.min(length(p) - need / 2, at));
  labels.push({ id: 'road-' + text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, ''), text, d: d(p), at });
}

// ---- The sheet
const lines = [];
const g = (attrs, body) => lines.push(`<g ${attrs}>${body}</g>`);
lines.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW.join(' ')}" font-family="ui-sans-serif, system-ui, sans-serif" role="img" aria-label="Tech Square, the Georgia Tech campus to its west across I-75/85, and Midtown to its east">`);
lines.push('<title>Clean Energy floorplan: Tech Square, Atlanta</title>');
lines.push('<!-- A plan from above, in scene units of 4 m: east is right and south is down. Made by tools/floorplan.mjs from © OpenStreetMap contributors (ODbL 1.0). -->');
lines.push(`<defs><clipPath id="sheet"><rect x="${VX}" y="${VZ}" width="${VW}" height="${VH}" rx="4"/></clipPath>${labels.map((l) => `<path id="${l.id}" d="${l.d}"/>`).join('')}</defs>`);
lines.push(`<rect x="${VX}" y="${VZ}" width="${VW}" height="${VH}" rx="4" fill="#1f3236"/>`);
lines.push('<g clip-path="url(#sheet)">');
g('fill="#2b4a37"', `<path d="${green.map((a) => shape(a, .2)).join('')}" fill-rule="evenodd"/>`);
g('fill="#2a3a3e" stroke="#3a4c51" stroke-width=".25"', `<path d="${lots.map((a) => shape(a, .2)).join('')}" fill-rule="evenodd"/>`);
g('fill="#2e4144"', `<path d="${plazas.map((a) => shape(a, .2)).join('')}" fill-rule="evenodd"/>`);
g('fill="#3f8fb5"', `<path d="${water.map((a) => shape(a, .2)).join('')}"/>`);
// Roads: a dark casing under each class, then its pavement, so crossings merge and the streets read apart from the buildings
const classes = byClass(roads);
g('fill="none" stroke-linecap="round" stroke-linejoin="round"', classes.map(([c, l]) => `<path stroke="#0f1a1d" stroke-width="${f(CLASS[c] + .9)}" d="${l.map((w) => line(w)).join('')}"/>`).join('')
  + classes.map(([c, l]) => `<path stroke="${c.startsWith('motorway') ? '#c2ab6f' : c === 'service' ? '#5f7075' : /^(residential|living_street)$/.test(c) ? '#8a989c' : '#a9b4b6'}" stroke-width="${f(CLASS[c])}" d="${l.map((w) => line(w)).join('')}"/>`).join('')
  + `<path stroke="#f1e6c4" stroke-width=".22" stroke-dasharray="2 2.4" d="${(classes.find(([c]) => c === 'motorway')?.[1] || []).map((w) => line(w)).join('')}"/>`);
g('fill="none" stroke="#b9cbc6" stroke-opacity=".5" stroke-width=".35" stroke-dasharray="1 .8" stroke-linecap="round"', `<path d="${paths.map((w) => line(w, .2)).join('')}"/>`);
// Buildings: footprints with a lighter edge, in the scene's facade colors
const FILL = { brick: '#9c6e62', glass: '#5d87a0', deck: '#7c8a8e' };
for (const k of ['brick', 'glass', 'deck']) g(`fill="${FILL[k]}" stroke="#e3ecef" stroke-opacity=".55" stroke-width=".3" stroke-linejoin="round"`, `<path d="${buildings.filter((a) => a !== deck && kind(a) === k).map((a) => shape(a)).join('')}" fill-rule="evenodd"/>`);
// The solar deck, where the battery couriers work
const deckShape = deck ? shape(deck) : `M${deckBounds[0]} ${deckBounds[1]}H${deckBounds[2]}V${deckBounds[3]}H${deckBounds[0]}z`;
lines.push(`<path d="${deckShape}" fill="#477286" stroke="#efd19b" stroke-width=".8" stroke-linejoin="round"/>`);
lines.push('</g>');
// Road names, on a halo so they stay legible over the pavement
g(`font-size="${SIZE}" font-weight="600" letter-spacing=".15" fill="#f4f7f6" stroke="#0f1a1d" stroke-width=".9" stroke-linejoin="round" paint-order="stroke"`,
  labels.map((l) => `<text dy="${f(SIZE * .35)}"><textPath href="#${l.id}" startOffset="${f(l.at)}" text-anchor="middle">${l.text}</textPath></text>`).join(''));
// Districts and the deck
g('font-size="4.6" font-weight="700" letter-spacing="1.2" fill="#dde9d8" fill-opacity=".8" text-anchor="middle" stroke="#1f3236" stroke-width="1" stroke-linejoin="round" paint-order="stroke"',
  DISTRICTS.map(([t, x, z]) => `<text x="${x}" y="${z}">${t}</text>`).join(''));
g('font-size="3" font-weight="600" fill="#efd19b" stroke="#1f3236" stroke-width=".8" stroke-linejoin="round" paint-order="stroke"', `<text x="${f(deckBounds[2] + 1.5)}" y="${f((deckBounds[1] + deckBounds[3]) / 2 + 1)}">Solar deck</text>`);
// North arrow and a 100 m bar (25 units)
const nx = VX + VW - 10, nz = VZ + 11, bx = VX + 7, bz = VZ + VH - 7;
g('fill="none" stroke="#c9d6d9" stroke-width=".6"', `<circle cx="${nx}" cy="${nz}" r="5.5"/><path d="M${bx} ${bz - 2}v2h25v-2M${bx + 12.5} ${bz}v-1.4"/>`);
g('fill="#c9d6d9" font-size="3.2"', `<path d="M${nx} ${nz - 5}l2.2 7.4-2.2-1.8-2.2 1.8z"/><text x="${nx}" y="${nz - 7}" text-anchor="middle">N</text><text x="${bx + 28.5}" y="${bz + .2}">100 m</text>`);
lines.push(`<text x="${VX + VW - 3}" y="${VZ + VH - 3}" text-anchor="end" font-size="2.6" fill="#c9d6d9" fill-opacity=".75">© OpenStreetMap contributors</text>`);
lines.push('</svg>\n');

const out = new URL('../floorplan.svg', import.meta.url);
await writeFile(out, lines.join('\n'));
console.log(`Wrote ${out.pathname}: ${buildings.length} buildings, ${roads.length} road ways, ${paths.length} paths, labels: ${labels.map((l) => l.text).join(', ')}`);

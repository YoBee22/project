// A world's floorplan.svg drawn from OpenStreetMap: building footprints (campus buildings in brick, parking decks in concrete,
// the rest in glass), roads by class with the major ones named along them, paths, parking, green space and water.
// Data © OpenStreetMap contributors (ODbL 1.0), https://www.openstreetmap.org/copyright
//
// Used by worlds-plugin's goals/economy/floorplan.mjs (energy/tools/floorplan.mjs is the same drawing, written for that scene alone),
// each world giving its own place and size:
//   const data = await osm(box, unproject)   the map data for box [x, z, width, depth] (fetched in tiles, merged), or
//                                            JSON.parse of a saved answer
//   drawPlan(data, options)                  the SVG's text
// options:
//   project(lat, lon)  -> [x, z] in the world's units (east across, south down), so the panel (panels.js) pins hotspots with no conversion
//   view               [x, z, width, depth], the viewBox
//   unit               meters in a unit (4 for energy, 1 for economy): widths and sizes below are in meters
//   title, label       the SVG's <title> and aria-label;  made: which script made it, for its comment
//   rx                 the sheet's corner radius (meters)
//   text               road names' size;  districtText: [[name, x, z]] and its size
//   family             Map of OSM id to "brick", "glass" or "deck", for buildings the scene draws its own way
//   campus             true: what's inside a university's grounds is campus (brick), and houses aren't
//   highlight          { name, label, at: [x, z], anchor } a building outlined in gold, and its label
//   mask               { x, z, r } darker outside this circle, around the scene's own place
//   bar                the scale bar's length in meters
//   credit: false      no © OpenStreetMap contributors line on the sheet (the SVG's comment still credits it)
//   tol                outlines simplified this many times the default tolerance (1)
//   sidewalks: false   leaves out footways mapped as sidewalks and crossings;  minPath: shorter paths left out (meters)
//   lanes: false       leaves out parking aisles, drive-throughs and service roads under 30 m
//   blocks             which road classes a name keeps clear of (all but service roads unless given)
import { readFile } from 'node:fs/promises';

/** The map data for a box: one answer from the OSM API (a saved file), or the box's tiles fetched and merged */
export async function osm(box, unproject, { file, tiles = 1, pad = 40 } = {}) {
  if (file) return JSON.parse(await readFile(file, 'utf8'));
  const [x, z, w, h] = box, seen = new Map();
  for (let i = 0; i < tiles; i++) for (let k = 0; k < tiles; k++) {
    const x0 = x + w * i / tiles - pad, x1 = x + w * (i + 1) / tiles + pad, z0 = z + h * k / tiles - pad, z1 = z + h * (k + 1) / tiles + pad;
    const [s, wl] = unproject(x0, z1), [n, e] = unproject(x1, z0);
    const url = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${[wl, s, e, n].map((v) => v.toFixed(5)).join(',')}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'goals-world-floorplan/1.0' } });
    if (!r.ok) throw new Error(`${r.status} ${url}: ${(await r.text()).slice(0, 200)}`);
    for (const el of (await r.json()).elements) seen.set(el.type + el.id, el);
  }
  return { elements: [...seen.values()] };
}

export function drawPlan(data, o) {
  const U = o.unit || 1, m = (v) => v / U; // meters to units
  const [VX, VZ, VW, VH] = o.view;
  const nodes = new Map(), ways = new Map(), relations = [];
  for (const e of data.elements) {
    if (e.type === 'node') nodes.set(e.id, o.project(e.lat, e.lon));
    else if (e.type === 'way') ways.set(e.id, e);
    else relations.push(e);
  }
  const pts = (w) => w.nodes.map((id) => nodes.get(id)).filter(Boolean);
  const closed = (w) => w.nodes.length > 3 && w.nodes[0] === w.nodes.at(-1);

  // ---- Geometry
  function simplify(p, tol) { // Douglas-Peucker
    if (p.length < 3) return p;
    const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1;
    const go = (a, b) => { let d = tol, n = -1; const dx = p[b][0] - p[a][0], dz = p[b][1] - p[a][1], l = Math.hypot(dx, dz);
      for (let i = a + 1; i < b; i++) { const e = l ? Math.abs((p[i][0] - p[a][0]) * dz - (p[i][1] - p[a][1]) * dx) / l : Math.hypot(p[i][0] - p[a][0], p[i][1] - p[a][1]); if (e > d) { d = e; n = i; } }
      if (n > 0) { keep[n] = 1; go(a, n); go(n, b); } };
    go(0, p.length - 1); return p.filter((_, i) => keep[i]);
  }
  const DEC = U >= 2 ? 10 : 1, f = (n) => { const s = String(Math.round(n * DEC) / DEC); return s === '-0' ? '0' : s; };
  function d(p, ring) { // absolute first point, then relative steps
    let s = `M${f(p[0][0])} ${f(p[0][1])}`;
    for (let i = 1; i < p.length; i++) s += `l${f(p[i][0] - p[i - 1][0])} ${f(p[i][1] - p[i - 1][1])}`;
    return (ring ? s + 'z' : s).replace(/ -/g, '-');
  }
  const M = m(80), near = (p) => p.some(([x, z]) => x > VX - M && x < VX + VW + M && z > VZ - M && z < VZ + VH + M);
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
  const inside = ([x, z], ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };

  // ---- Areas: every closed way or multipolygon, with its tags
  const areas = [], inRelation = new Set();
  for (const r of relations) {
    if (r.tags?.type !== 'multipolygon') continue;
    const ring = (role) => joinRings(r.members.filter((mm) => mm.type === 'way' && mm.role === role && ways.has(mm.ref)).map((mm) => ways.get(mm.ref)));
    const outer = ring('outer'); if (!outer.length) continue;
    r.members.forEach((mm) => mm.type === 'way' && inRelation.add(mm.ref));
    areas.push({ id: r.id, tags: r.tags, rings: [...outer, ...ring('inner')], outer: outer.length });
  }
  for (const w of ways.values()) if (closed(w) && w.tags && !(inRelation.has(w.id) && !w.tags.building)) areas.push({ id: w.id, tags: w.tags, rings: [pts(w)], outer: 1 });
  const area = (a) => a.rings.reduce((s, p) => s + Math.abs(p.slice(1).reduce((t, q, i) => t + p[i][0] * q[1] - q[0] * p[i][1], 0)) / 2, 0);
  const T = o.tol || 1; // how far a simplified outline may stray, as a share of the defaults below
  const shape = (a, tol = m(.5)) => a.rings.filter(near).map((p) => d(simplify(p, tol * T).slice(0, -1), true)).join('');

  const GREEN = /^(grass|recreation_ground|park|garden|pitch|meadow|village_green|track|sports_centre|shrubbery|scrub|wood|forest|cemetery|golf_course)$/;
  const green = areas.filter((a) => GREEN.test(a.tags.landuse || a.tags.leisure || a.tags.natural || '') && !a.tags.building && a.rings.some(near));
  const water = areas.filter((a) => (a.tags.natural === 'water' || a.tags.leisure === 'swimming_pool') && a.rings.some(near));
  const lots = areas.filter((a) => a.tags.amenity === 'parking' && !a.tags.building && a.tags.parking !== 'underground' && a.rings.some(near));
  const plazas = areas.filter((a) => (a.tags.highway === 'pedestrian' || a.tags.place === 'square') && a.tags.area === 'yes' && a.rings.some(near));

  // Buildings, by what the scene shows: brick (the campus), glass, or a parking deck
  const family = o.family || new Map();
  const grounds = o.campus ? areas.filter((a) => a.tags.amenity === 'university' || a.tags.amenity === 'college').flatMap((a) => a.rings.slice(0, a.outer)) : [];
  const buildings = areas.filter((a) => a.tags.building && a.tags.building !== 'roof' && a.rings.some(near) && area(a) > m(m(8)));
  const middle = (a) => { const p = a.rings[0]; return p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0]); };
  const deckTag = (a) => a.tags.building === 'parking' || a.tags.amenity === 'parking';
  const kind = (a) => family.get(a.id) || (deckTag(a) ? 'deck'
    : o.campus ? (/^(university|dormitory|college)$/.test(a.tags.building) || /^(social_centre|social_center|university)$/.test(a.tags.amenity) || grounds.some((r) => inside(middle(a), r)) ? 'brick' : 'glass')
    : /^(university|dormitory|house|residential)$/.test(a.tags.building) || a.tags.amenity === 'social_centre' ? 'brick' : 'glass');
  const lit = o.highlight && buildings.find((a) => a.tags.name === o.highlight.name);

  // ---- Roads (widths in meters)
  const CLASS = { motorway: 20.8, motorway_link: 8, trunk: 16, trunk_link: 7, primary: 15.2, primary_link: 6, secondary: 14.4, secondary_link: 6, tertiary: 12.4, tertiary_link: 5, unclassified: 10.8, residential: 9.6, living_street: 8, service: 5.2 };
  const W = (c) => m(CLASS[c] * (o.roadScale || 1));
  const roads = [...ways.values()].filter((w) => CLASS[w.tags?.highway] && w.tags.area !== 'yes' && near(pts(w))
    && !(o.lanes === false && w.tags.highway === 'service' && (/^(parking_aisle|drive-through)$/.test(w.tags.service) || length(pts(w)) < m(30))));
  const paths = [...ways.values()].filter((w) => /^(footway|path|pedestrian|cycleway|steps)$/.test(w.tags?.highway) && w.tags.area !== 'yes' && !closed(w) && near(pts(w))
    && !(o.sidewalks === false && /^(sidewalk|crossing)$/.test(w.tags.footway)) && length(pts(w)) >= m(o.minPath || 0));
  const order = ['service', 'living_street', 'residential', 'unclassified', 'tertiary_link', 'tertiary', 'secondary_link', 'secondary', 'primary_link', 'primary', 'trunk_link', 'trunk', 'motorway_link', 'motorway'];
  const byClass = (list) => order.map((c) => [c, list.filter((w) => w.tags.highway === c)]).filter(([, l]) => l.length);
  const line = (w, tol = m(.6)) => d(simplify(pts(w), tol * T));
  const highway = (c) => /^(motorway|trunk)/.test(c);

  // Names for the major roads: each named road's ways chained end to end, labeled along its longest clear run in view
  const short = (n) => n.replace(/\b(North|South)(west|east)\b/, (x, a, s) => a[0] + s[0].toUpperCase()).replace(/\bStreet\b/, 'St').replace(/\bDrive\b/, 'Dr').replace(/\bPlace\b/, 'Pl').replace(/\bAvenue\b/, 'Ave').replace(/\bBoulevard\b/, 'Blvd').replace(/\bParkway\b/, 'Pkwy').replace(/\bRoad\b/, 'Rd');
  const MAJOR = o.major || /^(motorway|trunk|primary|secondary|tertiary|unclassified)$/;
  const named = new Map();
  for (const w of roads) {
    if (!MAJOR.test(w.tags.highway)) continue;
    const label = w.tags.highway === 'motorway' && /I 75;I 85/.test(w.tags.ref || '') ? 'I-75/85 Downtown Connector' : w.tags.highway === 'motorway' && w.tags.ref ? w.tags.ref.replace(/I (\d+)/g, 'I-$1').replace(/;/g, '/') : w.tags.name && short(w.tags.name);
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
      // A divided road's two one-way halves can chain into a line that runs out and back: split it where it turns back
      const q = c.map((id) => nodes.get(id)).filter(Boolean);
      let from = 0;
      for (let i = 1; i < q.length - 1; i++) {
        const ax = q[i][0] - q[i - 1][0], az = q[i][1] - q[i - 1][1], bx = q[i + 1][0] - q[i][0], bz = q[i + 1][1] - q[i][1];
        if (ax * bx + az * bz < -.5 * Math.hypot(ax, az) * Math.hypot(bx, bz)) { out.push(q.slice(from, i + 1)); from = i; } // over 120°
      }
      out.push(q.slice(from));
    }
    return out;
  }
  const SIZE = m(o.text || 16), DS = m(o.districtSize || 18.4), DISTRICTS = o.districts || [];
  const segDist = ([x, z], a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0; return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
  const boxes = DISTRICTS.map(([t, x, z]) => [x - t.length * DS * .41, z - DS * 1.1, x + t.length * DS * .41, z + DS * .45]);
  if (o.highlight?.at) { const [x, z] = o.highlight.at, w = o.highlight.label.length * m(12) * .6; boxes.push(o.highlight.anchor === 'end' ? [x - w, z - m(12), x, z + m(4)] : [x, z - m(12), x + w, z + m(4)]); }
  const placed = []; // the labels so far, as lines a label keeps clear of
  // Roads are grouped by cell so a crossing is found quickly over a large map
  const CELL = m(60), grid = new Map(), cellKey = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  for (const w of roads) { if (!(o.blocks || /^(?!service)/).test(w.tags.highway)) continue; const p = pts(w), r = W(w.tags.highway) / 2 + m(6.4);
    for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], seg = [a, b, r, w];
      for (let x = Math.floor(Math.min(a[0], b[0]) / CELL) - 1; x <= Math.floor(Math.max(a[0], b[0]) / CELL) + 1; x++) for (let z = Math.floor(Math.min(a[1], b[1]) / CELL) - 1; z <= Math.floor(Math.max(a[1], b[1]) / CELL) + 1; z++) { const k = x + ',' + z; (grid.get(k) || grid.set(k, []).get(k)).push(seg); } } }
  function clearRun(p, text) {
    const own = new Set(named.get(text));
    const blocked = (q) => (grid.get(cellKey(q[0], q[1])) || []).some(([a, b, r, w]) => !own.has(w) && segDist(q, a, b) < r)
      || boxes.some(([x0, z0, x1, z1]) => q[0] > x0 && q[0] < x1 && q[1] > z0 && q[1] < z1)
      || placed.some(([a, b]) => segDist(q, a, b) < SIZE * 1.6);
    let best = [], run = [];
    const step = SIZE / 3;
    for (let i = 1; i < p.length; i++) {
      const [a, b] = [p[i - 1], p[i]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) { const q = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n];
        if (blocked(q)) { if (length(run) > length(best)) best = run; run = []; } else run.push(q); }
    }
    return length(run) > length(best) ? run : best;
  }
  const labels = [], rank = (list) => Math.max(...list.map((w) => order.indexOf(w.tags.highway)));
  for (const [text, list] of [...named].sort((a, b) => rank(b[1]) - rank(a[1]))) { // the biggest roads first
    const need = text.length * SIZE * .58 + SIZE / 2;
    for (const c of chains(list).map((cc) => clip(cc, SIZE * 1.25)).filter((cc) => length(cc) >= need).sort((a, b) => length(b) - length(a)).slice(0, o.perRoad || 1)) {
      const clear = clearRun(c, text);
      if (length(clear) < need && !o.anyRun) continue;
      if (length(clear) < need && labels.some((l) => l.text === text)) continue;
      const mid = clear.length ? clear[clear.length >> 1] : null;
      let p = simplify(c, SIZE * .35);
      const [a, b] = [p[0], p.at(-1)], dx = b[0] - a[0], dz = b[1] - a[1];
      if (Math.abs(dx) >= Math.abs(dz) ? dx < 0 : dz > 0) p = p.reverse(); // reads left to right, or up the page
      // Centered on the clear stretch, along the whole road so no letter runs past the path's end
      let at = length(p) / 2;
      if (mid) { let best = Infinity, run = 0;
        for (let i = 1; i < p.length; i++) { const [a2, b2] = [p[i - 1], p[i]], l = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]), t = l ? Math.max(0, Math.min(1, ((mid[0] - a2[0]) * (b2[0] - a2[0]) + (mid[1] - a2[1]) * (b2[1] - a2[1])) / l / l)) : 0, e = Math.hypot(mid[0] - a2[0] - t * (b2[0] - a2[0]), mid[1] - a2[1] - t * (b2[1] - a2[1]));
          if (e < best) { best = e; at = run + t * l; } run += l; } }
      at = Math.max(need / 2, Math.min(length(p) - need / 2, at));
      // where it's drawn, for the next labels to keep clear of
      let run = 0; for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (run + l > at - need / 2 && run < at + need / 2) placed.push([p[i - 1], p[i]]); run += l; }
      labels.push({ id: 'road-' + text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '') + (labels.some((l) => l.text === text) ? '-2' : ''), text, d: d(p), at });
    }
  }

  // ---- The sheet
  const out = [], g = (attrs, body) => body && out.push(`<g ${attrs}>${body}</g>`), rx = m(o.rx ?? 16);
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${o.view.join(' ')}" font-family="ui-sans-serif, system-ui, sans-serif" role="img" aria-label="${o.label}">`);
  out.push(`<title>${o.title}</title>`);
  out.push(`<!-- A plan from above, in ${U === 1 ? 'meters' : `units of ${U} m`}: east is right and south is down. Made by ${o.made} (goals/world/osm-plan.mjs) from © OpenStreetMap contributors (ODbL 1.0). -->`);
  out.push(`<defs><clipPath id="sheet"><rect x="${VX}" y="${VZ}" width="${VW}" height="${VH}" rx="${f(rx)}"/></clipPath>${labels.map((l) => `<path id="${l.id}" d="${l.d}"/>`).join('')}</defs>`);
  out.push(`<rect x="${VX}" y="${VZ}" width="${VW}" height="${VH}" rx="${f(rx)}" fill="#1f3236"/>`);
  out.push('<g clip-path="url(#sheet)">');
  const path = (list, tol, rule = ' fill-rule="evenodd"') => { const s = list.map((a) => shape(a, tol)).join(''); return s ? `<path d="${s}"${rule}/>` : ''; };
  g('fill="#2b4a37"', path(green, m(.8)));
  g(`fill="#2a3a3e" stroke="#3a4c51" stroke-width="${f(m(1))}"`, path(lots, m(.8)));
  g('fill="#2e4144"', path(plazas, m(.8)));
  g('fill="#3f8fb5"', path(water, m(.8), ''));
  // Roads: a dark casing under each class, then its pavement, so crossings merge and the streets read apart from the buildings
  const classes = byClass(roads);
  const pave = (c) => highway(c) ? '#c2ab6f' : c === 'service' ? '#5f7075' : /^(residential|living_street)$/.test(c) ? '#8a989c' : '#a9b4b6';
  out.push(`<defs>${classes.map(([c, l]) => `<path id="way-${c}" d="${l.map((w) => line(w)).join('')}"/>`).join('')}</defs>`);
  g('fill="none" stroke-linecap="round" stroke-linejoin="round"', classes.map(([c]) => `<use href="#way-${c}" stroke="#0f1a1d" stroke-width="${f(W(c) + m(3.6))}"/>`).join('')
    + classes.map(([c]) => `<use href="#way-${c}" stroke="${pave(c)}" stroke-width="${f(W(c))}"/>`).join('')
    + (roads.some((w) => w.tags.highway === 'motorway') ? `<path stroke="#f1e6c4" stroke-width="${f(m(.88))}" stroke-dasharray="${f(m(8))} ${f(m(9.6))}" d="${roads.filter((w) => w.tags.highway === 'motorway').map((w) => line(w)).join('')}"/>` : ''));
  g(`fill="none" stroke="#b9cbc6" stroke-opacity=".5" stroke-width="${f(m(1.4))}" stroke-dasharray="${f(m(4))} ${f(m(3.2))}" stroke-linecap="round"`, paths.length ? `<path d="${paths.map((w) => line(w, m(.8))).join('')}"/>` : '');
  // Buildings: footprints with a lighter edge, in the scene's facade colors
  const FILL = { brick: '#9c6e62', glass: '#5d87a0', deck: '#7c8a8e' };
  for (const k of ['brick', 'glass', 'deck']) g(`fill="${FILL[k]}" stroke="#e3ecef" stroke-opacity=".55" stroke-width="${f(m(1.2))}" stroke-linejoin="round"`, path(buildings.filter((a) => a !== lit && kind(a) === k)));
  if (o.highlight) out.push(`<path d="${lit ? shape(lit) : o.highlight.fallback}" fill="#477286" stroke="#efd19b" stroke-width="${f(m(3.2))}" stroke-linejoin="round"/>`);
  if (o.mask) out.push(`<path d="M${VX} ${VZ}h${VW}v${VH}h${-VW}zM${f(o.mask.x + o.mask.r)} ${f(o.mask.z)}a${f(o.mask.r)} ${f(o.mask.r)} 0 1 0 ${f(-2 * o.mask.r)} 0a${f(o.mask.r)} ${f(o.mask.r)} 0 1 0 ${f(2 * o.mask.r)} 0z" fill="#000" fill-opacity="${o.mask.opacity ?? .28}" fill-rule="evenodd"/><circle cx="${f(o.mask.x)}" cy="${f(o.mask.z)}" r="${f(o.mask.r)}" fill="none" stroke="#efd19b" stroke-opacity=".55" stroke-width="${f(m(2.5))}"/>`);
  out.push('</g>');
  // Road names, on a halo so they stay legible over the pavement
  g(`font-size="${f(SIZE)}" font-weight="600" letter-spacing="${f(SIZE * .04)}" fill="#f4f7f6" stroke="#0f1a1d" stroke-width="${f(SIZE * .22)}" stroke-linejoin="round" paint-order="stroke"`,
    labels.map((l) => `<text dy="${f(SIZE * .35)}"><textPath href="#${l.id}" startOffset="${f(l.at)}" text-anchor="middle">${l.text}</textPath></text>`).join(''));
  g(`font-size="${f(DS)}" font-weight="700" letter-spacing="${f(DS * .26)}" fill="#dde9d8" fill-opacity=".8" text-anchor="middle" stroke="#1f3236" stroke-width="${f(DS * .22)}" stroke-linejoin="round" paint-order="stroke"`,
    DISTRICTS.map(([t, x, z]) => `<text x="${f(x)}" y="${f(z)}">${t}</text>`).join(''));
  if (o.highlight) g(`font-size="${f(m(12))}" font-weight="600" fill="#efd19b" stroke="#1f3236" stroke-width="${f(m(3.2))}" stroke-linejoin="round" paint-order="stroke"`, `<text x="${f(o.highlight.at[0])}" y="${f(o.highlight.at[1])}"${o.highlight.anchor === 'end' ? ' text-anchor="end"' : ''}>${o.highlight.label}</text>`);
  // North arrow and a scale bar
  const k = m(o.mark || 4), nx = VX + VW - 10 * k, nz = VZ + 11 * k, bx = VX + 7 * k, bz = VZ + VH - 7 * k, bar = m(o.bar || 100);
  g(`fill="none" stroke="#c9d6d9" stroke-width="${f(.6 * k)}"`, `<circle cx="${f(nx)}" cy="${f(nz)}" r="${f(5.5 * k)}"/><path d="M${f(bx)} ${f(bz - 2 * k)}v${f(2 * k)}h${f(bar)}v${f(-2 * k)}M${f(bx + bar / 2)} ${f(bz)}v${f(-1.4 * k)}"/>`);
  g(`fill="#c9d6d9" font-size="${f(3.2 * k)}"`, `<path d="M${f(nx)} ${f(nz - 5 * k)}l${f(2.2 * k)} ${f(7.4 * k)}${f(-2.2 * k)}${f(-1.8 * k)}${f(-2.2 * k)} ${f(1.8 * k)}z"/><text x="${f(nx)}" y="${f(nz - 7 * k)}" text-anchor="middle">N</text><text x="${f(bx + bar + 3.5 * k)}" y="${f(bz + .2 * k)}">${o.bar || 100} m</text>`);
  if (o.credit !== false) out.push(`<text x="${f(VX + VW - 3 * k)}" y="${f(VZ + VH - 3 * k)}" text-anchor="end" font-size="${f(2.6 * k)}" fill="#c9d6d9" fill-opacity=".75">© OpenStreetMap contributors</text>`);
  out.push('</svg>\n');
  return { svg: out.join('\n'), stats: `${buildings.length} buildings (${buildings.filter((a) => kind(a) === 'brick').length} campus), ${roads.length} road ways, ${paths.length} paths, labels: ${labels.map((l) => l.text).join(', ')}` };
}

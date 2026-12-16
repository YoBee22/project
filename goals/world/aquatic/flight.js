/* The fly-through of the underwater world, its hotspots, icons and panels (../flythru.js, ../panels.js), and what can be
   added to it (assets.js, ../assets.js). world.js loads this, hands it the rock while it has it (keepRock), and the rest of
   its insides once it's swimming (begin). Where it goes is in hotspots.csv. Nothing is allocated per frame. */
import { flyThru, loadHotspots, center } from "../flythru.js";
import { worldPanels } from "../panels.js";
import { worldAssets, worldTools } from "../assets.js";
import { animals, foundThings, DRAWINGS } from "./assets.js";
import { worldFound } from "../found.js";
import { arrowKeys } from "../controls.js";

arrowKeys(); // the arrow keys move as W, A, S and D do, as in every goal world (../controls.js)

const { sin, cos, abs, min, max, floor, hypot, random, atan2 } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;

// ---- How far it is to the rock. The world itself only has that to a meter (inner.rock), so as it loads this makes a
// coarser field from its density: meters from each open cell to the nearest rock, and the same for the wreck and the rest
const STEP = 1.5, NX = 208, NY = 40, NZ = 208, X0 = -156, Y0 = -56, Z0 = -156, XY = NX * NY;
let far = null, things = null;
function spread(f) { // distances over the grid, from the cells that are 0, in two passes
  const a = STEP, b = STEP * 1.4142, c = STEP * 1.7321, near = [];
  for (let z = -1; z <= 0; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const o = x + NX * y + XY * z; if (o < 0) { const n = abs(x) + abs(y) + abs(z); near.push([o, n === 1 ? a : n === 2 ? b : c]); } }
  const O = Int32Array.from(near, (n) => n[0]), D = Float32Array.from(near, (n) => n[1]), N = O.length;
  for (let z = 1; z < NZ - 1; z++) for (let y = 1; y < NY - 1; y++) for (let q = 1 + NX * y + XY * z, e = q + NX - 2; q < e; q++) { let d = f[q]; if (!d) continue; for (let i = 0; i < N; i++) { const t = f[q + O[i]] + D[i]; if (t < d) d = t; } f[q] = d; }
  for (let z = NZ - 2; z > 0; z--) for (let y = NY - 2; y > 0; y--) for (let q = NX - 2 + NX * y + XY * z, e = q - NX + 2; q > e; q--) { let d = f[q]; if (!d) continue; for (let i = 0; i < N; i++) { const t = f[q - O[i]] + D[i]; if (t < d) d = t; } f[q] = d; }
}
const at3 = (f, x, y, z) => { // between the cells' centers
  const a = clamp((x - X0) / STEP - .25, 0, NX - 1.01), b = clamp((y - Y0) / STEP - .25, 0, NY - 1.01), c = clamp((z - Z0) / STEP - .25, 0, NZ - 1.01), i = a | 0, j = b | 0, k = c | 0, u = a - i, v = b - j, w = c - k, q = i + NX * j + XY * k;
  const p = (o) => f[o] + (f[o + 1] - f[o]) * u, l0 = p(q) + (p(q + NX) - p(q)) * v, l1 = p(q + XY) + (p(q + XY + NX) - p(q + XY)) * v;
  return l0 + (l1 - l0) * w;
};
/** From the world's density (512 × 80 × 512 at 0.75 m from -192, -56, -192; above 0 is rock) */
export function keepRock(P) {
  const J = 512, S = 512 * 80; far = new Float32Array(NX * NY * NZ);
  for (let z = 0, q = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++, q++) {
    const f = 48 + 2 * x + J * (2 * y + 80 * (48 + 2 * z));
    far[q] = P[f] > 0 || P[f + 1] > 0 || P[f + J] > 0 || P[f + J + 1] > 0 || P[f + S] > 0 || P[f + S + 1] > 0 || P[f + S + J] > 0 || P[f + S + J + 1] > 0 ? 0 : 99;
  }
  spread(far);
}

let inner = null, flight = null;
const turned = (q, x, y, z) => { const a = q[1] * z - q[2] * y + q[3] * x, b = q[2] * x - q[0] * z + q[3] * y, c = q[0] * y - q[1] * x + q[3] * z; return [x + 2 * (q[1] * c - q[2] * b), y + 2 * (q[2] * a - q[0] * c), z + 2 * (q[0] * b - q[1] * a)]; };
const outlines = []; // the wreck and the sculpture from above, for the floorplan
// The boulders, the sculpture and the wreck, by the triangles of their meshes
function keepThings() {
  const { solids: s, shapes, vertices } = inner, f = new Float32Array(vertices.buffer, vertices.byteOffset, vertices.byteLength >> 2); things = new Float32Array(NX * NY * NZ).fill(99);
  for (const kind of [0, 1, 2, 3, 10, 11]) {
    const [from, n] = s.ranges[kind], m = shapes[kind], dots = [];
    for (let i = from; i < from + n; i++) {
      const o = i * 12, k = s.data[o + 3], q = s.data.subarray(o + 4, o + 8); if (kind < 4 && k < .6) continue;
      const v = (j) => { const a = (m.v0 + j) * 4, t = turned(q, f[a] * k, f[a + 1] * k, f[a + 2] * k); return [t[0] + s.data[o], t[1] + s.data[o + 1], t[2] + s.data[o + 2]]; };
      for (let t = 0; t < m.ib.length; t += kind < 4 ? 6 : 3) {
        const a = v(m.ib[t]), b = v(m.ib[t + 1]), c = v(m.ib[t + 2]), l = max(hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]), hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2])), g = Math.ceil(l / .9);
        for (let p = 0; p <= g; p++) for (let r = 0; r <= g - p; r++) { const u = p / (g || 1), w = r / (g || 1), x = a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * w, y = a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * w, z = a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * w; const i3 = floor((x - X0) / STEP), j3 = floor((y - Y0) / STEP), k3 = floor((z - Z0) / STEP); if (i3 > 0 && j3 > 0 && k3 > 0 && i3 < NX - 1 && j3 < NY - 1 && k3 < NZ - 1) things[i3 + NX * j3 + XY * k3] = 0; if (kind > 9 && p + r === 0 && t % 9 === 0) dots.push([x, z]); }
      }
    }
    if (kind > 9) outlines.push(hull(dots));
  }
  spread(things);
}
function hull(p) { p.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const half = (l) => { const h = []; for (const q of l) { while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (q[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (q[0] - h.at(-2)[0]) <= 0) h.pop(); h.push(q); } h.pop(); return h; }; return [...half(p), ...half([...p].reverse())]; }

/** Meters to the nearest rock or thing, negative inside one or out of bounds */
export function field(x, y, z) {
  let d = min(147 - hypot(x, z), y + 51, -1.7 - y);
  if (d < 0) return d;
  let c = at3(far, x, y, z) - .75;
  if (c < 2.4) { const f = -inner.rock(x, y, z); c = f < .97 ? f : max(c, .97); } // close by, the world's own, which is finer
  if (c < d) d = c;
  c = at3(things, x, y, z) - 1.1; return c < d ? c : d;
}
/** The seabed below a point in the open, or null */
export function seabed(x, z, from = -6) {
  let y = from; if (hypot(x, z) > 145) return null;
  while (y > -51 && inner.rock(x, y, z) > -.2) y -= 1; // out of what's overhead
  for (; y > -51; y -= .4) if (inner.rock(x, y, z) > 0) { let a = y, b = y + .4; for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (inner.rock(x, m, z) > 0) a = m; else b = m; } return b; }
  return null;
}

// ---- What can be added: a place for it
function spotFor(cam, kind, at) {
  const bed = kind.keep === "seabed", open = kind.keep === "open" ? 4.5 : 2;
  const fits = (x, z, y0) => {
    if (hypot(x, z) > 138) return null;
    if (bed) { const y = seabed(x, z, y0); if (y == null) return null; for (let i = 0; i < 4; i++) { const b = seabed(x + cos(i * 1.57) * 1.2, z + sin(i * 1.57) * 1.2, y + 2.5); if (b == null || abs(b - y) > .9) return null; } return field(x, y + 1.8, z) > 1 ? [x, y, z] : null; }
    let best = null, most = open; for (let y = y0 ?? -4; y > -48; y -= 1.5) { const d = field(x, y, z); if (d > most) { best = [x, y, z]; most = d + .5; } } return best;
  };
  const facing = (p) => [...p, random() * 6.28];
  if (at) { for (let r = 0; r < 24; r += 1.5) for (let i = 0; i < (r ? 12 : 1); i++) { const p = fits(at[0] + cos(i * .5236) * r, at[1] + sin(i * .5236) * r); if (p) return facing(p); } return null; }
  for (let d = bed ? 7 : 10; d < 46; d += 2.5) for (const turn of [0, .15, -.15, .32, -.32, .5, -.5]) {
    const x = cam.x + sin(cam.yaw + turn) * d, z = cam.z - cos(cam.yaw + turn) * d;
    let p; if (bed) p = fits(x, z, min(cam.y + 6, -3)); else { const y = cam.y + Math.tan(clamp(cam.pitch, -.6, .6)) * d, o = field(x, y, z); p = o > open * .8 && hypot(x, z) < 138 ? [x, y, z] : null; }
    if (!p) continue;
    if (abs(atan2(p[1] + .5 - cam.y, d) - cam.pitch) > .55) continue;
    let seen = true; for (let s = 2; s < d - 2 && seen; s += 1) { const k = s / d; seen = field(cam.x + (p[0] - cam.x) * k, cam.y + (p[1] + 1 - cam.y) * k, cam.z + (p[2] - cam.z) * k) > 0; }
    if (seen) return facing(p);
  }
  return null;
}

/** Once the world is swimming. Returns what registers its page tools. */
export async function begin({ root, fullscreen, views, api, inner: insides, keysElsewhere }) {
  inner = insides;
  const R = inner.state, caption = document.getElementById("abyss-caption"), fade = document.getElementById("abyss-fade");
  if (!far) return null;
  keepThings();
  // The camera, as the flight has it
  const cam = { get x() { return R[0]; }, set x(v) { R[0] = v; }, get y() { return R[1]; }, set y(v) { R[1] = v; }, get z() { return R[2]; }, set z(v) { R[2] = v; }, get yaw() { return R[3]; }, set yaw(v) { R[3] = v; }, get pitch() { return R[4]; }, set pitch(v) { R[4] = v; } };
  let capT = 0, dark = 0;
  const say = (t) => { caption.textContent = t[0].toUpperCase() + t.slice(1); caption.classList.add("on"); clearTimeout(capT); capT = setTimeout(() => caption.classList.remove("on"), 5000); };
  const through = (then) => { clearTimeout(dark); fade.classList.add("on"); dark = setTimeout(() => { then(); R[13] = R[14] = R[15] = 0; fade.classList.remove("on"); }, 380); }; // the view darkens and comes back
  const taken = [];
  function way(i) { // a point at random in open water, most of them low in the canyons
    for (let n = 0; n < 40; n++) {
      const t = random() * 6.283, r = Math.sqrt(random()) * 138, y = i < 230 ? -46 + random() * 16 : -34 + random() * 26, p = [cos(t) * r, y, sin(t) * r], d = field(...p);
      if (d < 2 || taken.some((o) => hypot(o[0] - p[0], (o[1] - p[1]) * 1.6, o[2] - p[2]) < 9)) continue;
      taken.push(p); return p;
    }
    return null;
  }
  const names = Object.keys(views);
  function look(p, at) { R[0] = p[0]; R[1] = p[1]; R[2] = p[2]; R[3] = atan2(at[0] - p[0], -(at[2] - p[2])); R[4] = clamp(atan2(at[1] - p[1], hypot(at[0] - p[0], at[2] - p[2])), -1.2, 1.2); }
  function takeOff() { // from a viewpoint at random, a little off it
    const v = inner.views[floor(random() * inner.views.length)], r = (k) => (random() - .5) * k; inner.place(...v);
    for (let i = 0; i < 12; i++) { const p = [v[0] + r(8), v[1] + random() * 3, v[2] + r(8)]; if (field(...p) > 1.6) { R[0] = p[0]; R[1] = p[1]; R[2] = p[2]; break; } }
    R[3] += r(1); flight.start();
  }
  let lens = 1; // the view's width, eased: a little wider while it flies
  flight = flyThru({ lens: () => .6 * lens / flight.zoom, fullscreen, cam, field, sample: way, escape: () => { flight.stop(); through(takeOff); }, changed: (on) => { if (on) R[13] = R[14] = R[15] = 0; }, sees: (h) => { if (h.says) say(h.says); }, leap: (p, at, h) => { through(() => { look(p, at); flight.hold(); }); if (h.says) say(h.says); }, rest: inner.rest, sound: inner.sound });
  inner.heard(flight.showSound); inner.clicks(flight.click);

  const hotspots = await loadHotspots(new URL("hotspots.csv", import.meta.url)).catch((e) => { console.warn("aquatic", e.message); return []; });
  // The mantas' hotspot is wherever the first of them is (world.js vsManta)
  const manta = hotspots.find((h) => /^manta/i.test(h.name)), M = inner.mantas;
  const followManta = () => { const t = R[16] * M[5] + M[4]; manta.at[0] = M[0] + cos(t) * M[3]; manta.at[1] = M[1] + 2.5 * sin(2 * t + M[7]); manta.at[2] = M[2] + sin(t) * M[3] * .75; };
  if (manta) { manta.moves = true; manta.at ||= [0, 0, 0]; followManta(); }
  for (const h of hotspots) if (h.path && h.center !== false) for (const p of h.path) center(field, p);
  const lost = flight.map(hotspots);
  if (lost.length) console.warn("aquatic: no way to fly to " + lost.join(", "));

  // ---- What's been added
  const zoo = await animals({ gpu: inner.gpu, field, seabed, cam }).catch((e) => { console.warn("aquatic", e.message); return null; });
  // and what's asked for in the talk circle, or is in added.csv: flat shapes that move (../added.js). Without it the rest runs
  let addedWhy = ""; // why refine can't be set up, for the Assets panel's menu to show
  const lib = await import("../added.js").catch((e) => { console.warn("aquatic", e.message); addedWhy = "added.js didn't load: " + e.message; return null; });
  const added = lib && await lib.addedShapes({ world: "aquatic", url: new URL("added.csv", import.meta.url), bed: "seabed" }).catch((e) => { console.warn("aquatic", e.message); addedWhy = "what's been added didn't load: " + e.message; return null; });
  const flat = added && lib.shapeLayer({ gpu: inner.gpu, field, ground: (x, z, from) => seabed(x, z, from), aquatic: true });
  const assets = zoo && await worldAssets({ world: "aquatic", url: new URL("assets.csv", import.meta.url), flight, spot: (kind, at) => spotFor(cam, kind, at), drawing: (id) => DRAWINGS[id] || added?.drawing(id) || "", changed: (list) => { zoo.show(list); flat?.show(list); }, more: added?.kinds }).catch((e) => { console.warn("aquatic", e.message); return null; });

  // ---- What leads to the other episodes (found.csv, ../found.js)
  const found = await worldFound({ world: "aquatic", url: new URL("found.csv", import.meta.url), flight, field, camera: () => [R[0], R[1], R[2], R[3], R[4]], fullscreen }).catch((e) => { console.warn("aquatic", e.message); return null; });
  const shine = found?.mesh.length ? await foundThings({ gpu: inner.gpu, mesh: found.mesh }).catch((e) => { console.warn("aquatic", e.message); return null; }) : null;

  // ---- Each frame
  inner.on((dt, moving) => {
    if (moving) flight.stop();
    flight.step(dt);
    if (!flight.still) lens += ((flight.on ? 1.12 : 1) - lens) * (1 - Math.exp(-dt * .8));
    inner.zoom(lens / flight.zoom);
    if (manta) followManta();
    zoo?.step(flight.still ? 0 : dt);
  }, () => flight.hold(), (pass) => { zoo?.draw(pass); flat?.draw(pass); shine?.draw(pass); });
  addEventListener("keydown", (e) => {
    if (keysElsewhere(e) || e.repeat) return;
    if (/^Digit[1-6]$/.test(e.code)) flight.stop();
    else if (e.code === "KeyF") { if (flight.on) flight.stop(); else flight.start(); if (!document.querySelector(".talk-circle-swipe")) flight.openPanel(); }
  });
  const view = api.view; api.view = (n) => { flight.stop(); return view.call(api, n); };
  assets?.begin();
  const panels = worldPanels({ fullscreen, world: "aquatic", title: "Aquatic", flight, camera: () => [R[0], R[1], R[2], R[3]], hotspots, plan: new URL("floorplan.svg", import.meta.url), assets, episodes: "kelp", found: found?.list });
  try { worldTools({ world: "aquatic", what: "the underwater world", tool: panels.tool, flight, hotspots, assets, panels }); } catch (e) { console.warn("aquatic", e); } // one failing leaves the other
  if (assets) assets.refineError = addedWhy || "the add and refine tools weren't set up (aquatic/flight.js)"; // shapeTool clears it
  try { lib?.shapeTool({ world: "aquatic", what: "the underwater world", tool: panels.tool, assets, added, panels, render: portrait, say }); } catch (e) { console.warn("aquatic", e); if (assets) assets.refineError = e.message; }
  Object.defineProperties(api, Object.getOwnPropertyDescriptors({ flight, field, seabed, assets, added, portrait, panels, zoo, found, floorplan, sheet, place: (p, at) => { flight.stop(); look(p, at); }, get camera() { return [R[0], R[1], R[2], R[3], R[4]]; }, get state() { return R; } }));
  /** Something added (../added.js), alone and held where it is, for its review */
  function portrait(a) { return lib?.portraitOf(a, { flat, field, sheet }) ?? null; }
  /** Renders views ([eye, at] each, or functions that return them) into one picture, for checking. Each is a canvas tile */
  async function sheet(views, { cols = 4, w = 480, h = 270, zoom = 1 } = {}) {
    flight.stop(); const keep = R.slice(0, 5), out = document.createElement("canvas"), x = out.getContext("2d"), c = inner.canvas; out.width = cols * w; out.height = Math.ceil(views.length / cols) * h;
    for (const [i, v] of views.entries()) { const [p, at, dt] = typeof v === "function" ? v() : v; if (dt) { R[16] += dt; for (let t = 0; t < dt; t += 1 / 60) zoo?.step(1 / 60); } look(p, at); inner.zoom(1 / zoom); inner.draw(); const s = min(c.width / w, c.height / h); x.drawImage(c, (c.width - w * s) / 2, (c.height - h * s) / 2, w * s, h * s, (i % cols) * w, floor(i / cols) * h, w, h); }
    for (let i = 0; i < 5; i++) R[i] = keep[i]; return out;
  }
  if (calm) inner.place(...inner.views[0]); else takeOff(); // it doesn't fly by itself where less motion is asked for
  return panels.tool;
}

/** The text of floorplan.svg, drawn from the world (../floorplan.js) */
async function floorplan() {
  const { trace, sheet } = await import("../floorplan.js"), box = [-150, -150, 300, 300], cut = (y, o) => trace((x, z) => (hypot(x, z) > 148 ? 148 - hypot(x, z) : inner.rock(x, y, z) > -.99 ? inner.rock(x, y, z) : -1), box, 1.5, { least: 12, tolerance: .5, ...o });
  const path = (p) => "M" + p.map((a) => a.map((n) => n.toFixed(1)).join(" ")).join("L") + "z";
  return sheet(box, "Aquatic floorplan", [
    `<circle r="148" style="fill:var(--room,#0a1826)"/>`,
    `<path d="${cut(-38)}" style="fill:var(--faint,#7ea3bd55);stroke:var(--wall,#dcecf8)" fill-rule="evenodd" stroke-width="1.5" stroke-linejoin="round"/>`,
    `<path d="${cut(-22, { least: 40, tolerance: .8 })}" style="fill:var(--faint,#7ea3bd55);stroke:var(--line,#7ea3bd)" fill-opacity=".5" fill-rule="evenodd" stroke-width=".7" stroke-dasharray="3 2"/>`,
    ...outlines.map((p) => `<path d="${path(p)}" style="fill:var(--water,#3fa9dd);stroke:var(--wall,#dcecf8)" fill-opacity=".45" stroke-width="1"/>`),
  ]);
}

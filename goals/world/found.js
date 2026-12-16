/* Found things: placed by a world, not by a person, and each a way to another episode. A world's found.csv lists them (its
   fields are in README.md). They're always there, can't be moved or removed, and aren't kept in the browser. Each is a
   hotspot of the fly-through, listed under Found in the hotspots panel (panels.js), and when the camera comes up to one, or
   flies to it, a card says what it is and links to its episode: its own page (episodes.js). In the Goals
   plugin, that link goes to the episode there instead.

   worldFound({ world, url, flight, field, camera, fullscreen }) returns a promise of { list, mesh, triangles }
     field    (x, y, z) => meters to the nearest obstacle: what a thing is set on (keep: ground, ceiling or open)
     camera   () => [x, y, z, yaw, pitch]
     mesh     a Float32Array of triangles in the world's meters, 10 floats a vertex: position, normal, and color with a glow
              (rgb, w). w is 0 for a surface the world lights, and above 0 for light of its own, in that color. The world
              draws it in its own pass, with its own light and fog. */
import { loadCsv } from "./csv.js";
import { loadEpisodes, storyUrl } from "./episodes.js";

const { sin, cos, abs, min, max, hypot, PI, atan2, sqrt } = Math;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---- Building the triangles
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export class Build { // also for the Goals plugin's scenes (worlds-plugin goals/scene-assets.js)
  constructor() { this.v = []; }
  vert(p, n, k) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], k[0], k[1], k[2], k[3] || 0); }
  // A grid of points f(i, j) => [p, n, k], joined in quads, around (closed) in i
  grid(nu, nv, f, closed) {
    const w = closed ? nu : nu + 1, at = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i < w; i++) at.push(f(i, j));
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = at[i + w * j], b = at[(i + 1) % w + w * j], c = at[i + w * (j + 1)], d = at[(i + 1) % w + w * (j + 1)];
      for (const q of [a, b, d, a, d, c]) this.vert(...q);
    }
    return this;
  }
  // Along points, with a radius and color at t (0 to 1) along them. squash flattens it top to bottom
  tube(path, radius, color, seg = 8, squash = 1) {
    const n = path.length - 1, frames = path.map((p, i) => {
      const t = unit(sub(path[min(n, i + 1)], path[max(0, i - 1)])), up = abs(t[1]) > .9 ? [1, 0, 0] : [0, 1, 0], s = unit(cross(t, up));
      return [s, cross(s, t)];
    });
    return this.grid(seg, n, (i, j) => {
      const a = i / seg * 2 * PI, [s, b] = frames[j], d = [0, 1, 2].map((k) => s[k] * cos(a) + b[k] * sin(a) * squash), r = radius(j / n);
      return [path[j].map((x, k) => x + d[k] * r), unit([0, 1, 2].map((k) => s[k] * cos(a) * squash + b[k] * sin(a))), color(j / n)];
    }, true);
  }
  // A ball, lumpy by lump(n) (times r), colored by its normal
  ball(c, r, color, seg = 10, lump = () => 0) {
    return this.grid(seg, seg, (i, j) => {
      const a = i / seg * 2 * PI, b = j / seg * PI, n = [cos(a) * sin(b), cos(b), sin(a) * sin(b)], q = r * (1 + lump(n));
      return [[c[0] + n[0] * q, c[1] + n[1] * q, c[2] + n[2] * q], n, color(n)];
    }, true);
  }
  // A box, centered, half its size each way, turned by place
  box(L, c, h, k) {
    const p = (x, y, z) => L(c[0] + x * h[0], c[1] + y * h[1], c[2] + z * h[2]), N = (x, y, z) => unit(sub(L(x, y, z), L(0, 0, 0)));
    for (const [n, u, v] of [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]]) {
      const q = (a, b) => p(n[0] + u[0] * a + v[0] * b, n[1] + u[1] * a + v[1] * b, n[2] + u[2] * a + v[2] * b), w = N(...n);
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) this.vert(q(a, b), w, k);
    }
    return this;
  }
}
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const noise = (n, f = 3) => sin(n[0] * f * 1.7 + seed) * sin(n[1] * f * 2.3) * sin(n[2] * f * 1.9 + 1.3) + .5 * sin(n[0] * f * 4.1 - n[2] * f * 3.7);

// A path along the ground: each point settled, then the heights smoothed (a median of five), so it lies over small bumps
const along = (points, settle, lift) => {
  const p = points.map((q) => settle([q[0], q[1] + 1.5, q[2]], "ground")), h = p.map((q) => q[1]);
  return p.map((q, i) => { const w = h.slice(max(0, i - 2), i + 3).sort((a, b) => a - b); return [q[0], w[w.length >> 1] + lift, q[2]]; });
};

// ---- The things. Each is drawn in the world's meters: L(x, y, z) turns and scales a point of its own and puts it in place,
// settle(p, keep) moves a point down onto what's below it (or up to what's above, for ceiling). glow is its episode's color.
const MODELS = {
  // A fiber-optic cable along the cave floor, with light pulsing in it, from a junction box
  fiber(B, { L, settle, glow }) {
    const path = along(Array.from({ length: 29 }, (_, i) => L(-7 + 14 * i / 28, 0, .5 * sin(i / 28 * 6))), settle, .1);
    B.tube(path, () => .085, () => [.05, .05, .07, 0], 8);
    for (let i = 2; i < 28; i += 2) B.ball(path[i], .15, () => [...glow, 1.4], 8);
    B.box(L, [-7.3, .4, 0], [.35, .4, .3], [.16, .17, .2, 0]).box(L, [-7.3, .55, .31], [.2, .06, .02], [...glow, 2]);
  },
  // Roots of a great tree, down through the cave's roof toward the water table, with light at their tips
  roots(B, { L, settle, glow, at }) {
    const top = settle(at, "ceiling"), bark = (t) => [.22 - .06 * t, .15 - .04 * t, .09, 0];
    B.tube([L(-2.5, 0, -1), L(-1, .05, -.3), L(0, 0, 0), L(1.2, .05, .5), L(2.6, 0, 1.2)].map((p) => [p[0], top[1] + .05, p[2]]), (t) => .2 - .05 * abs(t - .5), bark, 9);
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * 2 * PI + rnd() * .5, r0 = .4 + rnd() * 1.6, len = 2.4 + rnd() * 2.8, path = [];
      for (let i = 0; i <= 10; i++) { const t = i / 10, q = L(cos(a) * (r0 + t * .8), 0, sin(a) * (r0 + t * .8)); path.push([q[0] + sin(t * 7 + k) * .18, top[1] - t * len, q[2] + cos(t * 5 + k) * .18]); }
      B.tube(path, (t) => .2 * (1 - t) + .03, bark, 7);
      B.ball(path[10], .12, () => [...glow, 2], 6);
    }
  },
  // A meteorite in the limestone: dark iron, with its cracks glowing
  meteorite(B, { L, settle, glow, at }) {
    const g = settle(at, "ground"), c = [g[0], g[1] + .35, g[2]];
    B.ball(c, 1, (n) => { const crack = abs(noise(n, 4)) < .07; return crack ? [...glow.map((x, k) => x * .5 + .5 * [1, .45, .15][k]), 1] : [.16 + .05 * noise(n, 9), .14, .13, 0]; }, 28, (n) => .18 * noise(n, 2) + .06 * noise(n, 7));
    for (let i = 0; i < 5; i++) { const a = i * 1.3, q = settle(L(cos(a) * 1.5, 0, sin(a) * 1.5), "ground"); B.ball([q[0], q[1] + .05, q[2]], .16 + rnd() * .12, () => [.18, .16, .15, 0], 6, (n) => .3 * noise(n, 3)); }
  },
  // The spring's outflow: a ribbon of light along the stream bed, toward the sea, between stones
  outflow(B, { L, settle, glow }) {
    const n = 40, path = along(Array.from({ length: n + 1 }, (_, i) => L(sin(i / n * 5) * 1.2, 0, -16 * i / n)), settle, .06);
    B.tube(path, () => .45, (t) => [...glow, 1.1 + .6 * sin(t * 30) ** 2], 10, .12);
    for (let i = 0; i <= n; i += 2) for (const s of [-1, 1]) { const q = along([L(sin(i / n * 5) * 1.2 + s * .65, 0, -16 * i / n)], settle, .05)[0]; B.ball(q, .12 + rnd() * .1, () => [.24, .23, .21, 0], 6, (m) => .25 * noise(m, 3)); }
  },
  // A satellite on the seabed, half sunk, its beacon still blinking
  satellite(B, { L, glow }) {
    const foil = [.72, .56, .22, 0], cells = [.05, .08, .2, 0], metal = [.5, .52, .55, 0];
    B.box(L, [0, .6, 0], [.6, .5, .5], foil);
    for (const s of [-1, 1]) { B.box(L, [s * 1.95, .65, 0], [1.25, .03, .55], cells).box(L, [s * .78, .65, 0], [.2, .05, .05], metal); }
    B.tube([L(0, 1.1, 0), L(0, 1.45, 0)], (t) => .12 + .5 * t * t, () => [.8, .8, .78, 0], 12);
    B.tube([L(0, 1.1, 0), L(0, 1.95, 0)], () => .025, () => metal, 5);
    B.ball(L(0, 2, 0), .11, () => [...glow, 2.4], 8);
  },
  // An internet cable along the seabed, and a repeater with light in its rings
  cable(B, { L, settle, glow }) {
    const path = [];
    for (let i = 0; i <= 32; i++) { const t = i / 32, w = settle(L(-8 + 16 * t, 1, .6 * sin(t * 5)), "ground"); path.push([w[0], w[1] + .15, w[2]]); }
    B.tube(path, (t) => (abs(t - .5) < .05 ? .34 : .15), () => [.06, .06, .07, 0], 10);
    for (const t of [.455, .5, .545]) { const i = Math.round(t * 32), p = path[i], q = path[i + 1]; B.tube([p, q.map((x, k) => p[k] + (x - p[k]) * .25)], () => .36, () => [...glow, 1.6], 12); }
  },
  // A mangrove's seed pod, drifting upright
  "seed-pod"(B, { L, glow }) {
    const path = []; for (let i = 0; i <= 16; i++) { const t = i / 16; path.push(L(.12 * sin(t * 3), t * 1.6, 0)); }
    B.tube(path, (t) => .025 + .09 * sin(PI * min(1, t * .95 + .05) ** .8), (t) => [.24 + .1 * t, .3 + .12 * (1 - t), .1, 0], 10);
    B.ball(L(.1, 1.62, 0), .07, () => [.5, .25, .12, 0], 8).ball(L(.1, 1.7, 0), .045, () => [...glow, 1.4], 6);
  },
  // Fresh water seeping from the rock, in a column of bright bubbles
  seep(B, { L, settle, glow }) {
    const base = settle(L(0, 1, 0), "ground");
    for (let i = 0; i < 6; i++) { const a = i * 1.05, q = settle(L(cos(a) * .9, 1, sin(a) * .9), "ground"); B.ball([q[0], q[1] + .2, q[2]], .45 + rnd() * .35, () => [.3, .26, .22, 0], 8, (n) => .3 * noise(n, 2)); }
    B.ball([base[0], base[1] + .5, base[2]], .7, () => [.33, .28, .24, 0], 10, (n) => .25 * noise(n, 3));
    for (let i = 0; i < 26; i++) { const t = i / 26, y = base[1] + 1 + t * 7, s = .5 + t; B.ball([base[0] + sin(i * 2.3) * .3 * s, y, base[2] + cos(i * 1.7) * .3 * s], .05 + .07 * rnd(), () => [...glow, 1.2], 6); }
  },
};

export async function worldFound({ world, url, flight, field, camera, fullscreen }) {
  const [rows, eps] = await Promise.all([loadCsv(url), loadEpisodes()]);
  const settle = (p, keep) => {
    let [x, y, z] = p;
    if (keep === "open") return [x, y, z];
    const up = keep === "ceiling" ? 1 : -1;
    for (let i = 0; i < 80 && field(x, y, z) < .3; i++) y -= up * .5; // out of the rock first
    for (let i = 0; i < 240; i++) { if (field(x, y + up * .25, z) < .05) break; y += up * .25; }
    return [x, y, z];
  };
  const list = [], B = new Build();
  for (const r of rows) {
    const make = MODELS[r.id], to = eps.find((e) => e.story === r.story);
    if (!make || !to) { console.warn(world, `found.csv: ${!make ? "no model for " + r.id : "no episode " + r.story}`); continue; }
    const yaw = Number(r.yaw) || 0, scale = Number(r.scale) || 1, tilt = Number(r.tilt) || 0, keep = r.keep || "ground";
    const at = settle([Number(r.x), Number(r.y), Number(r.z)], keep), c = cos(yaw), s = sin(yaw), ct = cos(tilt), st = sin(tilt);
    const L = (x, y, z) => { x *= scale; y *= scale; z *= scale; const x1 = x * ct - y * st, y1 = x * st + y * ct; return [at[0] + x1 * c + z * s, at[1] + y1, at[2] - x1 * s + z * c]; };
    seed = 7 + list.length * 131;
    const from = B.v.length;
    make(B, { L, settle, glow: hex(to.color), at, keep });
    // where to look at it: the middle of what was drawn
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = from; i < B.v.length; i += 10) for (let k = 0; k < 3; k++) { lo[k] = min(lo[k], B.v[i + k]); hi[k] = max(hi[k], B.v[i + k]); }
    const mid = lo.map((v, k) => (v + hi[k]) / 2), size = hypot(...sub(hi, lo));
    const says = r.says || r.name;
    list.push({ name: r.name, short: r.short || r.name, kind: "found", at: mid, size, keep: r.keep, story: r.story, to, says, href: storyUrl(r.story), distance: Number(r.distance) || max(6, size * 1.6) });
  }
  // ---- In the fly-through, as places to fly to
  // no caption: the card says what it is. One on a ceiling is seen from below it, where it's open, and not from above, in the rock
  for (const f of list) { const up = f.keep === "ceiling", far = up ? min(f.distance, 8) : f.distance; flight.add({ name: f.name, short: f.short, kind: "to", at: f.at, distance: far, range: f.distance * 4, height: up ? -6 : 1, weight: 1.3, found: true }); }

  // ---- The card, when the camera comes up to one and faces it
  const card = document.createElement("a"); card.className = "found-card"; card.hidden = true; card.setAttribute("role", "status");
  fullscreen.append(card);
  let shown = null, gone = 0;
  const check = () => {
    const [x, y, z, yaw, pitch = 0] = camera(); let best = null, near = 1e9;
    const fx = sin(yaw) * cos(pitch), fy = sin(pitch), fz = -cos(yaw) * cos(pitch);
    for (const f of list) {
      const d = sub(f.at, [x, y, z]), l = hypot(...d), reach = f.distance * 2.4 + 6;
      if (l > (f === shown ? reach * 1.3 : reach)) continue;
      const facing = (d[0] * fx + d[1] * fy + d[2] * fz) / (l || 1);
      if (l > 3 && facing < (f === shown ? .55 : .8)) continue;
      if (l < near) { near = l; best = f; }
    }
    if (best === shown) { gone = 0; return; }
    if (!best) { // out of reach: the card stays a moment, then fades
      if (!gone) gone = Date.now() + 1500;
      if (Date.now() < gone) return;
      shown = null; gone = 0; card.classList.remove("on"); setTimeout(() => { if (!shown) card.hidden = true; }, 400);
      return;
    }
    gone = 0; shown = best; card.hidden = false; card.href = best.href; card.style.setProperty("--goal-color", best.to.color);
    const n = eps.indexOf(best.to) + 1;
    card.innerHTML = `<span class="found-what">Found</span><b>${esc(best.name)}</b><span class="found-go">Go to episode ${n}: ${esc(best.to.title)} · ${esc(best.to.name)} <span aria-hidden="true">→</span></span>`;
    card.title = `Go to ${best.to.title}, the world of Goal ${best.to.goal}: ${best.to.name}`;
    requestAnimationFrame(() => card.classList.add("on"));
  };
  setInterval(check, 250);
  return { list, mesh: new Float32Array(B.v), triangles: B.v.length / 30 };
}

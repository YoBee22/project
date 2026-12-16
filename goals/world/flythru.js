/* A fly-through for a 3D world page (groundwater/world.js), and its controls, #flyThru (flythru.css): Direction, Speed and
   Zoom, which apply as the pointer moves over them, with no click.
   Where it goes is the world's own list of hotspots, a hotspots.csv beside its page (README.md explains the fields): places it flies to with the camera on them, and places it flies through. It takes them in a random order, by ways
   that differ on each load and each time, and makes a random choice among the open ways when something is ahead.
   The camera doesn't have to look the way it flies: it keeps a hotspot in view while passing it, and turns from a surface
   that's close in front toward what's open, so it faces along a wall it passes and not at it. Only a person's own steering
   points it anywhere else. Nothing is allocated per frame.
   The panel sits over the row of the voice widget's controls (slot "above", engine/js/voice-chat.js), or in #fullscreen's
   lower right when there's no widget. flythru.css hides it during a conversation with the voice agent. Its X closes it, and
   a tap on the middle of the talk circle's swipe icon (engine/js/talk-circle.js, talk-circle:center) opens it again.

   flyThru({ fullscreen, cam, field, sample, escape, changed, sees }) returns { map, start, stop, step, hold, visit, on, zoom, ... }
     cam       { x, y, z, yaw, pitch }, which step() moves (yaw 0 looks along -z, which is north; x is east and y up)
     field     (x, y, z) => meters to the nearest obstacle, negative inside one or out of bounds
     sample    (i) => [x, y, z] in the open at random, or null, for the ways between hotspots
     escape    called when there's no way on
     changed   called when the flight starts or stops
     sees      called with a hotspot when the camera turns to it, or it's flown into
     leap      called with a point and where to look from it, to put the camera there at once (jump)
     rest      called with true to stop everything that moves in the world, and false to go on. Hovering over (or tapping)
               the play button offers it. The flight's own start ends it. Without it, it isn't offered
     lens      (aspect) => half the view's height a meter away (the tangent of half its field of view), with the zoom.
               Without it, .6 / zoom, as kelp and the three scenes have it
     sound     { name, on, play(on), level }: adds a button for the world's music or sound, with its level (0 to 1) on a slider
               while it's hovered over (or once it's tapped). The level is kept in this browser. Call showSound() when it
               changes otherwise
   Call click(once, first) for a click on the world, with what a single one does (mouse look), and what's done just before
   that, only for a single one (first, optional). It's done a moment later, in case it's
   a double-click, which stops everything, and the next goes on as it was, flying or not. While it flies, a click isn't mouse
   look but where it goes: toward what was clicked on, looking at it, until it's close (or something is in the way, or it's
   steered), with a circle on it and the pointer still shown. Another click is somewhere else to go.
   map(hotspots) comes first: it joins the hotspots and the points at random where it's clear between them, and returns the
   names of hotspots it has no way to. loadHotspots(url) reads the list. add(hotspot) and remove(name) change it later (what
   assets.js places), and recheck() takes out the ways something new is on, or brings them back. A hotspot with moves: true
   has an at that the world keeps up to date. */

import { loadCsv, hotspotsFrom } from "./csv.js";
import { fast, FAST } from "./controls.js";

const { sin, cos, abs, min, max, exp, hypot, random, PI } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const wrap = (a) => a - 2 * PI * Math.round(a / (2 * PI));
const PAUSE = 3, EASE_IN = 3; // seconds still after a jump, and seconds to come back up to speed
const CRUISE = 6.5, FAR = 46, WAYS = 36, SEE = 32; // meters per second, how far ways are looked along, ways tried, how far in view is open enough
const USUAL = { kind: "to", distance: 14, height: 0, range: 60, speed: 1, weight: 1, tilt: 32 };
const SPEED = [-1, 3], ZOOM = [.7, 4];
const NOTE = "M9 17.5a2.7 2.7 0 1 1-1.6-2.5V5.2l11-2.2v12.4a2.7 2.7 0 1 1-1.6-2.5V7.3L9 8.9z", SPEAKER = "M4 9.2h3.4L12 5v14l-4.6-4.2H4zM14.2 8.4a5 5 0 0 1 0 7.2l-1-1.1a3.5 3.5 0 0 0 0-5zM16.6 5.8a8.6 8.6 0 0 1 0 12.4l-1.1-1.1a7 7 0 0 0 0-10.2z";
// The directions the view is tried in, off the one it wants: turned, and tilted
const TURNS = [0, .4, -.4, .8, -.8, 1.25, -1.25, 1.75, -1.75], TILTS = [0, .3, -.3];
const SIDES = { north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0], over: [0, 1, 0], under: [0, -1, 0] };

// The hotspots of a world, from its .csv file
export const loadHotspots = async (url) => hotspotsFrom(await loadCsv(url));

/** Moves a point toward the middle of its passage, if it's in one */
export function center(field, p) {
  for (let i = 0; i < 24; i++) {
    const d = field(...p); if (d > 3.5) break;
    const e = .7, x = field(p[0] + e, p[1], p[2]) - field(p[0] - e, p[1], p[2]), y = field(p[0], p[1] + e, p[2]) - field(p[0], p[1] - e, p[2]), z = field(p[0], p[1], p[2] + e) - field(p[0], p[1], p[2] - e), l = hypot(x, y, z) || 1;
    const q = [p[0] + x / l * .35, p[1] + y / l * .35, p[2] + z / l * .35]; if (field(...q) <= d + .01) break;
    p[0] = q[0]; p[1] = q[1]; p[2] = q[2];
  }
  return p;
}

export function flyThru({ fullscreen, cam, field, sample, escape, changed, sees, leap, rest, sound, lens }) {
  let still = false, flew = false, again = false, clicked = 0, on = false, speed = 1, zoom = 1, zoomNow = 1, steerX = 0, steerY = 0, v = 0, turnRate = 0, tiltRate = 0, seeTurn = 0, seeTilt = 0;
  let ty = 0, tp = 0, toYaw = 0, toPitch = 0, seeYaw = 0, seePitch = 0; // the way it flies, is turning to fly, and is turning to look
  // After a jump: the camera holds still (frozen, seconds left), then its speed and turns ease back (easeIn, 0 to 1)
  let frozen = 0, easeIn = 1;
  let look = 0, see = 0, wander = 0, held = 0, ahead = FAR, room = 12, place = -1, must = 0, since = 0, ox = 0, oy = 0, oz = 0, stuck = 0, hot = -1, inHot = false, told = -1;
  const score = new Float32Array(WAYS), wayYaw = new Float32Array(WAYS), wayPitch = new Float32Array(WAYS);
  const CELL = 12, G = 32, seen = new Uint16Array(G * G * G), at = (x, y, z) => (((x / CELL) | 0) + 16 & 31) + G * ((((y / CELL) | 0) + 16 & 31) + G * (((z / CELL) | 0) + 16 & 31));
  // How far it's clear along a way, up to reach
  const clear = (yaw, pitch, reach, near = clamp(room * .12, 1.1, 2.6)) => {
    const c = cos(pitch), dx = sin(yaw) * c, dy = sin(pitch), dz = -cos(yaw) * c;
    let s = .6;
    for (let i = 0; i < 64 && s < reach; i++) { const d = field(cam.x + dx * s, cam.y + dy * s, cam.z + dz * s); if (d < min(near, .4 + s * .3)) return s; s += clamp(d * .75, .5, 8); }
    return min(s, reach);
  };
  const head = (yaw, pitch) => { toYaw = yaw; toPitch = clamp(pitch, -1, 1); };
  // A point that was clicked on (in mouse look, while flying): flown toward and looked at until it's close, for goalT seconds at most
  let goal = null, goalT = 0, goalAt = 0;
  const headAt = () => head(back() ? aim.yaw + PI : aim.yaw, back() ? -aim.pitch : aim.pitch); // after aim(): toward it, facing it
  function toward(yaw, pitch) {
    if (!on || steering || still) return false;
    const far = clear(yaw, pitch, 160, .4), c = cos(pitch);
    keep(); goal = [cam.x + sin(yaw) * c * far, cam.y + sin(pitch) * far, cam.z - cos(yaw) * c * far]; goalT = 6 + far / 4; goalAt = performance.now();
    held = frozen = 0; wander = 9; aim(goal); headAt(); seeYaw = yaw; seePitch = pitch; see = .16;
    return true;
  }
  // A random choice among the open ways: wide (any side, at an obstacle) or only a little off the way it's going. Longer
  // ways, gentler turns and places not seen yet are likelier.
  function choose(wide) {
    goal = null;
    let total = 0, best = 0, most = -1;
    for (let i = 0; i < WAYS; i++) {
      const u = random() * 2 - 1, yaw = ty + u * (wide ? PI : .95), pitch = clamp(tp * .4 + (random() + random() - 1) * (wide ? .8 : .4), -.85, .75), l = clear(yaw, pitch, FAR), c = cos(pitch) * min(l, 24);
      const t = seen[at(cam.x + sin(yaw) * c, cam.y + sin(pitch) * min(l, 24), cam.z - cos(yaw) * c)];
      wayYaw[i] = yaw; wayPitch[i] = pitch; if (l > most) { most = l; best = i; }
      const w = l < 6 ? 0 : (l / FAR) ** 1.6 * (wide ? .35 + .65 * (.5 + .5 * cos(u * PI)) : 1) * (1 - abs(pitch) * .5) / (1 + t * .6);
      total += score[i] = w;
    }
    let pick = best;
    if (total > 0) { let r = random() * total; for (pick = 0; pick < WAYS - 1 && (r -= score[pick]) > 0; pick++); if (!score[pick]) pick = best; }
    drop(); head(wayYaw[pick], wayPitch[pick]); wander = (wide ? 1.5 : 3) + random() * 4;
  }
  const drop = () => { place = -1; left = 0; hot = -1; inHot = false; };

  // ---- The roadmap: the hotspots' points, and points at random in the open (others on each load), joined where it's clear
  const nodes = [], links = [], tolls = [], route = new Int16Array(600), musts = new Uint8Array(600), cost = [], from = [], done = []; let left = 0, spots = [], posed = [];
  function between(a, b, least) { // the least clearance on the straight way between two points, or 0 when it's under what's needed
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = hypot(dx, dy, dz); let c = 9;
    for (let s = 0; s <= l;) { const d = field(a[0] + dx * s / l, a[1] + dy * s / l, a[2] + dz * s / l); if (d < least) return 0; if (d < c) c = d; s += clamp(d * .6, .4, 5); }
    return c;
  }
  const free = []; // nodes that nothing uses any more
  const node = (p) => { if (free.length) { const i = free.pop(); nodes[i] = p; return i; } nodes.push(p); links.push([]); tolls.push([]); cost.push(0); from.push(0); done.push(0); return nodes.length - 1; };
  const join = (i, k, c) => { if (links[i].includes(k)) return; const a = nodes[i], b = nodes[k], l = hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * (1 + 6 / max(c, .7) ** 2); links[i].push(k); tolls[i].push(l); links[k].push(i); tolls[k].push(l); };
  const lift = (p) => { for (let i = 0; i < 16 && field(...p) < 2; i++) p[1] += .6; return field(...p) >= 1.4 ? p : null; }; // a point too near the ground goes up
  // A hotspot's points, from its guidance
  function pointsOf(h) {
    if (h.kind === "through") return h.path;
    const words = [].concat(h.pass || "around").join(" ").toLowerCase().split(/[\s,]+/).filter((w) => w !== "around" && SIDES[w]), far = h.distance, a = h.at, up = h.height;
    if (!words.length) { const t = random() * 2 * PI; return [0, 1, 2, 3, 4, 5].map((i) => [a[0] + cos(t + i * 1.047) * far, a[1] + up, a[2] + sin(t + i * 1.047) * far]).map(lift).filter(Boolean); } // around
    const d = [0, 0, 0]; for (const w of words) for (let k = 0; k < 3; k++) d[k] += SIDES[w][k];
    const l = hypot(...d) || 1, flat = hypot(d[0], d[2]), t = random() * PI * 2, c = flat > .1 ? [-d[2] / flat, d[0] / flat] : [cos(t), sin(t)], m = [0, 1, 2].map((k) => a[k] + d[k] / l * far + (k === 1 ? up : 0));
    return [-.8, 0, .8].map((q) => [m[0] + c[0] * q * far, m[1], m[2] + c[1] * q * far]).map((p) => (words.includes("under") ? (field(...p) > 1.2 ? p : null) : lift(p))).filter(Boolean); // along that side of it
  }
  const asSpot = (h) => { for (const [k, v] of Object.entries(USUAL)) if (h[k] === undefined) h[k] = v; h.visits = 0; return h; };
  const usable = (h) => (h.kind === "through" ? h.path?.length > 1 : h.at);
  const unlink = (i) => { for (const k of links[i]) { const q = links[k].indexOf(i); if (q >= 0) { links[k].splice(q, 1); tolls[k].splice(q, 1); } } links[i].length = tolls[i].length = 0; };
  // Joins a node to those in sight of it, except the ones among its own hotspot's that it's told to leave out
  function weave(i) {
    const a = nodes[i], wide = field(...a) > 3.6; let n = 0;
    for (let k = 0; k < nodes.length; k++) {
      if (k === i || free.includes(k)) continue;
      const b = nodes[k], far = hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), c = far < .8 || far > 40 ? 0 : between(a, b, far < 5 ? .8 : wide && field(...b) > 3.6 ? 2.2 : .95);
      if (c) { join(i, k, c); n++; }
    }
    return n;
  }
  function add(h) {
    remove(h.name); asSpot(h);
    if (!usable(h) || !nodes.length) return false;
    h.stops = []; for (const p of pointsOf(h)) { const i = node(p); if (weave(i)) h.stops.push(i); else { unlink(i); free.push(i); } }
    if (!h.stops.length) return false;
    spots.push(h); return true;
  }
  function remove(name) {
    const i = spots.findIndex((h) => h.name === name); if (i < 0) return;
    for (const n of spots[i].stops) { unlink(n); free.push(n); }
    spots.splice(i, 1); if (hot >= 0 || place >= 0) drop(); wander = min(wander, 1.5);
    last = last === i ? -1 : last > i ? last - 1 : last; told = -1;
  }
  // Where something that moves is now
  function follow(h) { for (const n of h.stops) { unlink(n); free.push(n); } h.stops = []; for (const p of pointsOf(h)) { const i = node(p); if (weave(i)) h.stops.push(i); else { unlink(i); free.push(i); } } return h.stops.length > 0; }
  // After something solid is put somewhere (within r of p) or taken away: the ways it's on are dropped, and those it was on come back
  const cuts = [];
  function recheck(p, r) {
    for (let q = cuts.length - 1; q >= 0; q--) { const [i, k] = cuts[q]; if (free.includes(i) || free.includes(k)) { cuts.splice(q, 1); continue; } const c = between(nodes[i], nodes[k], .8); if (c) { join(i, k, c); cuts.splice(q, 1); } }
    for (let i = 0; i < nodes.length; i++) for (let q = links[i].length - 1; q >= 0; q--) {
      const k = links[i][q]; if (k > i) continue;
      const a = nodes[i], b = nodes[k], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], t = clamp(((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / (l2 || 1), 0, 1);
      if (hypot(a[0] + d[0] * t - p[0], a[1] + d[1] * t - p[1], a[2] + d[2] * t - p[2]) > r + 2 || between(a, b, .8)) continue;
      cuts.push([i, k]); links[i].splice(q, 1); tolls[i].splice(q, 1); const z = links[k].indexOf(i); if (z >= 0) { links[k].splice(z, 1); tolls[k].splice(z, 1); }
    }
    if (place >= 0) drop();
  }
  function map(list = []) {
    nodes.length = links.length = tolls.length = free.length = 0; const lost = [];
    spots = list.filter(usable).map(asSpot);
    for (const h of spots) h.stops = pointsOf(h).map((p) => node(p));
    const own = nodes.length;
    for (let i = 0; sample && i < 320; i++) { const p = sample(i); if (p) node(p); }
    const wide = nodes.map((p) => field(...p) > 3.6); // in the open it keeps farther off
    for (let i = 0; i < nodes.length; i++) for (let k = 0; k < i; k++) {
      const a = nodes[i], b = nodes[k], far = hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), c = far < .8 || far > (i < own ? 60 : 26) ? 0 : between(a, b, far < 5 ? .8 : wide[i] && wide[k] ? 2.2 : .95);
      if (c) join(i, k, c);
    }
    for (const h of spots) for (let i = 1; h.kind === "through" && i < h.stops.length; i++) { const c = between(nodes[h.stops[i - 1]], nodes[h.stops[i]], .5); if (c) join(h.stops[i - 1], h.stops[i], c); }
    // what's joined to most of the rest
    let most = null; const group = new Int16Array(nodes.length).fill(-1);
    for (let i = 0; i < nodes.length; i++) if (group[i] < 0) { const q = [i]; group[i] = i; for (let k = 0; k < q.length; k++) for (const n of links[q[k]]) if (group[n] < 0) { group[n] = i; q.push(n); } if (!most || q.length > most.n) most = { i, n: q.length }; }
    // A scene's viewpoint (h.view, goals/scene.js fromPose) no flight reaches, such as one high above, can still be jumped to
    posed.length = 0;
    spots = spots.filter((h) => { h.stops = h.stops.filter((n) => group[n] === most.i); const ok = h.stops.length > (h.kind === "through" ? 1 : 0); if (!ok) (h.view ? posed.push(h) : lost.push(h.name)); return ok; });
    return lost;
  }
  const aim = (p) => { const dx = p[0] - cam.x, dy = p[1] - cam.y, dz = p[2] - cam.z; aim.yaw = Math.atan2(dx, -dz); aim.pitch = clamp(Math.atan2(dy, hypot(dx, dz)), -1.1, 1.1); return (aim.far = hypot(dx, dy, dz)); };
  function ways(a) { // the cheapest ways from a node, with tolls shuffled so they differ each time
    for (let i = 0; i < nodes.length; i++) { cost[i] = 1e9; done[i] = 0; }
    cost[a] = 0; from[a] = -1;
    for (;;) {
      let b = -1; for (let i = 0; i < nodes.length; i++) if (!done[i] && cost[i] < 1e9 && (b < 0 || cost[i] < cost[b])) b = i;
      if (b < 0) return;
      done[b] = 1;
      for (let q = 0; q < links[b].length; q++) { const n = links[b][q], c = cost[b] + tolls[b][q] * (.5 + random() * 1.5); if (c < cost[n]) { cost[n] = c; from[n] = b; } }
    }
  }
  function nearest() {
    let near = -1, least = 1e9;
    for (let i = 0; i < nodes.length; i++) { if (!links[i].length) continue; const far = aim(nodes[i]), w = far * (.8 + random() * .4); if (far < 45 && far > 1.2 && w < least && clear(aim.yaw, aim.pitch, far, .8) > far - 1.5) { near = i; least = w; } }
    return near;
  }
  // Off to a hotspot (one at random, likelier the less it's been visited) and past or through it
  function leg(want = -1) {
    goal = null;
    let near = nearest();
    if (near < 0 || !spots.length) return choose(false);
    ways(near);
    if (want < 0) {
      let r = 0; const few = spots.reduce((m, h) => min(m, h.visits), 1e9), w = (h, i) => (i === last || cost[h.stops[0]] >= 1e9 ? 0 : h.weight * .2 ** (h.visits - few));
      spots.forEach((h, i) => (r += w(h, i))); r *= random();
      want = spots.findIndex((h, i) => (r -= w(h, i)) < 0);
      if (want < 0) return choose(false);
    }
    const h = spots[want];
    if (h.moves) { if (!follow(h)) return choose(false); near = nearest(); if (near < 0) return choose(false); ways(near); }
    const stops = h.kind === "to" && h.stops.length > 4 ? h.stops.map((n, i) => h.stops[(i + spin(h)) % h.stops.length]).slice(0, 4) : h.stops.slice();
    if (h.kind === "to" ? cost[stops.at(-1)] < cost[stops[0]] : h.ways !== "one" && random() < .5 + (cost[stops.at(-1)] < cost[stops[0]] ? .2 : -.2)) stops.reverse();
    h.visits++; hot = last = want; inHot = false; left = 0; place = -1; must = 0;
    const all = [];
    let a = near;
    for (const b of stops) { if (a !== near && links[a].includes(b)) { all.push(b, 1); a = b; continue; } if (a !== near) ways(a); const part = []; if (cost[b] >= 1e9) continue; for (let i = b; i >= 0; i = from[i]) part.unshift(i); if (a !== near) part.shift(); for (const n of part) all.push(n, n === b ? 1 : 0); a = b; }
    for (let i = all.length - 2; i >= 0 && left < 600; i -= 2) { route[left] = all[i]; musts[left++] = all[i + 1]; }
    onward();
  }
  const spin = (h) => { let n = 0; for (let i = 1; i < h.stops.length; i++) if (cost[h.stops[i]] < cost[h.stops[n]]) n = i; return n; }; // around something, from its nearest side
  let last = -1;
  // The next point on the way, or a new way
  function onward() {
    if (place >= 0 && must && hot >= 0) inHot = true;
    if (!left) { if (random() < .12) return choose(false); return leg(); }
    place = route[--left]; must = musts[left]; aim(nodes[place]); head(aim.yaw, aim.pitch); wander = 6 + aim.far / 2.5;
  }
  const keep = () => { toYaw = ty; toPitch = tp; drop(); goal = null; };
  const back = () => speed < 0;
  function start() { if (on) return; setStill(false); again = false; on = true; ty = back() ? cam.yaw + PI : cam.yaw; tp = back() ? -cam.pitch : cam.pitch; keep(); seeYaw = cam.yaw; seePitch = cam.pitch; v = turnRate = tiltRate = seeTurn = seeTilt = stuck = since = look = see = 0; wander = 1; if (!speed) setSpeed(1); ox = cam.x; oy = cam.y; oz = cam.z; show(); changed?.(true); }
  function stop() { again = false; frozen = 0; easeIn = 1; if (!on) return; on = false; if (!steering) follow(0, 0); show(); changed?.(false); }
  // After a jump, a few seconds' look at where it landed (the world's fade into it too), then on again, slowly at first
  function pause() { if (!on) return; frozen = PAUSE + .4; easeIn = 0; v = turnRate = tiltRate = seeTurn = seeTilt = 0; }

  // ---- Where the camera looks
  const ray = (yaw, pitch) => { // how far there's open view
    const c = cos(pitch), dx = sin(yaw) * c, dy = sin(pitch), dz = -cos(yaw) * c;
    let s = .5;
    for (let i = 0; i < 40 && s < SEE; i++) { const d = field(cam.x + dx * s, cam.y + dy * s, cam.z + dz * s); if (d < .25) return s; s += max(.35, d * .9); }
    return min(s, SEE);
  };
  // How open the view is, 0 to 1: its middle counts most
  const open = (yaw, pitch) => (ray(yaw, pitch) * .4 + (ray(yaw + .34, pitch) + ray(yaw - .34, pitch)) * .2 + (ray(yaw, pitch + .22) + ray(yaw, pitch - .22)) * .1) / SEE;
  const ahead2 = [0, 0, 0];
  function lookOn() {
    if (goal && aim(goal) > 1) { seeYaw = aim.yaw; seePitch = aim.pitch; return; } // at what was clicked on
    // along the way it's going to go, a little ahead of the turn, or at the hotspot it's passing
    let yaw = back() ? toYaw + PI : toYaw, pitch = (back() ? -toPitch : toPitch) * (room > 10 ? .65 : .85), on_ = false;
    if (abs(toPitch) < .9) pitch = clamp(pitch, -.4, .5); // not down at the ground, except down a shaft
    if (place >= 0 && left && aim(nodes[place]) < clamp(room * .7, 3, 8)) { // round the bend, not at the wall outside it
      const a = nodes[place], b = nodes[route[left - 1]]; ahead2[0] = a[0] * .4 + b[0] * .6; ahead2[1] = a[1] * .4 + b[1] * .6; ahead2[2] = a[2] * .4 + b[2] * .6;
      if (aim(ahead2) > 1) { yaw = back() ? aim.yaw + PI : aim.yaw; pitch = (back() ? -aim.pitch : aim.pitch) * .85; }
    }
    if (hot >= 0) {
      const h = spots[hot], p = h.look || h.at;
      if (p && (h.kind === "to" || inHot)) {
        const far = aim(p), off = abs(wrap(aim.yaw - (back() ? ty + PI : ty)));
        if (far < h.range && far > 3 && off < (inHot || far < h.distance * 1.6 ? 2.5 : 1.5) && clear(aim.yaw, aim.pitch, far, .2) > far - 6) { yaw = aim.yaw; pitch = max(aim.pitch, -h.tilt * PI / 180); on_ = far > 9 && ray(yaw, pitch) > 8; }
      }
      if ((on_ || (inHot && h.kind === "through")) && told !== hot) { told = hot; sees?.(h); }
    }
    const o = open(yaw, pitch);
    room += ((ray(ty + 1.57, 0) + ray(ty - 1.57, 0) + ray(ty, 1.2) + ray(ty, -1.2) + ray(ty, 0)) / 5 - room) * .2;
    // a view that's open enough, or a hotspot not too close to look at, is fine. Otherwise the most open one near it.
    if (on_ || o > .55) { seeYaw = yaw; seePitch = pitch; return; }
    let best = -9, by = yaw, bp = pitch;
    for (let i = 0; i < TURNS.length; i++) for (let k = 0; k < TILTS.length; k++) {
      const y = yaw + TURNS[i], p = clamp(pitch * (k ? .5 : 1) + TILTS[k], -1.1, 1.1), q = open(y, p);
      const s = q / max(.2, min(1, room / SEE + .25)) - abs(TURNS[i]) * .2 - abs(p - pitch) * .22 - abs(wrap(y - seeYaw)) * .1;
      if (s > best) { best = s; by = y; bp = p; }
    }
    seeYaw = by; seePitch = bp;
  }

  function step(dt) {
    zoomNow += (zoom - zoomNow) * (1 - exp(-dt * 6));
    if (steering && !pad.matches(":hover, :focus")) unsteer(); // hidden under the pointer
    if (!on) return;
    if (frozen > 0 && !steering) { // looking at where it jumped to, then on from there
      frozen -= dt; v = turnRate = tiltRate = seeTurn = seeTilt = 0; follow(0, 0);
      if (frozen <= 0) { easeIn = 0; ty = back() ? cam.yaw + PI : cam.yaw; tp = back() ? -cam.pitch : cam.pitch; keep(); seeYaw = cam.yaw; seePitch = cam.pitch; }
      return;
    }
    if (steering) frozen = 0;
    easeIn = steering ? 1 : min(1, easeIn + dt / EASE_IN);
    const e = easeIn * easeIn * (3 - 2 * easeIn);
    const d = field(cam.x, cam.y, cam.z);
    if ((held -= dt) < 0) held = 0;
    if (steering) keep();
    look -= dt; see -= dt;
    if (look < 0) {
      look = .12; ahead = clear(ty, tp, FAR);
      const c = at(cam.x, cam.y, cam.z); if (seen[c] < 60 && random() < .12) seen[c]++;
      if (!steering && !held && speed) {
        wander -= .12;
        if (goal) { if ((goalT -= .12) < 0 || aim(goal) < clamp(room * .5, 3, 8) || clear(aim.yaw, aim.pitch, 6) < 3) leg(); else { headAt(); wander = 9; } }
        const turning = abs(wrap(toYaw - ty)) > .25 || abs(toPitch - tp) > .25;
        // on the way to a point: on past it when it's reached (in the middle of a passage, or near enough in the open), or
        // straight to the one after when that's in sight and this one needn't be flown by
        if (place >= 0) {
          const p = nodes[place], reach = clamp(field(p[0], p[1], p[2]) * .8, 1.4, 6);
          if (left && !must && aim(nodes[route[left - 1]]) < 40 && clear(aim.yaw, aim.pitch, aim.far) > aim.far - .5) onward();
          else if (aim(p) < reach) onward(); else head(aim.yaw, aim.pitch);
        }
        const far = place >= 0 ? aim(nodes[place]) : 0, need = place >= 0 ? min(far - 1.2, 10) : clamp(room * .7, 6, 15) + (turning ? 0 : v * 1.3);
        if (!goal && (turning || place >= 0 ? clear(toYaw, toPitch, 14, place >= 0 ? .7 : undefined) : ahead) < need) { if (place >= 0 && random() < (d < 4 ? .85 : .5)) leg(random() < .6 ? hot : -1); else choose(true); } // an obstacle: another way, or any open one
        else if (wander < 0) leg();
        // no progress: any way out, then somewhere else
        since += .12;
        if (hot >= 0 && spots[hot].moves && !left && since > 3 && aim(spots[hot].at) > spots[hot].distance * 3) leg(hot);
        if (since > 4) { if (hypot(cam.x - ox, cam.y - oy, cam.z - oz) < 2.2 * min(1, abs(speed))) { if (++stuck > 2) { stuck = 0; escape?.(); } else choose(true); } else stuck = 0; since = 0; ox = cam.x; oy = cam.y; oz = cam.z; }
      } else { since = 0; ox = cam.x; oy = cam.y; oz = cam.z; }
    }
    if (see < 0 && !steering && !held) { see = .16; lookOn(); }
    const still = held || steering, k = 1 - exp(-dt * 2.6), zoomed = 1 / max(1, zoomNow), quick = (ahead < 9 || d < 4 ? 1.25 : .7) * max(1, abs(speed) ** .6);
    turnRate += ((steering ? steerX * 1.1 * zoomed : still ? 0 : clamp(wrap(toYaw - ty) * 1.3, -quick, quick) * e) - turnRate) * k;
    tiltRate += ((steering ? (back() ? steerY : -steerY) * .8 * zoomed : still ? 0 : clamp((toPitch - tp) * 1.3, -.5, .5) * e) - tiltRate) * k;
    ty += turnRate * dt; tp = clamp(tp + tiltRate * dt, -1.2, 1.2);
    if (steering) { seeYaw = back() ? ty + PI : ty; seePitch = back() ? -tp : tp; }
    if (!held) {
      const fast = steering ? 2.2 : clamp(1.5 - room * .06, .75, 1.2), gain = steering ? 4 : clamp(2.4 - room * .1, 1.2, 1.9), ks = 1 - exp(-dt * (steering ? 8 : clamp(4 - room * .15, 2.2, 3.4)));
      seeTurn += (clamp(wrap(seeYaw - cam.yaw) * gain, -fast, fast) * e - seeTurn) * ks; seeTilt += (clamp((seePitch - cam.pitch) * gain, -fast * .7, fast * .7) * e - seeTilt) * ks;
      cam.yaw += seeTurn * dt; cam.pitch = clamp(cam.pitch + seeTilt * dt, -1.2, 1.2);
    }
    if (!steering) { const x = held ? 0 : clamp(seeTurn / 1.1, -1, 1), y = held ? 0 : clamp(-seeTilt / .8, -1, 1); follow(abs(x) < .02 ? 0 : x, abs(y) < .02 ? 0 : y); } // as the view turns
    // slower near things, so a cave isn't rushed
    const want = (fast() ? FAST : 1) * min(1 + min(ahead * .55, d * 2), CRUISE * min(abs(speed), .8 + room / 9) * (hot >= 0 && (inHot || aim(nodes[spots[hot].stops[0]]) < 15) ? spots[hot].speed : 1) * clamp(min(ahead / 11, .25 + d / 7), .16, 1));
    v += (want * e - v) * (1 - exp(-dt * (want * e < v ? 5 : 1.2)));
    const c = cos(tp), x0 = cam.x, y0 = cam.y, z0 = cam.z, m = v * dt;
    cam.x += sin(ty) * c * m; cam.y += sin(tp) * m; cam.z -= cos(ty) * c * m;
    if (d > 0 && field(cam.x, cam.y, cam.z) < min(d, .7)) { cam.x = x0; cam.y = y0; cam.z = z0; v *= .5; } // never on into something
    const off = clamp(room * .16, 1.8, 4.5);
    if (d < off) { // a push off what's close by, farther in the open
      const e = .6, gx = field(cam.x + e, cam.y, cam.z) - d, gy = field(cam.x, cam.y + e, cam.z) - d, gz = field(cam.x, cam.y, cam.z + e) - d, l = hypot(gx, gy, gz) || 1, q = (off - d) * 1.1 * min(dt, .05) * (d < .8 ? 1 : e);
      cam.x += gx / l * q; cam.y += gy / l * q; cam.z += gz / l * q;
    }
  }

  // ---- The panel
  const panel = document.createElement("div");
  panel.id = "flyThru"; panel.setAttribute("role", "group"); panel.setAttribute("aria-label", "Fly-through");
  const arrow = (d, r) => `<path data-d="${d}" d="M-5 -29 L0 -35 L5 -29" transform="rotate(${r})"/>`;
  const track = (id, name) => `<div class="fly-track"><span>${name}</span><output id="${id}-value"></output><div id="${id}" class="fly-slide" role="slider" tabindex="0" aria-label="${name}"><i></i><b></b></div></div>`;
  panel.innerHTML = `
    <div id="fly-pad" tabindex="0" role="application" aria-label="Direction: move the pointer over it, or use the arrow keys, to steer" title="Direction">
      <svg viewBox="-42 -42 84 84" aria-hidden="true"><circle r="41"/>${arrow("up", 0)}${arrow("right", 90)}${arrow("down", 180)}${arrow("left", 270)}</svg><i></i>
    </div>
    <div class="fly-tracks">${track("fly-speed", "Speed")}${track("fly-zoom", "Zoom")}</div>
    <div class="fly-buttons">
      <div class="fly-with"><button type="button" id="fly-toggle"><svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg></button>${rest ? `
        <div class="fly-pop" hidden><button type="button" id="fly-still"><svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg><span></span></button></div>` : ""}</div>${sound ? `
      <div class="fly-with"><button type="button" id="fly-sound" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${sound.name === "music" ? NOTE : SPEAKER}"/></svg></button>
        <div class="fly-pop" hidden><input type="range" id="fly-level" min="0" max="100" step="1" aria-label="${sound.name[0].toUpperCase() + sound.name.slice(1)} level"><output for="fly-level"></output></div></div>` : ""}
    </div>
    <button type="button" id="fly-close" title="Close the controls" aria-label="Close the controls"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7"/></svg></button>`;
  const $ = (s) => panel.querySelector(s), pad = $("#fly-pad"), knob = $("#fly-pad > i"), toggle = $("#fly-toggle"), arrows = panel.querySelectorAll("[data-d]");
  function show() {
    const t = on ? "Pause the fly-through (F)" : "Start the fly-through (F)";
    toggle.title = t; toggle.setAttribute("aria-label", t); panel.classList.toggle("flying", on);
    toggle.querySelector("path").setAttribute("d", on ? "M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" : "M8 5v14l11-7z");
  }
  toggle.addEventListener("click", () => (on ? stop() : start()));
  // Beside the play button: everything in the world stops, not only the flight, and goes on again
  const stillB = $("#fly-still");
  function setStill(to) { if (!rest || still === to) return; still = to; flew = false; if (to) { unsteer(); if (on) stop(); } rest(to); hush(to); showStill(); }
  // ...and the world's sound with it (its sound button's), on again after if it was on
  let hushed = false;
  function hush(to) {
    if (!sound) return;
    if (to) { hushed = sound.on; if (hushed) sound.play(false); } else if (hushed && !sound.on) sound.play(true);
    if (!to) hushed = false;
    showSound();
  }
  function showStill() {
    if (!stillB) return;
    stillB.lastChild.textContent = still ? "Resume motion" : "Stop all motion"; stillB.setAttribute("aria-pressed", String(still)); panel.classList.toggle("still", still);
    stillB.querySelector("path").setAttribute("d", still ? "M8 5v14l11-7z" : "M6.5 6.5h11v11h-11z");
  }
  // A double-click stops everything, and the next goes on as it was. A click after a zoom (below) flies on.
  function twice() { const f = still ? flew : on; setStill(!still); if (still) flew = f; else if (f) start(); }
  function click(once, first) { // first: what a single click does before that (a scene's tour handing over the camera)
    if (clicked) { clearTimeout(clicked); clicked = 0; if (rest) twice(); return; }
    clicked = setTimeout(() => { clicked = 0; first?.(); if (again && !still) start(); if (!aimAt()) once(); }, 260); // flying: where to go
  }
  stillB?.addEventListener("click", () => setStill(!still));
  if (stillB) beside(toggle.parentElement);
  // The music's button, and its level
  const soundB = $("#fly-sound"), levelI = $("#fly-level"), LEVEL = "world-sound-level";
  function showSound() {
    if (!soundB) return;
    const t = `${sound.on ? "Stop" : "Play"} the ${sound.name} (M)`, p = Math.round(sound.level * 100);
    soundB.title = t; soundB.setAttribute("aria-label", t); soundB.setAttribute("aria-pressed", String(sound.on)); levelI.value = p; levelI.style.setProperty("--at", p / 100); levelI.nextSibling.textContent = p + "%";
  }
  if (soundB) {
    try { const l = localStorage.getItem(LEVEL); if (l !== null && l >= 0 && l <= 1) sound.level = Number(l); } catch { }
    const pop = beside(soundB.parentElement);
    // By touch, the first tap while it plays shows the level, and the next stops it
    soundB.addEventListener("click", () => { if (pop.touch && sound.on && !pop.wasOpen) return; sound.play(!sound.on); showSound(); });
    levelI.addEventListener("input", () => { const l = levelI.value / 100; sound.level = l; try { localStorage.setItem(LEVEL, l); } catch { } if (l && !sound.on) sound.play(true); showSound(); });
  }
  // The X closes the panel (the flight goes on), and the middle of the talk circle's swipe icon opens it again, even over
  // what's left of a conversation, until the next one
  const openPanel = () => { panel.classList.remove("closed"); panel.classList.add("asked"); };
  // While the panel is closed (or set aside for Type to Claude), a round button left of the voice widget's ⚙ opens it again
  const reveal = document.createElement("button");
  Object.assign(reveal, { type: "button", id: "fly-show", title: "Show the fly-through controls" }); reveal.setAttribute("aria-label", reveal.title);
  reveal.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
  reveal.addEventListener("click", () => { openPanel(); $("#fly-close").focus(); });
  // ...and while a conversation (html.playMode, localsite.js) or what's open above the widget's row has set it aside
  const showReveal = () => reveal.classList.toggle("on", panel.classList.contains("closed") || ((document.documentElement.classList.contains("playMode") || panel.classList.contains("aside") || !!panel.parentElement?.matches(".voice-chat-ui[data-open]")) && !panel.classList.contains("asked")));
  new MutationObserver(showReveal).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  new MutationObserver(showReveal).observe(panel, { attributes: true, attributeFilter: ["class"] });
  new MutationObserver(showReveal).observe(fullscreen, { attributes: true, attributeFilter: ["data-open"], subtree: true });
  asideFor(panel, showReveal);
  $("#fly-close").addEventListener("click", () => { panel.classList.add("closed"); panel.classList.remove("asked"); unsteer(); });
  fullscreen.dataset.talkCenter = "Show the fly-through controls";
  document.addEventListener("talk-circle:center", openPanel);
  // A new conversation sets it aside again, even when it was asked for in the last one; the turns of one conversation don't
  let talking = false;
  document.addEventListener("voice-chat:state", (e) => { const now = ["listening", "thinking", "speaking"].includes(e.detail?.state); if (now && !talking) panel.classList.remove("asked"); talking = now; }, true);

  // Direction: steers while the pointer is over the pad or just around it (flythru.css), or held on it by touch, more the
  // farther from its middle
  let steering = false;
  // While it flies by itself, the inner circle shows how the view is turning and tilting: where it would be held to turn it
  // that way (steer below, the other way round). Written only when it moves enough to see, and back in the middle when it stops.
  let kx = 0, ky = 0;
  function follow(x, y) {
    if ((x || y) && abs(x - kx) + abs(y - ky) < .04) return;
    kx = x; ky = y; knob.style.transform = x || y ? knobAt(x, y) : "";
  }
  // The ball is where the pointer is on the pad (x and y are -1 to 1 across it), as far as its rim
  const knobAt = (x, y) => { const l = hypot(x, y) * 42, q = l > 33 ? 33 / l : 1; return `translate(${(x * 42 * q).toFixed(1)}px, ${(y * 42 * q).toFixed(1)}px)`; };
  function steer(x, y) {
    const l = hypot(x, y), q = l > 1 ? 1 / l : 1; x *= q; y *= q;
    steering = true; steerX = abs(x) < .16 ? 0 : x; steerY = abs(y) < .16 ? 0 : y;
    knob.style.transform = knobAt(x, y); pad.classList.add("on");
    for (const a of arrows) a.classList.toggle("on", a.dataset.d === (abs(x) > abs(y) ? (x > 0 ? "right" : "left") : y > 0 ? "down" : "up") && l > .25);
    if (!on) start();
  }
  function unsteer() { if (!steering) return; steering = false; steerX = steerY = 0; knob.style.transform = ""; kx = ky = 0; pad.classList.remove("on"); for (const a of arrows) a.classList.remove("on"); keep(); wander = 3; }
  const padAt = (e) => { if (still && e.type !== "pointerdown") return; const r = pad.getBoundingClientRect(); steer((e.clientX - r.left) / r.width * 2 - 1, (e.clientY - r.top) / r.height * 2 - 1); };
  hover(pad, padAt, unsteer);
  const held4 = new Set();
  const byKeys = () => { const x = held4.has("ArrowRight") - held4.has("ArrowLeft"), y = held4.has("ArrowDown") - held4.has("ArrowUp"); if (x || y) steer(x, y); else unsteer(); };
  pad.addEventListener("keydown", (e) => { if (e.key.startsWith("Arrow")) { e.preventDefault(); held4.add(e.key); byKeys(); } });
  pad.addEventListener("keyup", (e) => { if (held4.delete(e.key)) byKeys(); });
  pad.addEventListener("blur", () => { held4.clear(); unsteer(); });

  // Speed (left of its mark goes backward) and Zoom: what's under the pointer, and it stays there
  const round = (x) => Math.round(x * 10) / 10;
  function slider(id, [lo, hi], toPos, fromPos, words, set, get, mark, key) {
    const s = $(id), out = $(id + "-value"); s.style.setProperty("--mark", toPos(mark)); s.setAttribute("aria-valuemin", lo); s.setAttribute("aria-valuemax", hi);
    const draw = () => { const x = get(); s.style.setProperty("--at", toPos(x)); s.setAttribute("aria-valuenow", x); s.setAttribute("aria-valuetext", words(x)); out.textContent = words(x); };
    hover(s, (e) => { const r = s.getBoundingClientRect(); set(clamp(fromPos(clamp((e.clientX - r.left) / r.width, 0, 1)), lo, hi)); });
    s.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); set(clamp(round(key(get(), d)), lo, hi)); } });
    return draw;
  }
  function setSpeed(x) {
    x = abs(x) < .12 ? 0 : round(x);
    if ((x < 0) !== (speed < 0)) { v = 0; ty += PI; tp = -tp; keep(); wander = 4; } // it backs away from what it was facing
    speed = x; drawSpeed(); if (x && !on && ready && !still) start(); // passing over it doesn't end a stop
  }
  function setZoom(x) { zoom = abs(x - 1) < .07 ? 1 : round(x); drawZoom(); }
  // In mouse look (a click on the world, until another), two fingers on a trackpad, or the wheel, zoom instead of scrolling
  // the page, as a pinch does, and the flight waits for that click. The glide left over from that when it's clicked out of doesn't scroll the page either.
  let zoomed = 0;
  addEventListener("wheel", (e) => {
    const locked = document.pointerLockElement, now = performance.now();
    if (locked ? !fullscreen.contains(locked) : now - zoomed > 120) return;
    zoomed = now; e.preventDefault();
    if (locked) { zoom = clamp(zoom * exp(clamp(e.deltaY * (e.deltaMode ? 16 : 1), -60, 60) * (e.ctrlKey ? -.012 : .003)), ...ZOOM); drawZoom(); if (on) { stop(); again = true; } }
  }, { passive: false, capture: true });
  const drawSpeed = slider("#fly-speed", SPEED, (x) => (x - SPEED[0]) / (SPEED[1] - SPEED[0]), (p) => SPEED[0] + p * (SPEED[1] - SPEED[0]), (x) => (x ? (x < 0 ? "Back " : "") + abs(x).toFixed(1) + "×" : "Stopped"), (x) => setSpeed(x), () => speed, 0, (x, d) => x + d * .2);
  const drawZoom = slider("#fly-zoom", ZOOM, (x) => Math.log(x / ZOOM[0]) / Math.log(ZOOM[1] / ZOOM[0]), (p) => ZOOM[0] * (ZOOM[1] / ZOOM[0]) ** p, (x) => x.toFixed(1) + "×", setZoom, () => zoom, 1, (x, d) => x + d * .2);
  const find = (name) => spots.find((h) => h.name.toLowerCase() === String(name).toLowerCase());
  let ready = false; drawSpeed(); drawZoom(); show(); showStill(); showSound(); ready = true;

  place_(fullscreen, panel, reveal);
  // A circle on the world, in two ways. While it flies, a click is where it goes (toward() above): the pointer stays as it is,
  // the circle stays on what was clicked on as the view turns to it and the flight goes there, and another click is somewhere
  // else to go. It's gone once it's there, or steered. Otherwise a click is mouse look, which locks the pointer and so hides it
  // (until another click): the circle stands for the pointer, where the click was until the view moves (the mouse turning it,
  // keys, the flight starting), then in the middle of what's looked at. The same in every world, since each locks it on its canvas.
  const ring = document.createElement("div"); ring.id = "fly-ring"; ring.setAttribute("aria-hidden", "true"); document.body.append(ring);
  let clickX = 0, clickY = 0, clickT = -1e9, clickOn = null, ringX = 0, ringY = 0, ringT = 0, glide = false, aimOn = null, looping = false;
  // The camera's directions: forward, right and up, and the view's half height a meter away
  const basis = () => { const y = cam.yaw, p = cam.pitch, cp = cos(p), sp = sin(p); return [sin(y) * cp, sp, -cos(y) * cp, cos(y), 0, sin(y), -sin(y) * sp, cp, cos(y) * sp]; };
  const lensFor = (r) => (lens ? lens(r.width / max(1, r.height)) : .6 / zoomNow);
  function fromScreen(x, y, r) { // the way [yaw, pitch] to a point on the canvas
    const b = basis(), t = lensFor(r), h = r.height / 2, u = (x - r.left - r.width / 2) / h * t, w = -(y - r.top - h) / h * t;
    const dx = b[0] + b[3] * u + b[6] * w, dy = b[1] + b[4] * u + b[7] * w, dz = b[2] + b[5] * u + b[8] * w;
    return [Math.atan2(dx, -dz), Math.atan2(dy, hypot(dx, dz))];
  }
  function toScreen(p, r) { // where a point is on the canvas, or null when it's behind
    const b = basis(), t = lensFor(r), h = r.height / 2, dx = p[0] - cam.x, dy = p[1] - cam.y, dz = p[2] - cam.z, f = dx * b[0] + dy * b[1] + dz * b[2];
    if (f < .1) return null;
    return [r.left + r.width / 2 + (dx * b[3] + dy * b[4] + dz * b[5]) / f / t * h, r.top + h - (dx * b[6] + dy * b[7] + dz * b[8]) / f / t * h];
  }
  const pose = [0, 0, 0, 0, 0], moved = () => abs(cam.x - pose[0]) + abs(cam.y - pose[1]) + abs(cam.z - pose[2]) > .002 || abs(wrap(cam.yaw - pose[3])) + abs(cam.pitch - pose[4]) > .0005;
  const inside = (x, y, r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  addEventListener("pointerup", (e) => { if (document.pointerLockElement || e.pointerType === "touch") return; clickX = e.clientX; clickY = e.clientY; clickT = performance.now(); clickOn = e.target; }, true);
  const placeRing = () => { ring.style.left = ringX.toFixed(1) + "px"; ring.style.top = ringY.toFixed(1) + "px"; };
  const loop = () => { if (looping) return; looping = true; ringT = performance.now(); requestAnimationFrame(ringFrame); };
  // A click while it flies (click() asks before it locks the pointer): somewhere to go. False when it isn't that.
  function aimAt() {
    const el = clickOn; if (el?.tagName !== "CANVAS" || document.pointerLockElement || performance.now() - clickT > 1500) return false;
    const r = el.getBoundingClientRect(); if (!inside(clickX, clickY, r) || !toward(...fromScreen(clickX, clickY, r))) return false;
    aimOn = el; ringX = clickX; ringY = clickY; placeRing(); ring.classList.add("on"); loop(); return true;
  }
  function ringFrame(t) {
    const locked = document.pointerLockElement, dt = min(.1, (t - ringT) / 1000); ringT = t;
    if (!locked && aimOn) { // on where it's going, while it goes there
      const r = aimOn.getBoundingClientRect(), s = goal && toScreen(goal, r);
      if (goal) { if (s) { ringX = s[0]; ringY = s[1]; placeRing(); } ring.classList.toggle("on", !!s && inside(ringX, ringY, r)); requestAnimationFrame(ringFrame); return; }
      aimOn = null; ring.classList.remove("on");
    }
    if (!locked) { looping = false; return; }
    const r = locked.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (!glide) glide = on || moved();
    if (glide && abs(cx - ringX) + abs(cy - ringY) > .3) { const k = 1 - exp(-dt * 7); ringX += (cx - ringX) * k; ringY += (cy - ringY) * k; if (abs(cx - ringX) + abs(cy - ringY) < .6) { ringX = cx; ringY = cy; } placeRing(); }
    requestAnimationFrame(ringFrame);
  }
  document.addEventListener("pointerlockchange", () => {
    const el = document.pointerLockElement; ring.classList.toggle("on", !!el); if (!el) return;
    const r = el.getBoundingClientRect(), near = performance.now() - clickT < 1500 && inside(clickX, clickY, r);
    aimOn = null; ringX = near ? clickX : r.left + r.width / 2; ringY = near ? clickY : r.top + r.height / 2; placeRing();
    pose[0] = cam.x; pose[1] = cam.y; pose[2] = cam.z; pose[3] = cam.yaw; pose[4] = cam.pitch; glide = false; loop();
  });
  return {
    map, add, remove, recheck, start, stop, step, setSpeed, setZoom, panel, openPanel, zoomTo(x) { zoom = zoomNow = x; drawZoom(); }, setStill, showSound, click,
    /** Puts the camera at a hotspot at once, looking at it. The flight goes on from there. */
    jump(name) {
      const h = find(name) || posed.find((p) => p.name.toLowerCase() === String(name).toLowerCase()); if (!h || !leap) return false;
      if (h.moves) follow(h);
      if (!h.stops.length) { if (!h.view) return false; keep(); leap(h.at.slice(), h.at, h); pause(); return true; } // posed: scene.js puts the camera at its viewpoint
      const n = nodes[h.stops[h.kind === "through" ? 0 : h.stops.length >> 1]], to = h.kind === "through" ? nodes[h.stops[1]] : h.at;
      keep(); leap(n.slice(), to, h); pause(); return true;
    },
    /** Puts the camera at once at the open place nearest a point of the floorplan (x east, z south), looking toward it, or
        the way it looked when that's where it lands. Returns whether there's a place. */
    jumpTo(x, z) {
      if (!leap) return false;
      let near = -1, least = 1e9;
      for (let i = 0; i < nodes.length; i++) { if (!links[i].length || free.includes(i)) continue; const n = nodes[i], d = hypot(n[0] - x, n[2] - z) + abs(n[1] - cam.y) * .25; if (d < least) { least = d; near = i; } }
      if (near < 0) return false;
      const n = nodes[near], at = hypot(n[0] - x, n[2] - z) > 3 ? [x, n[1], z] : [n[0] + sin(cam.yaw) * 10, n[1], n[2] - cos(cam.yaw) * 10];
      keep(); leap(n.slice(), at, {}); pause(); return true;
    },
    /** Flies to a hotspot by name, or through it. Returns whether there's one. */
    visit(name) { const h = find(name); if (!h) return false; start(); leg(spots.indexOf(h)); return hot === spots.indexOf(h); },
    /** The person is turning the view: the flight goes on the way they look. */
    hold() { if (on) { if (goal && performance.now() - goalAt < 900) return; // the mouse's own move as it's clicked
 held = 1.2; ty = back() ? cam.yaw + PI : cam.yaw; tp = back() ? -cam.pitch : cam.pitch; keep(); wander = max(wander, 2.5); turnRate = tiltRate = seeTurn = seeTilt = 0; seeYaw = cam.yaw; seePitch = cam.pitch; } },
    get on() { return on; }, get still() { return still; }, get zoom() { return zoomNow; }, get speed() { return speed; }, get velocity() { return v; }, get hotspot() { return hot < 0 ? null : spots[hot]; }, get inside() { return inHot; }, get spots() { return spots; }, get travel() { return [ty, tp]; }, nodes, links,
  };
}

// Shows a button's .fly-pop, beside it, while either is hovered over or has the keyboard's focus, or once it's tapped until
// a touch elsewhere. Returns { touch, wasOpen }, for the button's last press.
function beside(box) {
  const pop = box.querySelector(".fly-pop"), state = { touch: false, wasOpen: false }; let t = 0;
  const show = () => { clearTimeout(t); pop.hidden = false; }, hide = () => { pop.hidden = true; };
  const later = () => { clearTimeout(t); t = setTimeout(() => (pop.matches(":active") ? later() : box.matches(":focus-within:has(:focus-visible)") || hide()), 280); };
  box.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") show(); });
  box.addEventListener("pointerleave", (e) => { if (e.pointerType !== "touch") later(); });
  box.addEventListener("pointerdown", (e) => { state.touch = e.pointerType === "touch"; state.wasOpen = !pop.hidden; if (state.touch) show(); }, true);
  box.addEventListener("focusin", (e) => { if (e.target.matches(":focus-visible")) show(); });
  box.addEventListener("focusout", (e) => { if (!box.contains(e.relatedTarget)) later(); });
  box.addEventListener("keydown", (e) => { state.touch = false; if (e.key === "Escape" && !pop.hidden) { hide(); e.stopPropagation(); } });
  document.addEventListener("pointerdown", (e) => { if (!pop.hidden && !e.composedPath().includes(box)) hide(); }, true);
  return state;
}

// Calls move(e) while the pointer is over an element (a moment after it comes in, so passing over changes nothing) or a
// touch is held on it, and out() when it leaves.
function hover(el, move, out) {
  let t = 0, late = null, over = false;
  const enough = () => performance.now() - t > 110;
  el.addEventListener("pointerenter", (e) => { if (e.pointerType === "touch") return; over = true; t = performance.now(); clearTimeout(late); late = setTimeout(() => { if (over) move(last); }, 120); last = e; });
  let last = null;
  el.addEventListener("pointermove", (e) => { last = e; if (e.pointerType === "touch" ? e.buttons : enough()) move(e); });
  el.addEventListener("pointerdown", (e) => { e.stopPropagation(); if (e.pointerType === "touch") el.setPointerCapture(e.pointerId); move(e); });
  const end = () => { over = false; clearTimeout(late); out?.(); };
  el.addEventListener("pointerleave", end); el.addEventListener("pointercancel", end);
}

// Set aside (.aside, flythru.css) while the voice widget has something open above its row (its data-open: the typing box,
// captions, notices or settings), its conversation panels show (data-conversation: the Conversation box, its ⋯ menu or a
// past conversation), and during a conversation (html.playMode, from "I'm listening" on), as flythru.css does when they're
// in one page. That's for a scene in a frame, whose widget is in the page around it, which this page's CSS can't see. In
// the frame of another site's page, there's none to watch.
function asideFor(panel, then) {
  let outer = null; try { if (parent !== window) outer = parent.document; } catch { }
  if (!outer) return;
  const sync = (ui) => { panel.classList.toggle("aside", ui.hasAttribute("data-open") || ui.hasAttribute("data-conversation") || outer.documentElement.classList.contains("playMode")); then(); };
  const find = () => {
    const ui = outer.querySelector(".voice-chat-ui"); if (!ui) return false;
    new MutationObserver(() => sync(ui)).observe(ui, { attributes: true, attributeFilter: ["data-open", "data-conversation"] });
    new MutationObserver(() => sync(ui)).observe(outer.documentElement, { attributes: true, attributeFilter: ["class"] }); sync(ui);
    return true;
  };
  if (find()) return;
  const watch = new MutationObserver(() => { if (find()) watch.disconnect(); });
  watch.observe(outer.body, { childList: true, subtree: true });
  setTimeout(() => watch.disconnect(), 30000);
}
// Over the voice widget's row once it's on the page, if this widget has the slot
function place_(fullscreen, panel, reveal) {
  const into = () => {
    const ui = document.querySelector(".voice-chat-ui"), slot = ui?.shadowRoot?.querySelector('slot[name="above"]');
    if (slot) { panel.slot = "above"; ui.append(panel); } else if (panel.parentElement !== fullscreen) fullscreen.append(panel);
    return !!ui;
  };
  if (!into()) { const watch = new MutationObserver(() => { if (into()) watch.disconnect(); }); watch.observe(fullscreen, { childList: true }); watch.observe(document.body, { childList: true }); }
  placeReveal(fullscreen, reveal);
}
// The button that shows the controls again: in the voice widget's row, in its slot before the ⚙ and after the talk circle's
// icon (kept last there, as that icon comes and goes), on this page or, for a scene in a frame, the page around it. Without
// a widget, in the lower right. It brings its own style, since the page around a frame doesn't have flythru.css.
const REVEAL = `#fly-show { display: inline-flex; box-sizing: border-box; flex: none; align-items: center; justify-content: center; width: 38px; height: 38px; margin: 0; padding: 0;
  border: 1px solid rgba(255,255,255,.16); border-radius: 50%; color: #f4f6fb; background: rgba(10,12,20,.5); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); cursor: pointer; font: inherit; }
#fly-show:hover { background: rgba(40,46,62,.7); } #fly-show:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
#fly-show svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
#fly-show:not(.on), .earthShown #fly-show { display: none !important; }
#fullscreen > #fly-show { position: absolute; right: 16px; bottom: 16px; z-index: 102; }`;
function placeReveal(fullscreen, reveal) {
  const docs = [document]; try { if (parent !== window && parent.document) docs.push(parent.document); } catch { } // a frame of another site's page: only this one
  const into = () => {
    for (const doc of docs) {
      const ui = doc.querySelector(".voice-chat-ui"); if (!ui?.shadowRoot?.querySelector('slot[name="talk"]')) continue;
      if (!doc.getElementById("fly-show-style")) { const st = doc.createElement("style"); st.id = "fly-show-style"; st.textContent = REVEAL; doc.head.append(st); }
      // One from a frame that loaded before this one (its scene loaded again) is gone with it; and this one goes with this page
      for (const old of doc.querySelectorAll("#fly-show")) if (old !== reveal) old.remove();
      if (doc !== document) addEventListener("pagehide", () => reveal.remove(), { once: true });
      reveal.slot = "talk";
      const last = () => { const talk = [...ui.querySelectorAll(':scope > [slot="talk"]')]; if (talk.at(-1) !== reveal) ui.append(reveal); };
      last(); new MutationObserver(last).observe(ui, { childList: true });
      return true;
    }
    return false;
  };
  if (!document.getElementById("fly-show-style")) { const st = document.createElement("style"); st.id = "fly-show-style"; st.textContent = REVEAL; document.head.append(st); }
  fullscreen.append(reveal);
  if (into()) return;
  const watch = new MutationObserver(() => { if (into()) watch.disconnect(); });
  for (const doc of docs) watch.observe(doc.body, { childList: true, subtree: true });
  setTimeout(() => watch.disconnect(), 30000); // a page without the widget keeps it in the lower right
}

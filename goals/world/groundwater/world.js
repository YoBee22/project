/* The groundwater world in this page's #fullscreen (index.html), made from prompt-groundwater.md. WebGPU, no engine, all of
   it procedural. shaders.js holds the scene and its layout in numbers. Here: the bake (distance, mesh, light), the things
   placed in it, the camera, the frame, sound, and window.GroundwaterWorld for the talk circle's page actions.
   For checking: GroundwaterWorld.sheet() puts all nine viewpoints in one picture, and bench() returns GPU times. */
import * as W from "./shaders.js";
import { flyThru, loadHotspots, center as toMiddle } from "../flythru.js";
import { fast, FAST } from "../controls.js"; // Shift held speeds up the tour, as in every world
import { worldPanels } from "../panels.js";
import { frame as movable } from "../frame.js";
import { worldAssets, worldTools } from "../assets.js";
import { worldFound } from "../found.js";
import * as A from "./assets.js";

const $ = (id) => document.getElementById(id);
const root = $("gw-world"), fullscreen = $("fullscreen"), canvas = $("gw-canvas");
const { sin, cos, sqrt, abs, min, max, floor, log, exp, hypot, tan, PI } = Math;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const FT = 3.28084, GROUND = 1.5; // meters to feet; the lowland's usual height
const coarse = matchMedia("(pointer:coarse)").matches, calm = matchMedia("(prefers-reduced-motion:reduce)").matches;

// Where the camera stands, where it looks, and whether the ground is cut away
const VIEWS = {
  "cross-section": { eye: [0, 0, 163], at: [0, 0, 0], cut: 1, fov: 1.24, shows: "the ground cut open, with every layer and the glowing water table" },
  spring: { eye: [16, 4, 23], at: [31, .6, 16.5], cut: 0, shows: "the spring, where an underground river comes out of the cliff" },
  cavern: { eye: [98.5, -19, -6], at: [114, -20.5, -5], cut: 0, shows: "a flooded cavern below the water table, with blind cave fish" },
  sinkhole: { eye: [60, 3.2, 1], at: [74.5, 14, -6.5], cut: 0, shows: "the main cavern, with light and a thin waterfall coming down its sinkhole" },
  well: { eye: [-31, 5, 38], at: [-31, -2, 0], cut: 1, shows: "a pumping well and the cone it draws down in the water table, beside an artesian well" },
  lake: { eye: [-92, -7.2, -16], at: [-74, -3.4, -14], cut: 0, shows: "the spring-fed lake from below its surface" },
  waterfall: { eye: [-7, 5.5, -11], at: [26, 13.5, -25], cut: 0, shows: "the river going over the cliff in a waterfall" },
  bats: { eye: [3, 8, 14], at: [27, 14, -3], cut: 0, shows: "bats streaming out of the cave mouth in the cliff" },
  rainbow: { eye: [-66, 10, 24], at: [0, 20, -14], cut: 0, shows: "a rainbow in the rain over the plateau, seen across the lowland" },
};
const NAMES = Object.keys(VIEWS);

// ---- What stays apart from this page: keys typed elsewhere, and no drawing while it's out of view
const ELSEWHERE = "input, textarea, select, [contenteditable]:not([contenteditable=false]), .fullscreenTalk, .voice-chat-ui, #headerbar, #local-header, #filterFieldsHolder, #main-nav, #beanPanel, #worldIcons, #worldPanel";
let paused = false, inView = true, duck = 1;
const keysElsewhere = (e) => paused || e.metaKey || e.ctrlKey || e.altKey || e.composedPath().some((n) => n.matches && n.matches(ELSEWHERE) && n.id !== "gw-depth");
const syncPaused = () => { paused = !inView || fullscreen.classList.contains("earthShown"); if (paused) keys.fill(0); if (audio) audio.level(); };
new IntersectionObserver((s) => { inView = s[s.length - 1].isIntersecting; syncPaused(); }).observe(root);
new MutationObserver(syncPaused).observe(fullscreen, { attributes: true, attributeFilter: ["class"] });
document.addEventListener("voice-chat:state", (e) => { duck = ["listening", "thinking", "speaking"].includes(e.detail && e.detail.state) ? 0.1 : 1; if (audio) audio.level(); }, true);

// ---- State the frame reads. depth is the water table's feet below the lowland (and what it's moving to)
const keys = new Uint8Array(8); // w s a d up down fast
const cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, idle: 0, sx: 0, sy: 0 };
const water = { feet: 13, to: 13, rise: 4, flow: 1, spring: 1, pump: 1.5, art: 6 };
let cutTo = 0, cutNow = 0, fade = 0, fadeTo = 1, going = null, current = "", years = false, yearT = 0, touring = false, tourT = 0, wheel = 0, time = 0, head = 0, rainOn = 1;
let backTo = 0; // how far back the cross-section put the camera, until it comes closer: it, and a flight from there, can be that far
let lens = 1, flyFrom = false, closeCut = 0; // the view's width, eased | a flight starts at the viewpoint it's going to | seconds until a flight closes the cutaway
let cabinN = 0; const cabinU = new Float32Array(4 * A.MOST).fill(-999); // the cabins: x, y, z and the way each faces
let audio = null, loud = 1, gpu = null, resolveReady, rejectReady;
const ready = new Promise((a, b) => { resolveReady = a; rejectReady = b; });
ready.catch(() => {});
const status = (text, k) => { $("gw-status").textContent = text; if (k != null) $("gw-bar").style.transform = `scaleX(${k})`; };
const breathe = () => new Promise((r) => setTimeout(r)); // lets the loading bar move

// ---- GPU setup and the bake
async function start() {
  if (!navigator.gpu) throw new Error("This world needs WebGPU, which this browser doesn't have. Google Chrome does.");
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("This world needs WebGPU, which isn't available on this device.");
  const timed = adapter.features.has("timestamp-query");
  const device = await adapter.requestDevice({ requiredFeatures: timed ? ["timestamp-query"] : [] });
  const errors = [];
  device.addEventListener("uncapturederror", (e) => { if (errors.length < 20) errors.push(e.error.message.slice(0, 600)); console.error("groundwater", e.error.message); });
  const low = coarse || (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4;
  const N = low ? [256, 96, 170] : [384, 144, 256], H = low ? 1.05 : 0.7, O = [-134.4, -50, -119.2], SAMPLES = low ? 1 : 4;
  const SUN = [-0.85, 0.31, 0.3]; { const l = hypot(...SUN); SUN.forEach((v, i) => (SUN[i] = v / l)); }
  const format = navigator.gpu.getPreferredCanvasFormat(), HDR = "rgba16float", BU = GPUBufferUsage, TU = GPUTextureUsage;
  const context = canvas.getContext("webgpu");
  context.configure({ device, format, alphaMode: "opaque" });

  const buffer = (data, usage) => { const b = device.createBuffer({ size: (data.byteLength + 3) & ~3, usage: usage | BU.COPY_DST }); device.queue.writeBuffer(b, 0, data); return b; };
  const modules = [];
  const shader = (name, code) => {
    if (SAMPLES === 1) code = code.replaceAll("texture_depth_multisampled_2d", "texture_depth_2d");
    const m = device.createShaderModule({ code, label: name });
    modules.push(m.getCompilationInfo().then((i) => i.messages.filter((x) => x.type === "error").forEach((x) => errors.push(`${name} ${x.lineNum}: ${x.message.slice(0, 200)} | ${code.split("\n")[x.lineNum - 1]?.slice(max(0, x.linePos - 40), x.linePos + 50)}`))));
    return m;
  };
  const compute = (name, code) => device.createComputePipelineAsync({ label: name, layout: "auto", compute: { module: shader(name, code), entryPoint: "main" } });
  const linear = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear" });
  const repeat = device.createSampler({ magFilter: "linear", minFilter: "linear", addressModeU: "repeat", addressModeV: "repeat", addressModeW: "repeat" });
  const vol = (size, fmt, usage) => device.createTexture({ size, format: fmt, dimension: "3d", usage: TU.TEXTURE_BINDING | usage });
  const sdfT = vol(N, "r16float", TU.COPY_DST), litN = N.map((n) => n >> 1), litT = vol(litN, "rgba8unorm", TU.STORAGE_BINDING), noiT = vol([64, 64, 64], "rgba8unorm", TU.STORAGE_BINDING);
  const hgtT = device.createTexture({ size: [N[0], N[2]], format: "rgba32float", usage: TU.TEXTURE_BINDING | TU.COPY_DST });

  status("Laying down rock and clay…", .06);
  const pipes = pipelines();
  pipes.catch(() => {});
  const [cCol, cSdf, cNoise, cLight] = await Promise.all([compute("col", W.BAKE_COL), compute("sdf", W.BAKE_SDF), compute("noise", W.BAKE_NOISE), compute("light", W.BAKE_LIGHT)]);
  const uB = new ArrayBuffer(32); new Float32Array(uB, 0, 4).set([...O, H]); new Uint32Array(uB, 16, 4).set([...N, 0]);
  const ub = buffer(uB, BU.UNIFORM);
  const cells = N[0] * N[1] * N[2], colSize = N[0] * N[2] * 16;
  const colB = device.createBuffer({ size: colSize, usage: BU.STORAGE | BU.COPY_SRC }), sdfB = device.createBuffer({ size: cells * 2, usage: BU.STORAGE | BU.COPY_SRC });
  const readCol = device.createBuffer({ size: colSize, usage: BU.MAP_READ | BU.COPY_DST }), readSdf = device.createBuffer({ size: cells * 2, usage: BU.MAP_READ | BU.COPY_DST });
  const run = (enc, pipe, entries, x, y, z) => {
    const p = enc.beginComputePass(); p.setPipeline(pipe);
    p.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: entries.map((resource, binding) => ({ binding, resource })) }));
    p.dispatchWorkgroups(x, y, z); p.end();
  };
  let enc = device.createCommandEncoder();
  run(enc, cCol, [{ buffer: ub }, { buffer: colB }], N[0] / 8, Math.ceil(N[2] / 8), 1);
  run(enc, cNoise, [noiT.createView()], 16, 16, 16);
  run(enc, cSdf, [{ buffer: ub }, { buffer: colB }, { buffer: sdfB }], N[0] / 8, N[1] / 4, Math.ceil(N[2] / 4));
  enc.copyBufferToTexture({ buffer: sdfB, bytesPerRow: N[0] * 2, rowsPerImage: N[1] }, { texture: sdfT }, N);
  enc.copyBufferToTexture({ buffer: colB, bytesPerRow: N[0] * 16 }, { texture: hgtT }, [N[0], N[2]]);
  enc.copyBufferToBuffer(colB, 0, readCol, 0, colSize); enc.copyBufferToBuffer(sdfB, 0, readSdf, 0, cells * 2);
  device.queue.submit([enc.finish()]);
  await Promise.all([readCol.mapAsync(GPUMapMode.READ), readSdf.mapAsync(GPUMapMode.READ)]);
  const col = new Float32Array(readCol.getMappedRange().slice(0)), half = new Uint16Array(readSdf.getMappedRange().slice(0));
  for (const b of [readCol, readSdf, sdfB, colB]) b.destroy();

  status("Letting in the light…", .2);
  for (let z = 0; z < litN[2]; z += 8) { // in slices, so a slow GPU isn't asked for too much at once
    const b = new ArrayBuffer(64); new Float32Array(b, 0, 12).set([...O.map((o) => o - H / 2), H, ...N.map((n) => n * H), 0, ...SUN, 0]); new Uint32Array(b, 48, 4)[0] = z;
    enc = device.createCommandEncoder();
    run(enc, cLight, [{ buffer: buffer(b, BU.UNIFORM) }, sdfT.createView(), linear, litT.createView()], Math.ceil(litN[0] / 4), Math.ceil(litN[1] / 4), 2);
    device.queue.submit([enc.finish()]);
    if (z % 32 === 0) { await device.queue.onSubmittedWorkDone(); status("Letting in the light…", .2 + .2 * z / litN[2]); }
  }

  // ---- The distance field here, for the mesh, what's placed on it, and collisions
  const f16 = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) { const e = (i >> 10) & 31, m = i & 1023, v = e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024); f16[i] = i & 32768 ? -v : v; }
  const NX = N[0], NY = N[1], NXY = N[0] * N[1];
  const sdf = (x, y, z) => {
    x = clamp((x - O[0]) / H, 0, N[0] - 1.001); y = clamp((y - O[1]) / H, 0, N[1] - 1.001); z = clamp((z - O[2]) / H, 0, N[2] - 1.001);
    const i = floor(x), j = floor(y), k = floor(z), a = x - i, b = y - j, c = z - k, q = i + NX * j + NXY * k;
    const p = f16[half[q]] * (1 - a) + f16[half[q + 1]] * a, r = f16[half[q + NX]] * (1 - a) + f16[half[q + NX + 1]] * a;
    const s = f16[half[q + NXY]] * (1 - a) + f16[half[q + NXY + 1]] * a, t = f16[half[q + NXY + NX]] * (1 - a) + f16[half[q + NXY + NX + 1]] * a;
    return (p * (1 - b) + r * b) * (1 - c) + (s * (1 - b) + t * b) * c;
  };
  const column = (x, z, k) => col[(clamp(floor((x - O[0]) / H), 0, N[0] - 1) + N[0] * clamp(floor((z - O[2]) / H), 0, N[2] - 1)) * 4 + k];
  const mesh = await nets(half, f16, N, H, O);

  status("Growing trees and stalactites…", .78);
  await breathe();
  let seed = 20261203;
  const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const drips = [], pines = [], oaks = [];
  for (let n = 0; n < 60000 && drips.length < (low ? 900 : 1900) * 8; n++) {
    const x = 26 + rnd() * 102, z = -34 + rnd() * 50, top = column(x, z, 0);
    let was = -1, floorY = null;
    if (column(x, z, 1) < 1) continue;
    for (let y = -34; y < top - 3; y += .6) {
      const d = sdf(x, y, z);
      if (was < 0 && d >= 0) floorY = y;
      if (was >= 0 && d < 0 && floorY != null) {
        const gap = y - floorY, r = rnd();
        if (gap > 2.4 && sdf(x, y - 1, z) > .55) {
          const len = min(gap * .62, .5 + r * r * 6.5), rad = .1 + len * (.07 + .05 * rnd());
          const column_ = gap < 8 && rnd() < .1;
          drips.push(x, y + .25, z, column_ ? gap + .5 : len, column_ ? .5 : rad, -1, rnd(), column_ ? 1 : 0);
          if (!column_ && gap < 17 && rnd() < .62) { const l2 = min(gap * .35, .3 + r * r * 4); drips.push(x, floorY - .3, z, l2, .16 + l2 * .12, 1, rnd(), 0); }
        }
        floorY = null;
      }
      was = d;
    }
  }
  const sight = ["spring", "waterfall", "bats"].map((n) => [VIEWS[n].eye, VIEWS[n].at]);
  for (let n = 0; n < 9000 && pines.length + oaks.length < (low ? 420 : 950) * 8; n++) {
    const x = O[0] + 4 + rnd() * (N[0] * H - 8), z = O[2] + 4 + rnd() * (N[2] * H - 8), y = column(x, z, 0), hi = x > 26;
    if (column(x, z, 1) < 3.2 || y < 1 || hypot(column(x, z, 2), column(x, z, 3)) > .55 || sdf(x, y - 1.2, z) > -.5) continue;
    if (!hi && (z > -18 && z < 34 && x > -8 || rnd() > .3 + (z < -50) * .7) && rnd() > .04) continue;
    if (sight.some(([e, a]) => { const dx = a[0] - e[0], dz = a[2] - e[2], t = clamp(((x - e[0]) * dx + (z - e[2]) * dz) / (dx * dx + dz * dz), -.1, .95); return hypot(x - e[0] - dx * t, z - e[2] - dz * t) < 6.5; })) continue; // what the viewpoints look at
    if (x > -46 && x < -12 && z > -9 && z < 40) continue; // the wells stay in view
    if (x > -75 && x < -38 && z > -14 && z < 26) continue; // and the rainbow
    if (hi ? sin(x * .09 + 1) + sin(z * .11) + sin((x + z) * .05) < rnd() * 1.6 - 1 : false) continue;
    const pine = hi || z < -55 ? rnd() < .85 : rnd() < .12;
    (pine ? pines : oaks).push(x, y - .2, z, pine ? 5.5 + rnd() * 6 : 4.2 + rnd() * 3.4, rnd() * 6.28, rnd(), pine ? 1 : 0, 0);
  }
  const treeMesh = (pine) => { // leaf cards around a trunk: position, normal, (u, v, seed), -1 for the trunk
    const v = [], quad = (c, n, s, t, u, k) => { const P = (a, b) => [c[0] + s[0] * a + t[0] * b, c[1] + s[1] * a + t[1] * b, c[2] + s[2] * a + t[2] * b]; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]]) v.push(...P(a, b), ...n, a, b, k); };
    for (let i = 0; i < 6; i++) { const a = i / 6 * 2 * PI, b = (i + 1) / 6 * 2 * PI, w = .034, t = pine ? .96 : .6; for (const [q, h] of [[a, 0], [b, 0], [a, 1], [a, 1], [b, 0], [b, 1]]) { const r = w * (h ? .3 : 1.2); v.push(cos(q) * r, h * t, sin(q) * r, cos(q), 0, sin(q), 0, 0, -1); } }
    for (let i = 0; i < (pine ? 74 : 92); i++) {
      const a = i * 2.39996, r1 = rnd(), r2 = rnd(); let c, n, sz;
      if (pine) { const h = .12 + .86 * (i / 74), rr = .26 * (1 - h) ** .8 * (.55 + .5 * r1); c = [cos(a) * rr, h - rr * .35, sin(a) * rr]; n = [cos(a) * .8, .55, sin(a) * .8]; sz = .05 + .12 * (1 - h); }
      else { const y = 1 - 2 * (i + .5) / 92, q = sqrt(1 - y * y), lump = .5 + .5 * sin(a * 3 + y * 4), rr = .22 + .13 * lump + .07 * r1; c = [cos(a) * q * rr * 1.3, .64 + y * rr * .85, sin(a) * q * rr * 1.3]; n = [cos(a) * q, y, sin(a) * q]; sz = .15 + .05 * r2; }
      const l = hypot(...n), m = n.map((x) => x / l), th = r2 * 6.28, e = [cos(th) * .7, sin(th) * .5, sin(th) * .7], d = m[0] * e[0] + m[1] * e[1] + m[2] * e[2];
      let s = e.map((x, k) => x - m[k] * d * .7); const sl = hypot(...s) || 1; s = s.map((x) => x / sl * sz);
      const t = [m[1] * s[2] - m[2] * s[1], m[2] * s[0] - m[0] * s[2], m[0] * s[1] - m[1] * s[0]].map((x) => x * (pine ? .8 : 1));
      quad(c, m, s, t, 0, (i % 9) / 9 + .05);
    }
    return new Float32Array(v);
  };
  const machines = () => { // windmill, its tank, and the artesian well's head
    const v = [], tri = (a, b, c, k, w) => { const x = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], y = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], l = hypot(...n) || 1; for (const p of [a, b, c]) v.push(...p, n[0] / l, n[1] / l, n[2] / l, ...k, w); };
    const quad = (a, b, c, d, k, w = 0) => { tri(a, b, c, k, w); tri(a, c, d, k, w); };
    const beam = (a, b, r0, r1, k, w = 0, seg = 6) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = hypot(...d), f = d.map((x) => x / l), h = abs(f[1]) > .9 ? [1, 0, 0] : [0, 1, 0]; let s = [f[1] * h[2] - f[2] * h[1], f[2] * h[0] - f[0] * h[2], f[0] * h[1] - f[1] * h[0]]; const sl = hypot(...s); s = s.map((x) => x / sl); const t = [f[1] * s[2] - f[2] * s[1], f[2] * s[0] - f[0] * s[2], f[0] * s[1] - f[1] * s[0]]; const P = (o, r, q) => [0, 1, 2].map((i) => o[i] + (s[i] * cos(q) + t[i] * sin(q)) * r); for (let i = 0; i < seg; i++) { const p = i / seg * 2 * PI, q = (i + 1) / seg * 2 * PI; quad(P(a, r0, p), P(b, r1, p), P(b, r1, q), P(a, r0, q), k, w); tri(b, P(b, r1, q), P(b, r1, p), k, w); } };
    const y = column(-29, -2, 0), steel = [.42, .43, .45], rust = [.36, .2, .12], wood = [.3, .2, .12], white = [.78, .78, .74];
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) beam([-29 + a * 1.1, y - .4, -2.6 + b * 1.1], [-29 + a * .14, 9.7, -2.6 + b * .14], .08, .05, steel);
    for (const q of [.25, .5, .75]) { const w = 1.1 - .96 * q, h = y + (9.7 - y) * q; for (const [a, b, c, d] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) beam([-29 + a * w, h, -2.6 + b * w], [-29 + c * w, h, -2.6 + d * w], .04, .04, steel); }
    beam([-29, y - .2, -2], [-29, 9.8, -2.6], .035, .035, steel); beam([-29, 9.9, -3.4], [-29, 9.9, -1.9], .13, .13, rust);
    for (let i = 0; i < 18; i++) { const a = i / 18 * 2 * PI, b = a + .24, P = (q, r, z) => [-29 + cos(q) * r, 9.9 + sin(q) * r, -2 + z]; quad(P(a, .5, .06), P(a, 1.9, .16), P(b, 1.9, -.12), P(b, .5, -.02), i % 6 ? white : rust, 1); }
    for (let i = 0; i < 6; i++) { const a = i / 6 * 2 * PI; beam([-29, 9.9, -2], [-29 + cos(a) * 1.85, 9.9 + sin(a) * 1.85, -2], .03, .03, steel, 1, 4); }
    quad([-29, 9.7, -3.4], [-29, 9.7, -5], [-29, 10.7, -5.2], [-29, 10.1, -3.4], rust); // tail
    beam([-29, y + .9, -2], [-27.4, y + .75, -1.9], .07, .07, steel);
    beam([-26.6, y - .2, -1.9], [-26.6, y + .75, -1.9], 1, 1.02, wood, 0, 14); beam([-26.6, y + .55, -1.9], [-26.6, y + .76, -1.9], .94, .94, [.1, .25, .3], 0, 14);
    const ay = column(-57, -1.2, 0); beam([-57, ay - 1, -1.2], [-57, 2.9, -1.2], .3, .26, steel, 0, 10); beam([-57, 2.6, -1.2], [-57, 2.95, -1.2], .4, .4, rust, 0, 10);
    for (let i = 0; i < 12; i++) { const a = i / 12 * 2 * PI; beam([-57 + cos(a) * 1.8, ay - .4, -1.8 + sin(a) * 1.3], [-57 + cos(a + .4) * 1.8, ay + .25, -1.8 + sin(a + .4) * 1.3], .42, .3, [.42, .4, .36], 0, 5); }
    return new Float32Array(v);
  };
  const ring = (() => { // beyond the baked volume, coarser with distance
    const n = low ? 110 : 170, v = new Float32Array(n * n * 12), q = (i) => { const t = i / n * 2 - 1; return Math.sign(t) * (150 * abs(t) + 620 * abs(t) ** 4); }; let k = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) { v[k++] = q(i + a); v[k++] = q(j + b) - 20; }
    return v;
  })();
  const shapes = []; // what the flight keeps off
  for (let i = 0; i < pines.length; i += 8) shapes.push([pines[i], pines[i + 1], pines[i + 2], pines[i + 3], pines[i + 3] * .24, .1]);
  for (let i = 0; i < oaks.length; i += 8) shapes.push([oaks[i], oaks[i + 1], oaks[i + 2], oaks[i + 3], oaks[i + 3] * .3, oaks[i + 3] * .42]);
  for (let i = 0; i < drips.length; i += 8) if (drips[i + 3] > 1) { const up = drips[i + 5] > 0, r = drips[i + 4]; shapes.push([drips[i], up ? drips[i + 1] : drips[i + 1] - drips[i + 3], drips[i + 2], drips[i + 3], up ? r : .05, up ? .05 : r]); }
  obstacles = near(shapes, [[-29, 0, -2.4, 12.2, 1.6, 2.2], [-57, 0, -1.2, 10, .6, 2]]);
  const VB = BU.VERTEX, f32 = (a) => new Float32Array(a);
  const pineM = treeMesh(1), oakM = treeMesh(0), machM = machines(), cabinM = A.cabinMesh();
  const geo = { pos: buffer(mesh.pos, VB), idx: buffer(mesh.idx, BU.INDEX), n: mesh.idx.length, ring: buffer(ring, VB), ringN: ring.length / 2, drips: buffer(f32(drips), VB), dripN: drips.length / 8, pine: buffer(pineM, VB), pineV: pineM.length / 9, pines: buffer(f32(pines), VB), pineN: pines.length / 8, oak: buffer(oakM, VB), oakV: oakM.length / 9, oaks: buffer(f32(oaks), VB), oakN: oaks.length / 8, mach: buffer(machM, VB), machV: machM.length / 10, cabin: buffer(cabinM, VB), cabinV: cabinM.length / 10, cabins: device.createBuffer({ size: 32 * A.MOST, usage: VB | BU.COPY_DST }) };

  // ---- Pipelines (built while the bake runs)
  async function pipelines() {
    const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, tex = (binding, viewDimension, sampleType = "float") => ({ binding, visibility: VF, texture: { viewDimension, sampleType } });
    const l0 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: VF, buffer: {} }, { binding: 1, visibility: VF, sampler: {} }, tex(2, "3d"), tex(3, "3d"), tex(4, "3d"), { binding: 5, visibility: VF, sampler: {} }, tex(6, "2d", "unfilterable-float")] });
    const depE = { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "depth", multisampled: SAMPLES > 1 } }, te = (b) => ({ binding: b, visibility: GPUShaderStage.FRAGMENT, texture: {} });
    const lDep = device.createBindGroupLayout({ entries: [depE] }), lComp = device.createBindGroupLayout({ entries: [depE, te(1), te(2), te(3)] }), lWater = device.createBindGroupLayout({ entries: [depE, te(1)] });
    const lp0 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: VF, buffer: {} }, { binding: 1, visibility: VF, sampler: {} }] }), lp1 = device.createBindGroupLayout({ entries: [te(0), te(1)] });
    const pl = (...g) => device.createPipelineLayout({ bindGroupLayouts: g });
    const C = W.COMMON, mG = shader("ground", C + W.GROUND_GEO + W.GROUND), mC = shader("cap", C + W.GROUND_GEO + W.CAP), mS = shader("sky", C + W.SKY), mP = shader("plants", C + W.PLANTS), mT = shader("things", C + W.THINGS), mM = shader("march", C + W.MARCH), mK = shader("composite", C + W.COMPOSITE), mW = shader("water", C + W.GROUND_GEO + W.WATER), mB = shader("post", W.POST), mA = shader("cabin", C + A.CABIN), mF = shader("found", C + A.FOUND);
    const attr = (...f) => { let o = 0, s = 0; return f.map((x) => { const r = { shaderLocation: s++, offset: o, format: x }; o += x === "float32x2" ? 8 : x === "float32x3" ? 12 : 16; return r; }); };
    const inst = (loc) => ({ arrayStride: 32, stepMode: "instance", attributes: [{ shaderLocation: loc, offset: 0, format: "float32x4" }, { shaderLocation: loc + 1, offset: 16, format: "float32x4" }] });
    const solid = (module, v, f, o = {}) => device.createRenderPipelineAsync({ label: v + f, layout: pl(l0), vertex: { module, entryPoint: v, buffers: o.buffers || [], constants: o.constants }, fragment: { module, entryPoint: f, targets: [{ format: HDR }] }, primitive: { topology: o.topology || "triangle-list", cullMode: o.cull || "none" }, depthStencil: { format: "depth32float", depthWriteEnabled: o.write !== false, depthCompare: o.compare || "greater" }, multisample: { count: SAMPLES, alphaToCoverageEnabled: !!o.a2c && SAMPLES > 1 } });
    const full = (module, f, layout, targets, v = "vs") => device.createRenderPipelineAsync({ label: f, layout, vertex: { module, entryPoint: v }, fragment: { module, entryPoint: f, targets }, primitive: {} });
    const over = { color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" }, alpha: { srcFactor: "one", dstFactor: "one" } };
    const clear = (v, f, topology = "triangle-list") => device.createRenderPipelineAsync({ label: v + f, layout: pl(l0, lWater), vertex: { module: mW, entryPoint: v }, fragment: { module: mW, entryPoint: f, targets: [{ format: HDR, blend: over }] }, primitive: { topology } });
    const treeB = [{ arrayStride: 36, attributes: attr("float32x3", "float32x3", "float32x3") }, inst(3)];
    const list = {
      ground: solid(mG, "vs", "fs", { buffers: [{ arrayStride: 12, attributes: attr("float32x3") }], cull: "back" }),
      ring: solid(mG, "vr", "fr", { buffers: [{ arrayStride: 8, attributes: attr("float32x2") }] }),
      cap: solid(mC, "vs", "fs", { topology: "triangle-strip" }),
      sky: solid(mS, "vs", "fs", { compare: "greater-equal", write: false }),
      trees: solid(mP, "vs", "fs", { buffers: treeB, a2c: true }),
      grass: solid(mP, "vg", "fg", { topology: "triangle-strip", constants: { GN: low ? 130 : 230 } }),
      drips: solid(mT, "vd", "fd", { buffers: [inst(0)] }),
      mach: solid(mT, "vm", "fm", { buffers: [{ arrayStride: 40, attributes: attr("float32x3", "float32x3", "float32x4") }] }),
      cabin: solid(mA, "vs", "fs", { buffers: [{ arrayStride: 40, attributes: attr("float32x3", "float32x3", "float32x4") }, inst(3)] }),
      found: solid(mF, "vs", "fs", { buffers: [{ arrayStride: 40, attributes: attr("float32x3", "float32x3", "float32x4") }] }),
      bats: solid(mT, "vb", "fb2"), fish: solid(mT, "vf", "fb2"),
      march: full(mM, "fs", pl(l0, lDep), [{ format: HDR }, { format: HDR }]),
      comp: full(mK, "fs", pl(l0, lComp), [{ format: HDR }]),
      water: clear("vw", "fw"), cutw: clear("vc", "fc", "triangle-strip"), falls: clear("vl", "fl"), puffs: clear("vp", "fp"), rain: clear("vr", "fr"), seep: clear("vq2", "fq"),
      down: full(mB, "down", pl(lp0, lp1), [{ format: HDR }]),
      up: full(mB, "upf", pl(lp0, lp1), [{ format: HDR, blend: { color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" }, alpha: { srcFactor: "one", dstFactor: "zero" } } }]),
      fin: full(mB, "fin", pl(lp0, lp1), [{ format }]),
    };
    const out = { l0, lDep, lComp, lWater, lp0, lp1 }, got = await Promise.allSettled(Object.entries(list).map(async ([k, p]) => { out[k] = await p; }));
    await Promise.allSettled(modules);
    got.forEach((g, i) => { if (g.status === "rejected") errors.push(Object.keys(list)[i] + ": " + String(g.reason.message).slice(0, 400)); });
    return out;
  }
  status("Filling the aquifers…", .88);
  const P = await pipes;
  api.errors = errors;
  if (errors.length) throw new Error(errors.join(" || "));

  const uf = new Float32Array(80), uBuf = device.createBuffer({ size: 320, usage: BU.UNIFORM | BU.COPY_DST });
  const g0 = device.createBindGroup({ layout: P.l0, entries: [{ buffer: uBuf }, linear, sdfT.createView(), litT.createView(), noiT.createView(), repeat, hgtT.createView()].map((resource, binding) => ({ binding, resource })) });
  const gp0 = device.createBindGroup({ layout: P.lp0, entries: [{ binding: 0, resource: { buffer: uBuf } }, { binding: 1, resource: linear }] });
  const qs = timed ? device.createQuerySet({ type: "timestamp", count: 2 }) : null, qb = timed && device.createBuffer({ size: 16, usage: BU.QUERY_RESOLVE | BU.COPY_SRC }), qr = timed && device.createBuffer({ size: 16, usage: BU.MAP_READ | BU.COPY_DST });
  gpu = { device, context, sdf, column, P, geo, uf, uBuf, g0, gp0, O, N, H, SUN, SAMPLES, low, scale: low ? .75 : 1, w: 0, h: 0, rt: null, qs, qb, qr, qBusy: false, ms: 0, timed, tris: mesh.idx.length / 3 };
  // passes and their descriptors are kept between frames. Only the canvas's own view is new each time.
  resize();
  let timer; new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(resize, 120); }).observe(canvas);
  device.lost.then((i) => { if (i.reason !== "destroyed") fail(new Error("The graphics device was lost. Reload to start again.")); });
  status("Filling the aquifers…", 1);
}

// Surface nets over the baked distances: one vertex in each cell the surface passes through
async function nets(half, f16, N, H, O) {
  const [X, Y, Z] = N, XY = X * Y; let pos = new Float32Array(1 << 20), np = 0, idx = new Uint32Array(1 << 21), ni = 0, A = new Int32Array(XY), B = new Int32Array(XY);
  for (let z = 0; z < Z - 1; z++) {
    for (let y = 0; y < Y - 1; y++) {
      let q = X * y + XY * z, m0 = (half[q] >> 15) | (half[q + X] >> 15 << 1) | (half[q + XY] >> 15 << 2) | (half[q + XY + X] >> 15 << 3);
      for (let x = 0; x < X - 1; x++, q++) {
        const m1 = (half[q + 1] >> 15) | (half[q + X + 1] >> 15 << 1) | (half[q + XY + 1] >> 15 << 2) | (half[q + XY + X + 1] >> 15 << 3), a = m0; m0 = m1;
        if ((a === 0 && m1 === 0) || (a === 15 && m1 === 15)) continue;
        let n = 0, sx = 0, sy = 0, sz = 0;
        const d0 = f16[half[q]], d1 = f16[half[q + 1]], d2 = f16[half[q + X]], d3 = f16[half[q + X + 1]], d4 = f16[half[q + XY]], d5 = f16[half[q + XY + 1]], d6 = f16[half[q + XY + X]], d7 = f16[half[q + XY + X + 1]];
        if (d0 < 0 !== d1 < 0) { sx += d0 / (d0 - d1); n++; } if (d2 < 0 !== d3 < 0) { sx += d2 / (d2 - d3); sy++; n++; } if (d4 < 0 !== d5 < 0) { sx += d4 / (d4 - d5); sz++; n++; } if (d6 < 0 !== d7 < 0) { sx += d6 / (d6 - d7); sy++; sz++; n++; }
        if (d0 < 0 !== d2 < 0) { sy += d0 / (d0 - d2); n++; } if (d1 < 0 !== d3 < 0) { sy += d1 / (d1 - d3); sx++; n++; } if (d4 < 0 !== d6 < 0) { sy += d4 / (d4 - d6); sz++; n++; } if (d5 < 0 !== d7 < 0) { sy += d5 / (d5 - d7); sx++; sz++; n++; }
        if (d0 < 0 !== d4 < 0) { sz += d0 / (d0 - d4); n++; } if (d1 < 0 !== d5 < 0) { sz += d1 / (d1 - d5); sx++; n++; } if (d2 < 0 !== d6 < 0) { sz += d2 / (d2 - d6); sy++; n++; } if (d3 < 0 !== d7 < 0) { sz += d3 / (d3 - d7); sx++; sy++; n++; }
        if (!n) continue;
        if (np * 3 + 3 > pos.length) { const b = new Float32Array(pos.length * 2); b.set(pos); pos = b; }
        if (ni + 18 > idx.length) { const b = new Uint32Array(idx.length * 2); b.set(idx); idx = b; }
        pos[np * 3] = O[0] + (x + sx / n) * H; pos[np * 3 + 1] = O[1] + (y + sy / n) * H; pos[np * 3 + 2] = O[2] + (z + sz / n) * H;
        const c = x + X * y, v = (B[c] = np++);
        const face = (p, r, s, flip) => { if (flip) { idx[ni++] = v; idx[ni++] = p; idx[ni++] = r; idx[ni++] = r; idx[ni++] = p; idx[ni++] = s; } else { idx[ni++] = v; idx[ni++] = r; idx[ni++] = p; idx[ni++] = r; idx[ni++] = s; idx[ni++] = p; } };
        if (y && z && d0 < 0 !== d1 < 0) face(B[c - X], A[c], A[c - X], d0 < 0);
        if (x && z && d0 < 0 !== d2 < 0) face(A[c], B[c - 1], A[c - 1], d0 < 0);
        if (x && y && d0 < 0 !== d4 < 0) face(B[c - 1], B[c - X], B[c - X - 1], d0 < 0);
      }
    }
    const t = A; A = B; B = t;
    if (z % 16 === 15) { status("Carving caves…", .42 + .34 * z / Z); await breathe(); }
  }
  return { pos: pos.subarray(0, np * 3), idx: idx.subarray(0, ni) };
}

// ---- Render targets, made again only when the size changes
function resize() {
  const g = gpu; if (!g || g.fixed) return;
  const dpr = min(devicePixelRatio || 1, 2), w0 = canvas.clientWidth * dpr, h0 = canvas.clientHeight * dpr;
  if (!w0 || !h0) return;
  const k = min(1, sqrt(3.69e6 / (w0 * h0))) * g.scale; targets(max(2, floor(w0 * k)), max(2, floor(h0 * k)));
}
function targets(w, h) {
  const g = gpu, d = g.device, TU = GPUTextureUsage, RT = TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING;
  if (g.rt && w === g.w && h === g.h) return;
  if (g.rt) for (const t of g.rt.all) t.destroy();
  canvas.width = g.w = w; canvas.height = g.h = h;
  const all = [], tex = (tw, th, format, usage = RT, sampleCount = 1) => { const t = d.createTexture({ size: [max(1, tw), max(1, th)], format, usage, sampleCount }); all.push(t); return t; };
  const HDR = "rgba16float", ms = g.SAMPLES > 1 ? tex(w, h, HDR, TU.RENDER_ATTACHMENT, g.SAMPLES) : null, dep = tex(w, h, "depth32float", RT, g.SAMPLES), a = tex(w, h, HDR), b = tex(w, h, HDR, RT | TU.COPY_SRC), c = tex(w, h, HDR, RT | TU.COPY_DST), hw = w >> 1, hh = h >> 1, s = tex(hw, hh, HDR), t = tex(hw, hh, HDR);
  const bl = []; for (let i = 0; i < 6; i++) bl.push(tex(hw >> i, hh >> i, HDR));
  const v = (x) => x.createView(), bg = (layout, ...r) => d.createBindGroup({ layout, entries: r.map((resource, binding) => ({ binding, resource })) });
  const pass = (view, loadOp = "clear") => ({ colorAttachments: [{ view: v(view), loadOp, storeOp: "store", clearValue: [0, 0, 0, 1] }] });
  const P = g.P, av = v(a), bv = v(b);
  g.rt = {
    all, b, c, size: [w, h],
    opaque: { colorAttachments: [ms ? { view: v(ms), resolveTarget: av, loadOp: "clear", storeOp: "discard", clearValue: [0, 0, 0, 1] } : { view: av, loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 1] }], depthStencilAttachment: { view: v(dep), depthClearValue: 0, depthLoadOp: "clear", depthStoreOp: "store" } },
    march: { colorAttachments: [s, t].map((x) => ({ view: v(x), loadOp: "clear", storeOp: "store" })) },
    comp: pass(b), water: pass(b, "load"),
    down: bl.map((x) => pass(x)), up: bl.slice(0, -1).map((x) => pass(x, "load")),
    final: { colorAttachments: [{ view: null, loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 1] }] },
    gM: bg(P.lDep, v(dep)), gC: bg(P.lComp, v(dep), av, v(s), v(t)), gW: bg(P.lWater, v(dep), v(c)),
    gD: bl.map((x, i) => bg(P.lp1, i ? v(bl[i - 1]) : bv, bv)), gU: bl.slice(0, -1).map((x, i) => bg(P.lp1, v(bl[i + 1]), bv)), gF: bg(P.lp1, bv, v(bl[0])),
  };
  if (g.qs) { g.rt.opaque.timestampWrites = { querySet: g.qs, beginningOfPassWriteIndex: 0 }; g.rt.final.timestampWrites = { querySet: g.qs, endOfPassWriteIndex: 1 }; }
}

// ---- The frame
const tableAt = (x, z) => { const dx = x + 29; return GROUND - water.feet / FT + water.rise * smooth(10, 60, x) - water.pump * log(1 + 900 / (dx * dx + z * z + .8)) * (1 - smooth(6, 26, x)); };
const lensAt = (asp) => tan(min(.5, 1.05 / max(asp, .6) * .62)) * (asp < 1 ? 1.25 : 1); // half the view's height, a meter away
function uniforms() {
  const g = gpu, u = g.uf, cp = cos(cam.pitch + cam.sy), sp = sin(cam.pitch + cam.sy), yw = cam.yaw + cam.sx, cy = cos(yw), sy = sin(yw);
  const fx = sy * cp, fy = sp, fz = -cy * cp, rx = cy, rz = sy, ux = -sy * sp, uy = cp, uz = cy * sp; // right has no y
  const asp = g.w / g.h, th = lensAt(asp) * lens / (g.fixed ? 1 : flight.zoom), tw = th * asp, n = .08, ex = cam.x, ey = cam.y, ez = cam.z;
  const dr = -(rx * ex + rz * ez), du = -(ux * ex + uy * ey + uz * ez), df = -(fx * ex + fy * ey + fz * ez);
  u[0] = rx / tw; u[1] = ux / th; u[2] = 0; u[3] = fx; u[4] = 0; u[5] = uy / th; u[6] = 0; u[7] = fy; u[8] = rz / tw; u[9] = uz / th; u[10] = 0; u[11] = fz; u[12] = dr / tw; u[13] = du / th; u[14] = n; u[15] = df;
  u[16] = ex; u[17] = ey; u[18] = ez; u[19] = time; u[20] = rx; u[21] = 0; u[22] = rz; u[23] = tw; u[24] = ux; u[25] = uy; u[26] = uz; u[27] = th; u[28] = fx; u[29] = fy; u[30] = fz; u[31] = n;
  u[32] = g.SUN[0]; u[33] = g.SUN[1]; u[34] = g.SUN[2]; u[35] = fade; u[36] = g.w; u[37] = g.h; u[38] = 1 / g.w; u[39] = 1 / g.h;
  u[40] = GROUND - water.feet / FT; u[41] = water.rise; u[42] = water.pump; u[43] = water.flow;
  const c = cutNow * cutNow * (3 - 2 * cutNow); u[44] = cutNow < .001 ? 1e4 : 62 * (1 - c); u[45] = smooth(0, .12, cutNow); u[46] = head; u[47] = ey < tableAt(ex, ez) && ez < u[44] && g.sdf(ex, ey, ez) > -.3 ? 1 : 0;
  u[48] = rainOn; u[49] = water.spring; u[51] = water.art; u[52] = g.O[0]; u[53] = g.O[1]; u[54] = g.O[2]; u[55] = g.H; u[56] = g.N[0] * g.H; u[57] = g.N[1] * g.H; u[58] = g.N[2] * g.H; u[60] = g.N[0]; u[61] = g.N[2]; u[62] = .86; u[63] = wheel; u.set(cabinU, 64);
  g.device.queue.writeBuffer(g.uBuf, 0, u);
}
function draw() {
  const g = gpu, P = g.P, R = g.rt, o = g.geo, e = g.device.createCommandEncoder();
  uniforms();
  let p = e.beginRenderPass(R.opaque); p.setBindGroup(0, g.g0);
  p.setPipeline(P.ground); p.setVertexBuffer(0, o.pos); p.setIndexBuffer(o.idx, "uint32"); p.drawIndexed(o.n);
  p.setPipeline(P.drips); p.setVertexBuffer(0, o.drips); p.draw(324, o.dripN);
  if (cutNow > .001) { p.setPipeline(P.cap); p.draw(4); }
  p.setPipeline(P.ring); p.setVertexBuffer(0, o.ring); p.draw(o.ringN);
  p.setPipeline(P.mach); p.setVertexBuffer(0, o.mach); p.draw(o.machV);
  if (o.foundV) { p.setPipeline(P.found); p.setVertexBuffer(0, o.found); p.draw(o.foundV); }
  if (cabinN) { p.setPipeline(P.cabin); p.setVertexBuffer(0, o.cabin); p.setVertexBuffer(1, o.cabins); p.draw(o.cabinV, cabinN); }
  p.setPipeline(P.trees); p.setVertexBuffer(0, o.pine); p.setVertexBuffer(1, o.pines); p.draw(o.pineV, o.pineN); p.setVertexBuffer(0, o.oak); p.setVertexBuffer(1, o.oaks); p.draw(o.oakV, o.oakN);
  if (head < .9) { p.setPipeline(P.grass); p.draw(8, g.low ? 16900 : 52900); }
  p.setPipeline(P.bats); p.draw(24, 420); p.setPipeline(P.fish); p.draw(180, 180);
  p.setPipeline(P.sky); p.draw(3); p.end();
  p = e.beginRenderPass(R.march); p.setBindGroup(0, g.g0); p.setBindGroup(1, R.gM); p.setPipeline(P.march); p.draw(3); p.end();
  p = e.beginRenderPass(R.comp); p.setBindGroup(0, g.g0); p.setBindGroup(1, R.gC); p.setPipeline(P.comp); p.draw(3); p.end();
  e.copyTextureToTexture(copyFrom(R.b), copyTo(R.c), R.size);
  p = e.beginRenderPass(R.water); p.setBindGroup(0, g.g0); p.setBindGroup(1, R.gW);
  p.setPipeline(P.water); p.draw(90000, 3); p.setPipeline(P.falls); p.draw(2400, 6);
  if (cutNow > .001) { p.setPipeline(P.cutw); p.draw(4); p.setPipeline(P.seep); p.draw(6, 2900); }
  p.setPipeline(P.puffs); p.draw(6, 620 + 30 * cabinN); if (rainOn > 0) { p.setPipeline(P.rain); p.draw(6, g.low ? 6000 : 16000); } p.end();
  for (let i = 0; i < R.down.length; i++) { p = e.beginRenderPass(R.down[i]); p.setPipeline(P.down); p.setBindGroup(0, g.gp0); p.setBindGroup(1, R.gD[i]); p.draw(3); p.end(); }
  for (let i = R.up.length - 1; i >= 0; i--) { p = e.beginRenderPass(R.up[i]); p.setPipeline(P.up); p.setBindGroup(0, g.gp0); p.setBindGroup(1, R.gU[i]); p.draw(3); p.end(); }
  R.final.colorAttachments[0].view = g.context.getCurrentTexture().createView();
  p = e.beginRenderPass(R.final); p.setPipeline(P.fin); p.setBindGroup(0, g.gp0); p.setBindGroup(1, R.gF); p.draw(3); p.end();
  const time_ = g.timed && !g.qBusy;
  if (time_) { e.resolveQuerySet(g.qs, 0, 2, g.qb, 0); e.copyBufferToBuffer(g.qb, 0, g.qr, 0, 16); }
  g.device.queue.submit([e.finish()]);
  if (time_) { g.qBusy = true; return g.qr.mapAsync(GPUMapMode.READ).then(readTime, () => { g.qBusy = false; }); }
}
const cf = { texture: null }, ct = { texture: null }, copyFrom = (t) => { cf.texture = t; return cf; }, copyTo = (t) => { ct.texture = t; return ct; };
function readTime() { const g = gpu, a = new BigUint64Array(g.qr.getMappedRange()), v = Number(a[1] - a[0]) / 1e6; g.qr.unmap(); g.qBusy = false; if (v > 0 && v < 1000) { g.last = v; g.ms = g.ms ? g.ms * .95 + v * .05 : v; } return v; }

let last = 0, calmFrames = 0, shown = 0, slowDt = 16;
function frame(now) {
  requestAnimationFrame(frame);
  const g = gpu, dt = min(.05, (now - last) / 1000); last = now;
  if (paused || document.hidden || !g || !g.rt || g.fixed) { calmFrames = 0; return; }
  step(dt);
  if (flight.still) { calmFrames = 0; if (stir()) draw(); return; }
  draw();
  // lower the resolution when frames take too long, and raise it again when there's room
  slowDt = slowDt * .95 + dt * 50;
  if (++calmFrames > 150) { const ms = g.ms || slowDt; let s = g.scale; if (ms > 13.5 || (!g.ms && slowDt > 24)) s = max(.5, s - .12); else if (ms < 6.5 && s < 1 && !g.low) s = min(1, s + .08); if (s !== g.scale) { g.scale = s; resize(); } calmFrames = 0; }
  if (!$("gw-stats").hidden && now - shown > 500) { shown = now; $("gw-stats").textContent = `${g.w} × ${g.h}\nGPU ${g.ms.toFixed(1)} ms | frame ${slowDt.toFixed(1)} ms\n${(g.tris / 1000) | 0}k ground triangles\n${cam.x.toFixed(1)} ${cam.y.toFixed(1)} ${cam.z.toFixed(1)}`; }
}
// While everything's stopped, whether to draw: when the view or the water changed, and now and then for anything else
const seen = new Float64Array(13); let quiet = 0, tick = 0;
function differs(i, v) { if (abs(seen[i] - v) < 1e-4) return; seen[i] = v; quiet = 4; }
function stir() {
  differs(0, cam.x); differs(1, cam.y); differs(2, cam.z); differs(3, cam.yaw + cam.sx); differs(4, cam.pitch + cam.sy); differs(5, water.feet); differs(6, cutNow); differs(7, fade); differs(8, flight.zoom); differs(9, head); differs(10, gpu.w); differs(11, gpu.h); differs(12, lens);
  if (quiet > 0) { quiet--; return true; }
  return !(tick = (tick + 1) % 15);
}
function step(dt) {
  const g = gpu, w = flight.still ? 0 : dt; time += w; // w: for what moves by itself, which can be stopped
  // water: the slider or seasons move it, and everything that depends on it follows
  if (years && w) { yearT = (yearT + w / 40) % 1; seasonTo(yearT); showFeet(); }
  water.feet += (water.to - water.feet) * (1 - exp(-dt * 1.6));
  const base = GROUND - water.feet / FT, spr = base + water.rise * smooth(10, 60, 33);
  water.rise = 4 * smooth(50, 12, water.feet) + .6; water.spring = smooth(-3.6, -1.2, spr); water.flow = .12 + .88 * smooth(48, 14, water.feet);
  water.pump = 1.5 * smooth(44, 34, water.feet); water.art = 7.5 * smooth(44, 8, water.feet); wheel -= w * (.15 + water.pump * .75);
  const c0 = cutNow; cutNow = clamp(cutNow + Math.sign(cutTo - cutNow) * min(abs(cutTo - cutNow), dt / 1.6), 0, 1); if (c0 !== cutNow && cutTo) cam.idle = 0;
  fade += (fadeTo - fade) * (1 - exp(-dt * 9));
  if (leapTo && fade < .06) land();
  const at = going && fade < .06;
  if (at) { place(going); if (going === "cross-section") flight.zoomTo(1); going = null; fadeTo = 1; if (flyFrom) { flyFrom = false; takeOff(); } }
  const wide = VIEWS[current]?.fov || (flight.on ? 1.22 : 1); if (!flight.still) lens += (wide - lens) * (1 - exp(-dt * .8)); else if (at) lens = wide;
  if (touring && w) { tourT += dt * (fast() ? FAST : 1); if (tourT > 10) { tourT = 0; const n = NAMES[(NAMES.indexOf(current) + 1) % NAMES.length]; go(n); } }
  // the camera
  const cp = cos(cam.pitch), fx = sin(cam.yaw) * cp, fy = sin(cam.pitch), fz = -cos(cam.yaw) * cp, rx = cos(cam.yaw), rz = sin(cam.yaw);
  const f = keys[0] - keys[1], r = keys[3] - keys[2], v = keys[4] - keys[5], sp = keys[6] ? 34 : 12, k = 1 - exp(-dt * 5);
  const moving = f || r || v; cam.idle = moving || dragging ? 0 : cam.idle + w;
  cam.vx += ((fx * f + rx * r) * sp - cam.vx) * k; cam.vy += ((fy * f + v) * sp - cam.vy) * k; cam.vz += ((fz * f + rz * r) * sp - cam.vz) * k;
  cam.x += cam.vx * dt; cam.y += cam.vy * dt; cam.z += cam.vz * dt;
  if (!g.fixed) {
    flight.step(dt);
    if (cutNow > .02 && faceAt() > 0) keepOn((1 - exp(-dt * 12)) * smooth(.02, .6, cutNow));
    if (flight.on) { cam.idle = 0; if (closeCut > 0 && (closeCut -= dt) <= 0) { if (cam.y > g.column(cam.x, min(cam.z, 56), 0) + 3.5) setCut(0); else closeCut = .5; } }
  }
  const sway = calm ? 0 : smooth(1.5, 6, cam.idle); cam.sx = sin(time * .13) * .045 * sway; cam.sy = sin(time * .17 + 1) * .018 * sway;
  collide();
  const l = darkness(); head += (l - head) * (1 - exp(-dt * 2));
  if (audio) audio.follow(dt);
}
function collide() {
  const g = gpu; cam.x = clamp(cam.x, -124, 124); cam.z = clamp(cam.z, -108, max(150, backTo)); backTo = min(backTo, cam.z); cam.y = clamp(cam.y, -44, 75);
  for (let i = 0; i < 6; i++) { // out of a cabin's walls
    const d = cabinAt(cam.x, cam.y, cam.z); if (d > .5) break;
    const e = .2, nx = cabinAt(cam.x + e, cam.y, cam.z) - cabinAt(cam.x - e, cam.y, cam.z), ny = cabinAt(cam.x, cam.y + e, cam.z) - cabinAt(cam.x, cam.y - e, cam.z), nz = cabinAt(cam.x, cam.y, cam.z + e) - cabinAt(cam.x, cam.y, cam.z - e), l = hypot(nx, ny, nz) || 1;
    cam.x += nx / l * (.5 - d); cam.y += max(ny, 0) / l * (.5 - d); cam.z += nz / l * (.5 - d);
  }
  const cutZ = cutNow > .02 ? 62 * (1 - cutNow) : 1e4;
  if (cam.z > cutZ + .5) return;
  if (cam.z > 57) { const y = g.column(cam.x, 56, 0) + 3; if (cam.y < y) cam.y = y; return; }
  for (let i = 0; i < 4; i++) {
    const d = g.sdf(cam.x, cam.y, cam.z); if (d > .75) return;
    const e = .5, nx = g.sdf(cam.x + e, cam.y, cam.z) - g.sdf(cam.x - e, cam.y, cam.z), ny = g.sdf(cam.x, cam.y + e, cam.z) - g.sdf(cam.x, cam.y - e, cam.z), nz = g.sdf(cam.x, cam.y, cam.z + e) - g.sdf(cam.x, cam.y, cam.z - e), l = hypot(nx, ny, nz) || 1, m = min(.75 - d, 2);
    if (d < -6) { cam.y = max(cam.y, g.column(cam.x, cam.z, 0) + 2); return; }
    cam.x += nx / l * m; cam.y += ny / l * m; cam.z += nz / l * m;
  }
}
// With the cutaway open, the world ends at its face: the view stays on that, or from behind it, on the land (nothing allocated)
const SIDE = 408, wrapped = (a) => a - 2 * PI * Math.round(a / (2 * PI));
const faceAt = () => cam.z - 62 * (1 - cutNow * cutNow * (3 - 2 * cutNow)); // meters in front of the face
function within(a, p) {
  const asp = gpu.w / gpu.h, th = lensAt(asp) * lens / flight.zoom, tw = th * asp * 1.08, far = faceAt();
  if (far > 0 && p < 0 && cam.y + far * Math.tan(max(p - Math.atan(th), -1.5)) < min(-128, cam.y - far * th * 1.1)) return false; // down to the bedrock
  const ca = cos(a), sa = sin(a), cp = cos(p), sp = sin(p), across = -clamp(sp / max(cp, .01), -th, th); // the horizon, in the view
  for (let i = 0; i < 4; i++) { // the view's lower corners, and the horizon's ends
    const s = i & 1 ? tw : -tw, v = i & 2 ? across : -th * 1.05, dx = sa * cp + s * ca - v * sa * sp, dy = sp + v * cp, dz = -ca * cp + s * sa + v * ca * sp;
    if (dz > -.02) return false;
    if (far > 0) { const t = far / -dz; if (abs(cam.x + dx * t) > SIDE || cam.y + dy * t < -790) return false; }
  }
  return true;
}
function keepOn(k) { // turns the view back on, by k of the way
  const a = wrapped(cam.yaw), p = cam.pitch; if (within(a, p)) return;
  let t = 1, y = 1;
  if (!within(0, p)) { t = 0; for (let i = 0, d = .5; i < 10; i++, d /= 2) if (within(0, p * (t + d))) t += d; }
  if (!within(a, p * t)) { y = 0; for (let i = 0, d = .5; i < 10; i++, d /= 2) if (within(a * (y + d), p * t)) y += d; }
  cam.yaw -= a * (1 - y) * k; cam.pitch -= p * (1 - t) * k;
}
function darkness() { // 1 well inside a cave, for the headlamp
  const g = gpu; if (cam.z > 55 || (cutNow > .02 && cam.z > 62 * (1 - cutNow))) return 0;
  const top = g.column(cam.x, cam.z, 0); if (cam.y > top - 1.5) return 0;
  let open = 0; for (let i = 0; i < 5; i++) { let ok = 1; const a = i * 1.2566, dx = cos(a) * .35, dz = sin(a) * .35; for (let s = 2; s < 34; s += 2) if (g.sdf(cam.x + dx * s, cam.y + s, cam.z + dz * s) < 0) { ok = 0; break; } open += ok; }
  return 1 - open / 5;
}
function place(name) {
  const v = VIEWS[name], dx = v.at[0] - v.eye[0], dy = v.at[1] - v.eye[1], dz = v.at[2] - v.eye[2];
  cam.x = v.eye[0]; cam.y = v.eye[1]; cam.z = v.eye[2]; cam.yaw = Math.atan2(dx, -dz); cam.pitch = Math.atan2(dy, hypot(dx, dz)); cam.vx = cam.vy = cam.vz = 0; cam.idle = 2; lens = v.fov || 1;
  if (name === "cross-section" && gpu) { const a = gpu.w / gpu.h, th = lensAt(a) * lens; cam.z = backTo = max(140 / (th * a), 52 / th); } // all of it, end to end and top to bottom
  setCut(v.cut); if (!v.cut) cutNow = 0; // no slow closing over the new view
  head = darkness();
}
// To a hotspot at once: the view darkens, and the flight goes on there
let leapTo = null;
function leap(p, at, h) { setTour(false); going = null; flyFrom = false; leapTo = { p, at }; fadeTo = 0; if (h.says) caption(h.says); }
function land() {
  const { p, at } = leapTo, dx = at[0] - p[0], dy = at[1] - p[1], dz = at[2] - p[2]; leapTo = null;
  cam.x = p[0]; cam.y = p[1]; cam.z = p[2]; cam.yaw = Math.atan2(dx, -dz); cam.pitch = clamp(Math.atan2(dy, hypot(dx, dz)), -1.2, 1.2); cam.vx = cam.vy = cam.vz = cam.sx = cam.sy = 0; head = darkness(); fadeTo = 1;
  if (cutTo) closeCut = 1; flight.hold();
}
let capT;
function go(name, fly = false) {
  flight.stop(); flyFrom = fly; leapTo = null; current = name; going = name; fadeTo = 0; closeCut = 0;
  for (const b of $("gw-viewlist").children) b.setAttribute("aria-pressed", String(b.dataset.view === name));
  caption(VIEWS[name].shows);
}
function caption(t) { const c = $("gw-caption"); c.textContent = t[0].toUpperCase() + t.slice(1); c.classList.add("on"); clearTimeout(capT); capT = setTimeout(() => c.classList.remove("on"), 5000); }
const setCut = (on) => { cutTo = on ? 1 : 0; $("gw-cut").setAttribute("aria-pressed", String(!!on)); };
const seasonTo = (t) => { water.to = 13 + 34 * (.5 - .5 * cos(2 * PI * t)); };
const showFeet = () => { $("gw-feet").textContent = Math.round(water.to) + " ft down"; $("gw-depth").value = 55 - water.to; };
const setYears = (on) => { years = on; $("gw-years").setAttribute("aria-pressed", String(on)); };
const setTour = (on) => { touring = on; tourT = 0; $("gw-tour").setAttribute("aria-pressed", String(on)); };

// ---- The fly-through (../flythru.js): from a viewpoint at random, a little off it
// What it flies to and through is in hotspots.csv.
let obstacles = null; // trees, stalactites and the windmill by 8 m cells
function near(...lists) {
  const n = 36, cells = Array.from({ length: n * n }, () => []);
  for (const o of lists.flat()) { const i = clamp(floor((o[0] + 144) / 8), 0, n - 1), k = clamp(floor((o[2] + 144) / 8), 0, n - 1); cells[i + n * k].push(...o); }
  return { n, cells: cells.map((c) => new Float32Array(c)) };
}
function cabinAt(x, y, z) { // meters to the nearest cabin's box
  let d = 1e3;
  for (let i = 0; i < cabinN * 4; i += 4) {
    const c = cos(cabinU[i + 3]), s = sin(cabinU[i + 3]), px = x - cabinU[i], pz = z - cabinU[i + 2];
    const a = abs(px * c - pz * s - A.MID[0]) - A.HALF[0], b = abs(y - cabinU[i + 1] - A.MID[1]) - A.HALF[1], e = abs(px * s + pz * c - A.MID[2]) - A.HALF[2];
    d = min(d, hypot(max(a, 0), max(b, 0), max(e, 0)) + min(max(a, b, e), 0));
  }
  return d;
}
function around(x, y, z) { // meters to what's nearest, for the flight
  const g = gpu, cutZ = cutNow > .02 ? 62 * (1 - cutNow) : 1e4;
  let d = min(116 - abs(x), z + 100, max(142, backTo + 8) - z, 66 - y, y + 41);
  if (z > cutZ + .5) d = min(d, max(z - cutZ, g.sdf(x, y, cutZ)));
  else if (z > 57) d = min(d, y - g.column(x, 56, 0) - 3);
  else d = min(d, g.sdf(x, y, z));
  if (d < 0) return d;
  d = min(d, cabinAt(x, y, z));
  const n = obstacles.n, i = clamp(floor((x + 144) / 8), 1, n - 2), k = clamp(floor((z + 144) / 8), 1, n - 2);
  for (let q = k - 1; q <= k + 1; q++) for (let p = i - 1; p <= i + 1; p++) {
    const c = obstacles.cells[p + n * q]; // x, bottom, z, height, radius at the bottom, and at the top
    for (let o = 0; o < c.length; o += 6) {
      if (c[o + 2] > cutZ) continue;
      const h = clamp((y - c[o + 1]) / c[o + 3], 0, 1), dy = y - c[o + 1] - h * c[o + 3], ax = hypot(x - c[o], z - c[o + 2]), r = ax - c[o + 4] - (c[o + 5] - c[o + 4]) * h, e = dy ? hypot(max(r, 0), dy) : r;
      if (e < d) d = e;
    }
  }
  return d;
}
const flight = flyThru({ lens: (asp) => lensAt(asp) * lens / flight.zoom, fullscreen, cam, field: around, sample: way, escape: () => flyAnew(), changed: (on) => { if (!on) return; setTour(false); cam.yaw += cam.sx; cam.pitch += cam.sy; cam.sx = cam.sy = 0; current = ""; for (const b of $("gw-viewlist").children) b.setAttribute("aria-pressed", "false"); }, sees: (h) => { if (h.says) caption(h.says); }, leap, rest: () => { quiet = 4; },
  sound: { name: "sound", get on() { return !!audio?.on; }, play(on) { api.mute(!on); }, get level() { return loud; }, set level(l) { loud = l; if (audio) audio.level(); } } });
const center = (p) => toMiddle(around, p); // the cave's walls are roughened
const WAYS = []; // points already taken, so they spread out
function way(i) { // a point at random in the open, most of them in the caves
  for (let n = 0; n < 60; n++) {
    const r = Math.random, cave = i < 220, p = cave ? [22 + r() * 104, -30 + r() * 50, -24 + r() * 46] : [r() * 220 - 110, 0, r() * 190 - 90];
    if (!cave) p[1] = gpu.column(p[0], p[2], 0) + 7 + r() * 16; else if (p[1] > gpu.column(p[0], p[2], 0) - 2) continue;
    if (around(...p) < .6) continue;
    center(p);
    if (around(...p) < 1.15 || WAYS.some((o) => hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]) < (cave ? 3.5 : 9))) continue;
    WAYS.push(p); return p;
  }
  return null;
}
const FROM = ["cross-section", "cross-section", "spring", "well", "waterfall", "bats", "rainbow", "sinkhole"];
function flyAnew() { go(FROM[floor(Math.random() * FROM.length)], true); }
function takeOff() {
  const x = cam.x, y = cam.y, z = cam.z, r = (k) => (Math.random() - .5) * k;
  for (let i = 0; i < 12; i++) { cam.x = x + r(9); cam.y = y + r(3); cam.z = z + r(9); if (around(cam.x, cam.y, cam.z) > 2) break; cam.x = x; cam.y = y; cam.z = z; }
  cam.yaw += r(1); closeCut = cutTo ? 7 + Math.random() * 6 : 0; flight.start();
}

// ---- Panel, keys, mouse and touch
let dragging = false, dragged = 0, px = 0, py = 0, touchId = null;
function controls() {
  for (const [i, n] of NAMES.entries()) { const b = document.createElement("button"); b.type = "button"; b.dataset.view = n; b.textContent = n[0].toUpperCase() + n.slice(1); b.title = `${VIEWS[n].shows} (${i + 1})`; b.addEventListener("click", () => { setTour(false); go(n); }); $("gw-viewlist").append(b); }
  const views = movable($("gw-views"), { least: () => [170, 150] }); // dragged, and resized from its sides and corners
  // its water icon, beside the panel's (as Heritage Grove's and the scenes' menu icons), opens it and closes it again
  const showViews = (on, focus) => { $("gw-views").hidden = !on; $("gw-open").setAttribute("aria-expanded", String(on)); if (on) views.fit(); if (focus) $(on ? "gw-close" : "gw-open").focus({ preventScroll: true }); };
  $("gw-close").addEventListener("click", () => showViews(false, true)); $("gw-open").addEventListener("click", () => {
    if ($("gw-views").hidden && !document.querySelector("#worldPanel.moved, #gw-views.moved")) api.panels?.hide(); // it'd be under that panel
    showViews($("gw-views").hidden);
  });
  showViews(!$("gw-views").hidden);
  $("gw-more").addEventListener("click", (e) => { const all = $("gw-views").classList.toggle("all"); e.currentTarget.setAttribute("aria-expanded", String(all)); e.currentTarget.textContent = all ? "Fewer" : "All viewpoints"; });
  $("gw-depth").addEventListener("input", (e) => { setYears(false); water.to = 55 - e.target.value; showFeet(); });
  $("gw-cut").addEventListener("click", () => { closeCut = 0; setCut(!cutTo); });
  $("gw-years").addEventListener("click", () => { yearT = Math.acos(clamp(1 - (water.to - 13) / 17, -1, 1)) / (2 * PI); setYears(!years); });
  $("gw-tour").addEventListener("click", () => { setTour(!touring); if (touring) go(NAMES[(NAMES.indexOf(current) + 1) % NAMES.length]); });
  const map = { KeyW: 0, ArrowUp: 0, KeyS: 1, ArrowDown: 1, KeyA: 2, ArrowLeft: 2, KeyD: 3, ArrowRight: 3, KeyE: 4, KeyQ: 5, ShiftLeft: 6, ShiftRight: 6 };
  addEventListener("keydown", (e) => {
    if (keysElsewhere(e)) return;
    const k = map[e.code];
    if (k != null) { if (e.code.startsWith("Arrow")) { if (e.target.id === "gw-depth" || document.activeElement !== document.body) return; e.preventDefault(); } keys[k] = 1; if (k < 6) { setTour(false); flight.stop(); } return; }
    if (e.repeat) return;
    const d = e.code.startsWith("Digit") ? +e.code[5] : 0;
    if (d >= 1 && d <= NAMES.length) { setTour(false); go(NAMES[d - 1]); } else if (e.code === "KeyC") setCut(!cutTo); else if (e.code === "KeyT") $("gw-tour").click(); else if (e.code === "KeyF") { api.fly(!flight.on); if (!document.querySelector(".talk-circle-swipe")) flight.openPanel(); } else if (e.code === "KeyM") api.mute(!api.muted); else if (e.code === "KeyH") $("gw-stats").hidden = !$("gw-stats").hidden;
  });
  addEventListener("keyup", (e) => { const k = map[e.code]; if (k != null) keys[k] = 0; });
  addEventListener("blur", () => keys.fill(0));
  const turn = (dx, dy, s) => { const on = cutNow > .5 && (faceAt() > 0 || within(wrapped(cam.yaw), cam.pitch)); cam.yaw += cam.sx; cam.pitch += cam.sy; cam.sx = cam.sy = 0; cam.idle = 0; flight.hold(); cam.yaw += dx * s; cam.pitch = clamp(cam.pitch - dy * s, -1.45, 1.45); if (on) keepOn(1); };
  canvas.addEventListener("pointerdown", (e) => { if (e.button || document.pointerLockElement) return; dragging = true; dragged = 0; px = e.clientX; py = e.clientY; canvas.setPointerCapture(e.pointerId); if (e.pointerType !== "mouse" && touchId == null) { touchId = e.pointerId; keys[0] = 1; setTour(false); flight.stop(); } });
  canvas.addEventListener("pointermove", (e) => { if (document.pointerLockElement === canvas) { turn(e.movementX, e.movementY, .0022); return; } if (!dragging) return; const dx = e.clientX - px, dy = e.clientY - py; px = e.clientX; py = e.clientY; dragged += abs(dx) + abs(dy); turn(dx, dy, touchId != null ? .005 : -.0032); });
  const end = (e) => { if (e.pointerId === touchId) { touchId = null; keys[0] = 0; } else if (dragging && dragged < 5 && e.type === "pointerup" && e.pointerType === "mouse" && !document.pointerLockElement) flight.click(look); dragging = false; };
  const look = () => { if (document.pointerLockElement === canvas) document.exitPointerLock(); else try { canvas.requestPointerLock()?.catch?.(() => {}); } catch { } };
  let was = false; // a click in mouse look leaves it, as Esc does
  canvas.addEventListener("pointerdown", (e) => { was = !e.button && document.pointerLockElement === canvas; });
  canvas.addEventListener("pointerup", (e) => { if (was && !e.button && document.pointerLockElement === canvas) flight.click(look); else end(e); was = false; }); canvas.addEventListener("pointercancel", end);
  document.addEventListener("pointerlockchange", () => root.classList.toggle("p", document.pointerLockElement === canvas));
  showFeet();
}

// ---- Sound, off until it's asked for: filtered noise for water and rain, louder nearer the falls
function makeAudio() {
  const ac = new AudioContext(), len = ac.sampleRate * 4, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0), master = ac.createGain(); master.gain.value = 0; master.connect(ac.destination);
  for (let i = 0, b = 0; i < len; i++) { b = b * .985 + (Math.random() * 2 - 1) * .12; d[i] = b; }
  const voice = (type, freq, rate) => { const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; f.type = type; f.frequency.value = freq; g.gain.value = 0; s.connect(f).connect(g).connect(master); s.start(); return g.gain; };
  const fall = voice("lowpass", 900, 1), rain = voice("highpass", 1800, 1.7), hum = voice("lowpass", 220, .5); let on = false, t = 0;
  return {
    get on() { return on; }, set on(v) { on = v; if (v) ac.resume(); this.level(); },
    level() { master.gain.setTargetAtTime(on && !paused && !document.hidden ? .6 * duck * loud : 0, ac.currentTime, .25); },
    follow(dt) { if ((t += dt) < .2) return; t = 0; const a = hypot(cam.x - 23, cam.y - 8, cam.z + 25.5), b = hypot(cam.x - 77.5, cam.y - 8, cam.z + 7); fall.setTargetAtTime((1.3 / (1 + a * a * .004) + .5 / (1 + b * b * .01)) * water.flow, ac.currentTime, .3); rain.setTargetAtTime(smooth(34, 92, cam.x - .22 * cam.z) * (1 - head) * 1.6, ac.currentTime, .3); hum.setTargetAtTime(.5 * head + .15, ac.currentTime, .5); },
  };
}

// ---- For the talk circle's page actions and other scripts
const api = window.GroundwaterWorld = {
  ready, views: NAMES, errors: [],
  /** Moves to a viewpoint, by name or number (1 to 9). Returns whether there's one. */
  view(n) { const k = VIEWS[n] ? n : NAMES[Number(n) - 1]; if (!gpu || !k) return false; setTour(false); go(k); return true; },
  /** Feet from the lowland's surface down to the water table, 3 (wet) to 52 (dry). */
  setWaterTable(feet) { feet = Number(feet); if (!Number.isFinite(feet)) return false; setYears(false); water.to = clamp(feet, 3, 52); showFeet(); return true; },
  /** A point in the cycle of wet (0) and dry (0.5) years, or true to let it run. */
  season(t) { if (typeof t === "boolean") { setYears(t); return; } setYears(false); seasonTo(Number(t) || 0); showFeet(); },
  cutaway(on) { closeCut = 0; setCut(on); },
  /** The fly-through: on from where the camera is, or off. */
  fly(on) { if (on) flight.start(); else flight.stop(); },
  get flying() { return flight.on; },
  flight, field: (x, y, z) => around(x, y, z),
  tour(on) { setTour(!!on); },
  rain(on) { rainOn = on ? 1 : 0; },
  mute(on) { if (!on && !audio) audio = makeAudio(); if (audio) audio.on = !on; flight.showSound(); },
  get muted() { return !audio || !audio.on; },
  get waterTable() { return water.feet; },
  get camera() { return [cam.x, cam.y, cam.z, cam.yaw, cam.pitch]; },
  get size() { return [gpu.w, gpu.h]; },
  /** Renders viewpoints (all, or those named) at a fixed time into one image on the page, for checking. sheet(null) removes it. */
  async sheet(names = NAMES, { feet = 13, w = 1280, h = 720, at = 20, more = {} } = {}) { // more: other views, as in VIEWS
    $("gw-sheet")?.remove(); if (!names) return;
    Object.assign(VIEWS, more);
    const n = names.length, cols = n > 4 ? 3 : n > 1 ? 2 : 1, rows = Math.ceil(n / cols), out = document.createElement("canvas"), tw = n > 4 ? 640 : n > 1 ? 960 : 1600, th = tw * h / w; out.id = "gw-sheet"; out.width = cols * tw; out.height = rows * th;
    const x = out.getContext("2d"), keep = { ...cam }, cut = cutNow, ct0 = cutTo, t0 = time, to0 = water.to; gpu.fixed = true; targets(w, h); water.to = water.feet = feet;
    for (const [i, name] of names.entries()) { current = name; place(name); cutNow = VIEWS[name].cut; fade = 1; time = at; cam.idle = 0; for (let k = 0; k < 2; k++) step(.001); head = darkness(); time = at; draw(); x.drawImage(canvas, (i % cols) * tw, floor(i / cols) * th, tw, th); await gpu.device.queue.onSubmittedWorkDone(); }
    for (const k of Object.keys(more)) delete VIEWS[k];
    current = ""; Object.assign(cam, keep); cutNow = cut; setCut(ct0); time = t0; water.to = water.feet = to0; gpu.fixed = false; resize(); showFeet(); document.body.append(out);
    return api.errors;
  },
  /** The text of floorplan.svg, drawn from the world (../floorplan.js) */
  async floorplan() {
    const { trace, sheet } = await import("../floorplan.js"), box = [-120, -100, 238, 166], col = gpu.column, inner = [-119, -99, 236, 160];
    const cave = (x, z) => { let d = -1; const top = col(x, z, 0) - 3; for (let y = -32; y < top; y += 1) d = max(d, gpu.sdf(x, y, z)); return d - .1; };
    const high = trace((x, z) => col(x, z, 0) - 17, box), rooms = trace((x, z) => (z > 58 || x < 25 ? -1 : cave(x, z)), inner, .9, { least: 14, tolerance: .35 });
    const level = (y) => trace((x, z) => col(x, z, 0) - y, box, 1.6, { least: 60, tolerance: .7 }), wet = trace((x, z) => (z > 60 ? -1 : 1 - col(x, z, 1)), inner, .9, { least: 20 }), lake = trace((x, z) => (x > -44 ? -1 : -2.5 - col(x, z, 0)), inner, 1);
    return sheet(box, "Groundwater floorplan", [
      `<path d="${high}" style="fill:var(--faint,#7ea3bd55);stroke:var(--wall,#dcecf8)" fill-opacity=".45" stroke-width="1.5" stroke-linejoin="round"/>`,
      `<path d="${level(6)}${level(34)}${level(38)}" style="stroke:var(--faint,#7ea3bd55);fill:none" stroke-width=".5"/>`,
      `<path d="${wet}${lake}" style="fill:var(--water,#3fa9dd)" fill-opacity=".75"/>`,
      `<path d="${rooms}" style="fill:var(--room,#0a1826);stroke:var(--wall,#dcecf8)" fill-opacity=".6" stroke-width=".8" stroke-dasharray="2.2 1.6"/>`,
      `<g style="stroke:var(--line,#7ea3bd);fill:none" stroke-width=".7"><circle cx="-29" cy="-2" r="2.4"/><path d="M-31.4-2h4.8M-29-4.4v4.8M-30.7-3.7l3.4 3.4M-30.7-.3l3.4-3.4"/><circle cx="-57" cy="-1.2" r="1.8"/><circle cx="-57" cy="-1.2" r=".6"/></g>`,
    ]);
  },
  /** GPU milliseconds over the viewpoints, at the size shown (or one given). */
  async bench({ w, h, each = 7 } = {}) {
    if (!gpu.timed) return "No timestamp queries here";
    const keep = { ...cam }, cut = cutNow, ct0 = cutTo; gpu.fixed = true; if (w) targets(w, h); const all = [], W0 = gpu.w, H0 = gpu.h, by = {};
    for (const name of NAMES) { place(name); cutNow = VIEWS[name].cut; fade = 1; const l = []; for (let k = 0; k < each + 2; k++) { while (gpu.qBusy) await breathe(); step(.016); const v = await draw(); if (k > 1) l.push(v); } all.push(...l); by[name] = +(l.reduce((a, b) => a + b) / l.length).toFixed(1); }
    Object.assign(cam, keep); cutNow = cut; setCut(ct0); gpu.fixed = false; resize(); all.sort((a, b) => a - b);
    return { average: +(all.reduce((a, b) => a + b) / all.length).toFixed(1), p99: +all[floor(all.length * .99)].toFixed(1), max: +all.at(-1).toFixed(1), width: W0, height: H0, by };
  },
};
function registerTools(panels) {
  const tool = (name, label, description, properties, required, execute) => panels.tool({ name, description, inputSchema: { type: "object", properties, required, additionalProperties: false }, execute }, label);
  tool("groundwater_view", "Viewpoint", "Moves the camera of the groundwater world on this page to a viewpoint: " + NAMES.map((n) => `${n} (${VIEWS[n].shows})`).join("; ") + ". Use it when the person asks to see one of these, or when what they say fits one.", { view: { type: "string", enum: NAMES } }, ["view"], ({ view } = {}) => { if (!api.view(String(view))) throw new Error("There's no viewpoint named " + view); return `The groundwater world now shows ${VIEWS[view].shows}.`; });
  tool("groundwater_level", "Water table", "Raises or lowers the water table in the groundwater world: feet from the lowland's surface down to it, from 3 (wet) to 52 (dry). It starts at 13. Deep enough, the spring and waterfall thin, the lake shrinks and the well goes dry.", { feet: { type: "number", minimum: 3, maximum: 52, default: 13 } }, ["feet"], ({ feet } = {}) => { if (!api.setWaterTable(feet)) throw new Error("feet has to be a number"); return `The water table is moving to ${Math.round(water.to)} feet below the lowland.`; });
  tool("groundwater_cutaway", "Cutaway", "Cuts the ground open along a plane to show its layers and the water table, or closes it.", { on: { type: "boolean" } }, ["on"], ({ on } = {}) => { api.cutaway(on); return `The cutaway is ${on ? "on" : "off"}.`; });
  tool("groundwater_sound", "Sound", "Turns the groundwater world's ambient sound on or off. It's off at first.", { on: { type: "boolean" } }, ["on"], ({ on } = {}) => { api.mute(!on); return `The sound is ${on ? "on" : "off"}.`; });
}
function fail(err) { root.className = "e"; $("gw-status").textContent = err.message; rejectReady(err); console.error("groundwater", err); }

controls();
// The way through a hotspot runs down the middle of its passages
const hotspots = loadHotspots(new URL("hotspots.csv", import.meta.url)).catch((e) => { console.warn("groundwater", e.message); return []; });
async function plan() {
  const list = await hotspots;
  for (const h of list) if (h.path && h.center !== false) h.path.forEach(center);
  const lost = flight.map(list);
  if (lost.length) console.warn("groundwater: no way to fly to " + lost.join(", "));
}

// ---- What's added to the world (assets.js, ../assets.js)
// Where a cabin fits: near a place on the floorplan, or in view. On ground that's level enough, dry, and clear of trees
function cabinSpot(kind, at, skip) {
  const others = assets?.placed().filter((a) => a !== skip && a.on) || [];
  const fits = (x, z) => {
    if (abs(x) > 108 || z < -92 || z > 52 || (cutTo && z > -4)) return null;
    let lo = 1e9, hi = -1e9;
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) { const y = gpu.column(x + i * 3.6, z + k * 3.6, 0); lo = min(lo, y); hi = max(hi, y); if (gpu.column(x + i * 3.6, z + k * 3.6, 1) < 1.5 || tableAt(x + i * 3.6, z + k * 3.6) > y - .4) return null; }
    if (hi - lo > 1.3) return null;
    const y = (lo + hi) / 2 - .08; let near = 9; for (let i = 0; i < 9; i++) near = min(near, around(x + (i % 3 - 1) * 2.8, y + 4, z + (floor(i / 3) - 1) * 2.8)); // trees, and the cliff
    if (near < 1.6 && !(skip && hypot(skip.at[0] - x, skip.at[2] - z) < 9)) return null;
    if (others.some((a) => hypot(a.at[0] - x, a.at[2] - z) < 12) || NAMES.some((n) => hypot(VIEWS[n].eye[0] - x, VIEWS[n].eye[1] - y - 2, VIEWS[n].eye[2] - z) < 8)) return null;
    return [x, y, z];
  };
  const facing = (p) => [...p, Math.atan2(cam.x - p[0], cam.z - p[2]) + .45];
  if (at) { for (let r = 0; r < 14; r += 1) for (let i = 0; i < (r ? 12 : 1); i++) { const p = fits(at[0] + cos(i * .5236) * r, at[1] + sin(i * .5236) * r); if (p) return skip ? [...p, skip.yaw] : facing(p); } return null; }
  for (let far = 15; far < 85; far += 3) for (const turn of [.12, -.12, 0, .3, -.3, .45, -.45]) {
    const x = cam.x + sin(cam.yaw + turn) * far, z = cam.z - cos(cam.yaw + turn) * far, p = fits(x, z); if (!p) continue;
    const t = Math.atan2(p[1] + 2 - cam.y, far) - cam.pitch; if (abs(t) > .5) continue;
    let seen = true; for (let s = 2; s < far - 5 && seen; s += 1.5) { const k = s / far; seen = around(cam.x + (x - cam.x) * k, cam.y + (p[1] + 3 - cam.y) * k, cam.z + (z - cam.z) * k) > .1; }
    if (seen) return facing(p);
  }
  return null;
}
function cabinsShown(list) {
  cabinN = min(list.length, A.MOST); cabinU.fill(-999); const b = new Float32Array(8 * A.MOST);
  for (let i = 0; i < cabinN; i++) { const a = list[i]; cabinU.set([...a.at, a.yaw], i * 4); b.set([...a.at, a.yaw, a.kind.scale, a.seed, 0, 0], i * 8); }
  gpu.device.queue.writeBuffer(gpu.geo.cabins, 0, b);
}
let assets = null;
async function furnish() {
  const list = await hotspots;
  assets = await worldAssets({ world: "groundwater", url: new URL("assets.csv", import.meta.url), flight, spot: cabinSpot, drawing: (id) => A.DRAWING[id] || "", changed: cabinsShown, solid: (a) => ({ at: [a.at[0], a.at[1] + 2, a.at[2]], r: 6 }) }).catch((e) => { console.warn("groundwater", e.message); return null; });
  assets?.begin();
  // What leads to the other episodes (found.csv, ../found.js), drawn in the main pass
  const found = await worldFound({ world: "groundwater", url: new URL("found.csv", import.meta.url), flight, field: around, camera: () => [cam.x, cam.y, cam.z, cam.yaw, cam.pitch], fullscreen }).catch((e) => { console.warn("groundwater", e.message); return null; });
  if (found?.mesh.length) { const b = gpu.device.createBuffer({ size: found.mesh.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); gpu.device.queue.writeBuffer(b, 0, found.mesh); gpu.geo.found = b; gpu.geo.foundV = found.mesh.length / 10; }
  const panels = worldPanels({ fullscreen, world: "groundwater", title: "Groundwater", flight, camera: () => [cam.x, cam.y, cam.z, cam.yaw], hotspots: list, plan: new URL("floorplan.svg", import.meta.url), assets, episodes: "cave", found: found?.list });
  panels.icons.append($("gw-open")); // beside the other icons
  registerTools(panels);
  worldTools({ world: "groundwater", what: "the groundwater world", tool: panels.tool, flight, hotspots: list, assets, panels });
  Object.assign(api, { assets, panels, found });
}
start().then(plan).then(async () => {
  if (calm) { place(current = "cross-section"); go(current); } else flyAnew(); // it doesn't fly by itself where less motion is asked for
  cutNow = 0; fade = 0; root.className = "g"; last = performance.now(); requestAnimationFrame(frame); await furnish(); resolveReady(api);
}).catch(fail);

/* Gesture panels: the areas of the motion page (index.html), shared with any page. Load this file, then either place one
   in the page,

     <script src="/project/motion/panels.js"></script>
     <motion-panel panel="gestures"></motion-panel>    The gesture guide, whose rows light up as gestures are recognized
     <motion-panel panel="eyes"></motion-panel>        Eye pointer, with the face readout and the video settings
     <motion-panel panel="try"></motion-panel>         Try it here: pages, a click target, reactions and a card to drag
     <motion-panel panel="about"></motion-panel>       Getting reliable tracking

   or open one over the page, with a × to close it: MotionPanels.open("try"), fixed along the bottom of the window, or
   "gestures", "eyes" or "about", at its sides. Those resize by dragging their edges and corners. The Talk Circle's person icon does (engine/js/talk-circle.js).

   Each panel has a shadow root, so its styles and the page's don't affect each other. It's light or dark with the page
   (.dark on <html> or <body>).

   The tracking is in index.html, which finds the gestures and calls MotionPanels to show and apply them. Framed in
   another page (index.html?embed) that has called MotionPanels.surround(true), it uses that page's MotionPanels, so the
   gestures point, click and scroll there, and its panels show what's recognized.

   What the panels and the video's menus set is kept here for the tracking to read (view, settings, cutoff, clickMethod,
   faceOn), and saved in this browser, whether or not a panel is open.

   The page's hash holds what isn't at its default, as motion.name=value (CHOICES), such as

     /project/motion/#motion.character=santa&motion.zoom=2
     /project/care/#motion.character=elf&motion.eyes=googly&motion.view=full&motion.panels=try

   character    rabbit, santa, reindeer, snowman, elf, gingerbread
   eyes         googly, elf                            lines       both, lines, dots, off
   background   dark, snow, relax, moon, camera, dim, mono, blur, night
   zoom         1 to 4, the face close-up              blur        0 to 20, the background's
   bodysize     0.5 to 1.5                             sensitivity 0.5 to 2
   hands, face, body, mirror, pointer: off             trails      on
   click        middle, single                         lefteye, righteye, mouth, smile, pucker, brows: 5 to 95 (%)

   and where the Talk Circle shows the view (engine/js/talk-circle.js), which any of these opens as the page loads:
   view         circle, or full to fill the window     panels      gestures, eyes, try, about (with commas between)

   Any of these in the hash describes the whole look, so what it leaves out is at its default. The exception is how you
   use it (sensitivity, click and the percentages), which stays as saved in this browser unless it's listed. Changes
   replace the page's address instead of adding to the browser's history, so Back leaves the page. */
(function () {
"use strict";
if (window.MotionPanels) return;

const clamp = (v, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, v));
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const load = key => { try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch { return {}; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch {} };

// ---------- Styles ----------
// Colors, light and dark, as on the motion page
const COLORS = `
  :host {
    --paper: #ECE9F4;  --surface: #F8F7FC;  --ink: #1F1B3D;  --muted: #625D80;
    --line: #D3CEE3;   --cobalt: #3352F5;   --pink: #F2367A;  --gold: #E0A100;  --round: 22px;
    color-scheme: light;
  }
  :host([dark]) {
    --paper: #16132B;  --surface: #221E3D;  --ink: #ECE9F4;  --muted: #A6A1C4;
    --line: #36315A;   --cobalt: #8098FF;   --gold: #FFC94A;
    color-scheme: dark;
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { transition: none !important; animation: none !important; }
  }
`;
const BASE = `
  :host {
    display: block; color: var(--ink); text-align: left; letter-spacing: normal;
    font: 17px/1.45 "Familjen Grotesk", system-ui, sans-serif;
  }
  :host([hidden]) { display: none; }
  * { box-sizing: border-box; }
  h1, h2, h3 { margin: 0; line-height: 1.1; }
  p { margin: 0; }
  button, input { font: inherit; color: inherit; }
  :focus-visible { outline: 3px solid var(--cobalt); outline-offset: 3px; }
  .btn { border: 0; border-radius: 999px; padding: 10px 20px; font-weight: 600; cursor: pointer;
         background: var(--ink); color: var(--paper); transition: background .15s; white-space: nowrap; }
  .btn:hover { background: var(--cobalt); color: #fff; }
  .btn.quiet { background: transparent; color: var(--ink); box-shadow: inset 0 0 0 2px var(--line); }
  .btn.quiet:hover { background: var(--surface); color: var(--ink); }
  .btn:disabled { opacity: .5; cursor: default; }
  .menu { position: fixed; z-index: 40; width: 350px; max-height: calc(100vh - 16px); overflow-y: auto; padding: 6px; border-radius: 16px;
          background: var(--surface); box-shadow: 0 18px 40px rgb(20 17 43 / .22), 0 0 0 1px var(--line); }
  .menu[hidden] { display: none; }
  .menu-note { padding: 0 12px 4px; font-size: 13px; color: var(--muted); }
  .menu-title { padding: 8px 12px 4px; font-size: 14px; font-weight: 600; color: var(--muted); }
  .menu button { display: grid; grid-template-columns: 20px 1fr; gap: 10px; align-items: start; width: 100%;
                 padding: 10px 12px; border: 0; border-radius: 10px; background: transparent;
                 text-align: left; cursor: pointer; }
  .menu button:hover, .menu button:focus-visible { background: var(--paper); outline: none; }
  .menu small { display: block; color: var(--muted); font-size: 14px; }
  .radio { width: 18px; height: 18px; margin-top: 1px; border-radius: 50%; box-shadow: inset 0 0 0 2px var(--line); }
  [aria-checked=true] .radio { box-shadow: inset 0 0 0 5px var(--cobalt); }

  /* Open over a page (MotionPanels.open): on the page's own color, scrolling when there isn't room, with a × */
  .close { display: none; }
  :host([docked]) {
    position: relative; display: flex; flex-direction: column; min-height: 0; pointer-events: auto;
    border-radius: var(--round); background: var(--paper); box-shadow: 0 18px 40px rgb(20 17 43 / .35), 0 0 0 1px var(--line);
  }
  :host([docked]) .body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 18px; border-radius: inherit;
                          scrollbar-width: thin; scrollbar-color: var(--line) transparent; }
  :host([docked]) .close { position: absolute; z-index: 2; right: 10px; top: 10px; display: grid; place-items: center; width: 32px; height: 32px;
                           padding: 0; border: 0; border-radius: 50%; cursor: pointer; color: var(--ink); background: var(--surface);
                           box-shadow: inset 0 0 0 1px var(--line); }
  :host([docked]) .close:hover { background: var(--cobalt); color: #fff; }
  :host([docked]) h2 { padding-right: 36px; }
  /* Drag an edge or a corner to resize. Only the cursor shows it. */
  .grip { display: none; position: absolute; z-index: 1; touch-action: none; }
  :host([docked]) .grip { display: block; }
  .grip[data-edge=n], .grip[data-edge=s] { left: 10px; right: 10px; height: 10px; cursor: ns-resize; }
  .grip[data-edge=w], .grip[data-edge=e] { top: 10px; bottom: 10px; width: 10px; cursor: ew-resize; }
  .grip:is([data-edge=nw], [data-edge=ne], [data-edge=sw], [data-edge=se]) { width: 17px; height: 17px; }
  .grip[data-edge=nw], .grip[data-edge=se] { cursor: nwse-resize; }
  .grip[data-edge=ne], .grip[data-edge=sw] { cursor: nesw-resize; }
  .grip[data-edge^=n] { top: -7px; }
  .grip[data-edge^=s] { bottom: -7px; }
  .grip[data-edge$=w] { left: -7px; }
  .grip[data-edge$=e] { right: -7px; }
`;
const GRIPS = ["n", "s", "w", "e", "nw", "ne", "sw", "se"].map(e => `<div class="grip" data-edge="${e}" aria-hidden="true"></div>`).join("");

const PANELS = {};

PANELS.gestures = {
  title: "Gestures", side: "right",
  css: `
  .title-dot { display: inline-block; width: 11px; height: 11px; min-width: 11px; margin-right: 9px; border-radius: 50%; vertical-align: middle; }
  .title-dot.red { background: var(--pink); }
  /* Guide */
  .guide h2 { font-size: 28px; letter-spacing: -0.02em; }
  .guide > p { color: var(--muted); margin: 6px 0 16px; font-size: 15px; }
  .tabs { display: inline-flex; gap: 4px; padding: 4px; border-radius: 999px; background: var(--surface); }
  .tab { border: 0; background: transparent; padding: 8px 16px; border-radius: 999px;
         font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; }
  .tab[aria-selected=true] { background: var(--ink); color: var(--paper); }
  /* The dot always takes up its space, so tabs keep their size when it appears */
  .tab::after { content: ""; flex: none; width: 7px; height: 7px; border-radius: 50%;
                background: var(--pink); opacity: 0; transform: scale(.3); transition: opacity .15s, transform .15s; }
  .tab.live::after { opacity: 1; transform: none; }
  .tab { padding-right: 12px; }
  .guide h3 { font-size: 15px; font-weight: 600; color: var(--muted); margin: 22px 0 6px 14px; }
  .gestures { list-style: none; margin: 0; padding: 0; }
  .gestures li { position: relative; display: grid; grid-template-columns: 46px 1fr auto;
                 column-gap: 14px; align-items: center; padding: 9px 14px;
                 border-radius: 14px; overflow: hidden; transition: background .15s; }
  .glyph { grid-row: span 2; width: 46px; height: 46px; display: grid; place-items: center;
           border-radius: 50%; background: var(--surface); font-size: 24px; color: var(--ink);
           transition: background .15s, transform .15s; }
  .glyph svg { width: 34px; height: 34px; }
  .gestures li.on .glyph { color: #fff; }
  .gestures li.has-menu { grid-template-columns: 46px 1fr auto auto; }
  .gestures li.has-menu .how { grid-column: 2 / 5; }
  .more { grid-row: 1; grid-column: 4; width: 30px; height: 26px; margin: -4px -6px -4px 0;
          border: 0; border-radius: 8px; background: transparent; color: var(--muted);
          font-size: 20px; line-height: 1; cursor: pointer; }
  .more:hover, .more[aria-expanded=true] { background: var(--paper); color: var(--ink); }
  .name { font-weight: 700; }
  .does { font-size: 14px; font-weight: 600; color: var(--cobalt); text-align: right; }
  .how { grid-column: 2 / 4; color: var(--muted); font-size: 15px; line-height: 1.35; }
  .gestures li::after { content: ""; position: absolute; left: 0; bottom: 0; height: 3px;
                        width: calc(var(--p, 0) * 100%); background: var(--pink); }
  .gestures li.on { background: var(--surface); }
  .gestures li.on .glyph { background: var(--pink); transform: scale(1.06); }
  .gestures li.flash { animation: flash .8s ease-out; }
  @keyframes flash { from { background: color-mix(in srgb, var(--pink) 30%, transparent); } }`,
  html: `
<section class="guide" aria-labelledby="guideTitle">
  <h2 id="guideTitle"><span class="title-dot red" aria-hidden="true"></span>Gestures</h2>
  <p>Each gesture lights up as it's recognized. Held gestures fill a bar until they fire. A dot on a tab means something there is active.</p>

  <div class="tabs" role="tablist" aria-label="Gesture groups" data-local>
    <button class="tab" role="tab" id="tab-hands" aria-controls="g-hands" aria-selected="true">Hands</button>
    <button class="tab" role="tab" id="tab-face" aria-controls="g-face" aria-selected="false">Face and head</button>
    <button class="tab" role="tab" id="tab-body" aria-controls="g-body" aria-selected="false">Body</button>
  </div>

  <div role="tabpanel" id="g-hands" aria-labelledby="tab-hands">
    <h3>One hand, moving</h3>
    <ul class="gestures">
      <li data-g="cursor"><span class="glyph" id="pointGlyph"></span><span class="name">Point</span><span class="does">Move pink circle</span><span class="how">Index and middle fingers up together, the other two folded. Your index finger alone never moves the circle.</span></li>
      <li data-g="click" class="has-menu"><span class="glyph" id="clickGlyph"></span><span class="name">Click</span><span class="does" id="clickWhere">At pink circle</span>
        <button class="more" id="clickMenuBtn" aria-label="Choose click method" aria-haspopup="menu" aria-expanded="false" aria-controls="clickMenu" data-local>⋯</button>
        <span class="how" id="clickHow"></span></li>
      <li data-g="swipeX"><span class="glyph">👋</span><span class="name">Swipe sideways</span><span class="does">Change page</span><span class="how">Open hand, sweep left for the next page or right to go back</span></li>
      <li data-g="swipeY"><span class="glyph">🖐️</span><span class="name">Swipe up or down</span><span class="does">Scroll</span><span class="how">Open hand, sweep up to scroll down the page, down to scroll up</span></li>
      <li data-g="pinch"><span class="glyph">🤏</span><span class="name">Pinch and drag</span><span class="does">Drag</span><span class="how">Touch thumb to index tip over the card, move, then let go</span></li>
    </ul>
    <h3>One hand, held for a second</h3>
    <ul class="gestures">
      <li data-g="up"><span class="glyph">👍</span><span class="name">Thumbs up</span><span class="does">Like</span><span class="how">Fist with thumb pointing up</span></li>
      <li data-g="down"><span class="glyph">👎</span><span class="name">Thumbs down</span><span class="does">Dislike</span><span class="how">Fist with thumb pointing down</span></li>
      <li data-g="love"><span class="glyph">🤟</span><span class="name">"I love you" sign</span><span class="does">Light or dark</span><span class="how">Thumb, index and little finger out</span></li>
      <li data-g="fist"><span class="glyph">✊</span><span class="name">Fist</span><span class="does">Pause or resume</span><span class="how">Closed fist. Pauses every gesture, including eyes, face and head.</span></li>
    </ul>
    <h3>Two hands</h3>
    <ul class="gestures">
      <li data-g="zoom"><span class="glyph">🙌</span><span class="name">Stretch</span><span class="does">Zoom</span><span class="how">Both hands open, move them apart or together</span></li>
    </ul>
  </div>

  <div role="tabpanel" id="g-face" aria-labelledby="tab-face" hidden>
    <h3>Eyes</h3>
    <ul class="gestures">
      <li data-g="look"><span class="glyph">👀</span><span class="name">Look around</span><span class="does">Move cursor</span><span class="how">Turn your head and eyes toward where you want the blue eye circle. Head movement does most of the work.</span></li>
      <li data-g="dblink"><span class="glyph">😑</span><span class="name">Double blink</span><span class="does">Click</span><span class="how">Two quick, firm blinks in a row</span></li>
      <li data-g="wink"><span class="glyph">😉</span><span class="name">Wink</span><span class="does">Eye pointer on or off</span><span class="how">Close one eye for half a second</span></li>
      <li data-g="eyesClosed"><span class="glyph">😌</span><span class="name">Close your eyes</span><span class="does">Recenter</span><span class="how">Face the middle of the screen and shut both eyes for a second</span></li>
    </ul>
    <h3>Mouth</h3>
    <ul class="gestures">
      <li data-g="mouthOpen"><span class="glyph">😮</span><span class="name">Open mouth</span><span class="does">Scroll down or up</span><span class="how">Hold your mouth open to scroll down until you close it. Put a fingertip on your nose as well to scroll up instead.</span></li>
      <li data-g="smile"><span class="glyph">😄</span><span class="name">Smile</span><span class="does">Smile reaction</span><span class="how">A big smile for a second</span></li>
      <li data-g="pucker"><span class="glyph">😘</span><span class="name">Kiss</span><span class="does">Hearts</span><span class="how">Pucker your lips for half a second</span></li>
      <li data-g="talk"><span class="glyph">🗣️</span><span class="name">Talking</span><span class="does">Pauses mouth gestures</span><span class="how">Noticed automatically when your mouth moves quickly, so speaking doesn't scroll</span></li>
    </ul>
    <h3>Eyebrows</h3>
    <ul class="gestures">
      <li data-g="brows"><span class="glyph">🤨</span><span class="name">Raise eyebrows</span><span class="does">Scroll up</span><span class="how">Hold them up, mouth closed. The Eyebrows raised bar under the camera shows how far: past its mark starts scrolling.</span></li>
    </ul>
    <h3>Head</h3>
    <ul class="gestures">
      <li data-g="nod"><span class="glyph">↕️</span><span class="name">Nod</span><span class="does">Like</span><span class="how">Nod yes a couple of times</span></li>
      <li data-g="shake"><span class="glyph">↔️</span><span class="name">Shake</span><span class="does">Dislike</span><span class="how">Shake no a couple of times</span></li>
      <li data-g="tilt"><span class="glyph">⤵️</span><span class="name">Tilt sideways</span><span class="does">Change page</span><span class="how">Lean your head toward a shoulder: right for the next page, left to go back</span></li>
    </ul>
  </div>

  <div role="tabpanel" id="g-body" aria-labelledby="tab-body" hidden>
    <h3>Whole body, standing back</h3>
    <ul class="gestures">
      <li data-g="dance"><span class="glyph">💃</span><span class="name">Overhead dance</span><span class="does">Dance party</span><span class="how">Both hands above your head, sway side to side three times</span></li>
      <li data-g="tpose"><span class="glyph">🧍</span><span class="name">T-pose</span><span class="does">Reset</span><span class="how">Arms straight out to the sides for a second</span></li>
    </ul>
  </div>
</section>
<div class="menu" id="clickMenu" role="menu" aria-labelledby="clickMenuTitle" hidden data-local>
  <p class="menu-title" id="clickMenuTitle">Click method</p>
  <button role="menuitemradio" data-method="both" aria-checked="false"><span class="radio"></span>
    <span>Two fingers, two move down<small>Dip both fingers and lift them. Clicks at the pink circle.</small></span></button>
  <button role="menuitemradio" data-method="middle" aria-checked="false"><span class="radio"></span>
    <span>Two fingers, middle moves down<small>Ergonomic. Clicks at the pink circle.</small></span></button>
  <button role="menuitemradio" data-method="single" aria-checked="false"><span class="radio"></span>
    <span>Index finger points, then moves down<small>Clicks where you're looking.</small></span></button>
</div>`,
  setup(root) {
    const $ = id => root.getElementById(id);
    $("pointGlyph").innerHTML = handSVG();
    const tabs = [...root.querySelectorAll(".tab")];
    const selectTab = tab => {
      for (const t of tabs) {
        const on = t === tab;
        t.setAttribute("aria-selected", on);
        t.tabIndex = on ? 0 : -1;
        $(t.getAttribute("aria-controls")).hidden = !on;
      }
    };
    tabs.forEach((t, i) => {
      t.onclick = () => selectTab(t);
      t.onkeydown = e => {
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (step) { const next = tabs[(i + step + tabs.length) % tabs.length]; selectTab(next); next.focus(); }
      };
    });
    selectTab(tabs[0]);
    setupMenu($("clickMenuBtn"), $("clickMenu"), it => { setClickMethod(it.dataset.method, true); });
    showClickMethod(root);
  }
};

PANELS.eyes = {
  title: "Eye pointer", side: "left",
  css: `
  .title-dot { display: inline-block; width: 11px; height: 11px; min-width: 11px; margin-right: 9px; border-radius: 50%; vertical-align: middle; }
  .title-dot.blue { background: var(--cobalt); }

  /* Face pointer panel */
  .face-panel { padding: 18px 20px 20px; border-radius: var(--round);
                background: var(--surface); }
  .face-head { display: flex; justify-content: space-between; align-items: flex-start;
               gap: 12px 20px; flex-wrap: wrap; }
  .face-head h2 { font-size: 22px; letter-spacing: -0.02em; }
  #faceStatus { color: var(--muted); font-size: 15px; margin-top: 4px; }
  .face-controls { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .sens { display: flex; align-items: center; gap: 8px; font-size: 15px; color: var(--muted); }
  .sens input { width: 100px; accent-color: var(--cobalt); }
  #faceToggle[aria-pressed=true] { background: var(--cobalt); color: #fff; }
  .meters { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
            gap: 12px 22px; margin-top: 18px; }
  .meter { display: grid; gap: 5px; font-size: 14px; color: var(--muted); }
  .bar { position: relative; height: 8px; border-radius: 99px; background: var(--line); }
  .bar i { position: absolute; top: 0; bottom: 0; border-radius: 99px; background: var(--gold);
           left: calc(var(--l, 0) * 100%); width: calc(var(--w, 0) * 100%); }
  /* Draggable cutoff marks */
  .bar.adjustable { cursor: pointer; touch-action: none; }
  .bar .mark { position: absolute; top: -5px; bottom: -5px; width: 6px; margin-left: -3px; z-index: 1;
               border-radius: 3px; background: var(--ink); opacity: .6; cursor: ew-resize;
               transition: opacity .15s, box-shadow .15s; }
  .bar .mark:hover, .bar .mark:focus-visible, .meter.adjusting .mark {
    opacity: 1; outline: none; box-shadow: 0 0 0 4px color-mix(in srgb, var(--cobalt) 30%, transparent); }
  .meter > span { display: flex; justify-content: space-between; gap: 8px; }
  .meter em { font-style: normal; font-weight: 600; color: var(--cobalt); opacity: 0; transition: opacity .15s; }
  .meter.adjusting em, .meter:hover em, .meter:focus-within em { opacity: 1; }
  .panel-foot { display: flex; justify-content: space-between; align-items: center; gap: 12px 20px;
                flex-wrap: wrap; margin-top: 12px; padding: 0 4px; }
  .panel-sliders { display: flex; align-items: center; gap: 14px 22px; flex-wrap: wrap; }
  .panel-foot output { min-width: 3.2em; color: var(--ink); font-weight: 600; font-size: 14px; }
  .btn.small { padding: 6px 14px; font-size: 14px; }
  .bar.signed::after { content: ""; position: absolute; left: calc(50% - 1px); top: -3px; bottom: -3px;
                       width: 2px; border-radius: 1px; background: var(--muted); }
  :host([docked]) .meters { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
`,
  html: `
<section class="face-panel" aria-labelledby="faceTitle">
  <div class="face-head">
    <div>
      <h2 id="faceTitle"><span class="title-dot blue" aria-hidden="true"></span>Eye pointer</h2>
      <p id="faceStatus">Waiting for your face</p>
    </div>
    <div class="face-controls" data-local>
      <label class="sens">Sensitivity <input type="range" id="sens" min="0.5" max="2" step="0.1" value="1"></label>
      <button class="btn quiet" id="recenter">Recenter</button>
      <button class="btn" id="faceToggle" aria-pressed="true">Turn off</button>
    </div>
  </div>
  <div class="meters" id="meters" data-local></div>
</section>
<div class="panel-foot" data-local>
  <div class="panel-sliders">
    <label class="sens">Background blur
      <input type="range" id="bgBlur" min="0" max="20" step="1" value="0">
      <output id="bgBlurOut" for="bgBlur">0 px</output></label>
    <label class="sens">Face close-up
      <input type="range" id="faceZoom" min="1" max="4" step="0.05" value="1">
      <output id="faceZoomOut" for="faceZoom">1.0x</output></label>
    <label class="sens" title="How slim or wide the characters' bodies and arms are">Body size
      <input type="range" id="bodySize" min="0.5" max="1.5" step="0.1" value="1">
      <output id="bodySizeOut" for="bodySize">1.0x</output></label>
  </div>
  <button class="btn quiet small" id="restoreDefaults">Restore defaults</button>
</div>`,
  setup(root) {
    const $ = id => root.getElementById(id);
    $("faceToggle").onclick = () => setFaceOn(!P.faceOn);
    $("recenter").onclick = () => P.engine?.recenter?.();
    for (const [key, label, signed] of METERS) {
      const m = document.createElement("div");
      m.className = "meter";
      m.dataset.key = key;
      const adjustable = key in CUTOFF_DEFAULTS;
      m.innerHTML = `<span>${label}${adjustable ? "<em></em>" : ""}</span>
        <div class="bar${signed ? " signed" : ""}${adjustable ? " adjustable" : ""}"><i></i>${adjustable
          ? `<b class="mark" role="slider" tabindex="0" title="Drag to change where this gesture starts"
               aria-label="${label}: where the gesture starts" aria-valuemin="5" aria-valuemax="95"></b>` : ""}</div>`;
      $("meters").appendChild(m);
      if (adjustable) makeAdjustable(m, key);
    }
    for (const [id, key] of Object.entries(SLIDERS)) $(id).oninput = e => { settings[key] = +e.target.value; settingsChanged(); };
    $("restoreDefaults").onclick = restoreDefaults;
    placeMarks(root);
    showSettings(root);
    showFace(root);
  }
};

PANELS.try = {
  title: "Try it here", side: "bottom", minWidth: 340,
  css: `
  /* Play area */
  .play-head { display: flex; justify-content: space-between; align-items: baseline;
               gap: 16px; margin-bottom: 16px; }
  .play h2 { font-size: 40px; letter-spacing: -0.03em; }
  #zoomLabel { color: var(--muted); font-weight: 600; }
  .play-grid { display: grid; grid-template-columns: 1fr 1fr 2fr; gap: 16px; }
  .panel { background: var(--surface); border-radius: var(--round); padding: 20px; }
  .panel h3 { font-size: 18px; margin-bottom: 4px; }
  .hint { color: var(--muted); font-size: 15px; }

  /* The pages, in one line */
  .deck { grid-column: 1 / -1; display: flex; align-items: center; gap: 14px; padding: 12px 20px; }
  .viewport { flex: 1; min-width: 60px; height: 44px; overflow: hidden; border-radius: 12px; }
  #track { display: flex; height: 100%; transition: transform .45s cubic-bezier(.2, .8, .2, 1); }
  .slide { flex: 0 0 100%; display: grid; place-items: center; color: #fff; font-size: 28px; line-height: 1; font-weight: 700; }
  .slide:nth-child(1) { background: #3352F5; }
  .slide:nth-child(2) { background: #F2367A; }
  .slide:nth-child(3) { background: #2A2552; }
  .slide:nth-child(4) { background: #7A5CF0; }
  .slide:nth-child(5) { background: #0E9E8E; }
  #pageLabel { font-weight: 600; white-space: nowrap; }

  .big-btn { width: 100%; margin-top: 14px; padding: 22px; border: 0; border-radius: 16px;
             background: var(--ink); color: var(--paper); font-size: 22px; font-weight: 700;
             cursor: pointer; transition: transform .1s, background .15s; }
  .big-btn:hover { background: var(--cobalt); color: #fff; }
  .big-btn:active, .big-btn.pressed { transform: scale(.97); }
  .reaction { display: flex; align-items: center; gap: 14px; margin-top: 14px; }
  #reaction { font-size: 52px; line-height: 1; }

  .sandbox { display: flex; flex-direction: column; }
  #field { position: relative; flex: 1; min-height: 88px; margin-top: 14px; border-radius: 16px;
           background-image: radial-gradient(var(--line) 1.5px, transparent 1.5px);
           background-size: 22px 22px; }
  #card { position: absolute; left: 16px; top: 16px; width: 130px; padding: 15px 0;
          border-radius: 16px; background: var(--pink); color: #fff; text-align: center;
          font-weight: 700; font-size: 18px; transition: box-shadow .15s, transform .15s; }
  #card.lifted { transform: rotate(-3deg) scale(1.05);
                 box-shadow: 0 16px 30px color-mix(in srgb, var(--pink) 45%, transparent); }
  @media (max-width: 1000px) {
    .play-grid { grid-template-columns: 1fr 1fr; }
    .sandbox { grid-column: 1 / -1; }
  }
  @media (max-width: 600px) {
    .deck { flex-wrap: wrap; justify-content: space-between; }
    .viewport { order: -1; flex-basis: 100%; }
  }

  /* Along the bottom of a page: lower still */
  :host([docked]) .body { padding: 12px 16px 14px; }
  :host([docked]) .play-head { justify-content: flex-start; margin-bottom: 8px; padding-right: 44px; }
  :host([docked]) .play h2 { font-size: 22px; padding-right: 0; }
  :host([docked]) #zoomLabel { font-size: 14px; }
  :host([docked]) .play-grid { gap: 10px; }
  :host([docked]) .panel { padding: 10px 14px; border-radius: 16px; }
  :host([docked]) .deck { flex-wrap: nowrap; gap: 10px; padding: 8px 14px; }
  :host([docked]) .viewport { order: 0; flex-basis: 0; height: 36px; }
  :host([docked]) .deck .btn { padding: 6px 14px; font-size: 15px; }
  :host([docked]) .panel h3 { font-size: 16px; }
  :host([docked]) .hint { font-size: 13px; line-height: 1.3; }
  :host([docked]) .big-btn { margin-top: 8px; padding: 10px; font-size: 18px; border-radius: 12px; }
  :host([docked]) .reaction { margin-top: 8px; font-size: 15px; gap: 10px; }
  :host([docked]) #reaction { font-size: 34px; }
  :host([docked]) #field { margin-top: 8px; min-height: 72px; }
  :host([docked]) #card { padding: 8px 0; font-size: 16px; }
  /* What's in it follows the panel's width, and the drag area takes up any height */
  :host([docked]) .body { container-type: inline-size; display: flex; flex-direction: column; }
  :host([docked]) .play { flex: 1 0 auto; display: flex; flex-direction: column; }
  :host([docked]) .play-grid { flex: 1 0 auto; grid-template-rows: auto 1fr; }
  @container (max-width: 760px) {
    .play-grid { grid-template-columns: 1fr 1fr; }
    .sandbox { grid-column: 1 / -1; }
    :host([docked]) .play-grid { grid-template-rows: auto auto 1fr; }
  }
  @container (max-width: 560px) {
    :host([docked]) .hint { display: none; }
    :host([docked]) .deck { gap: 8px; padding: 8px 10px; font-size: 14px; }
    :host([docked]) .deck .btn { padding: 5px 10px; font-size: 14px; }
    :host([docked]) .viewport { min-width: 36px; }
    :host([docked]) .big-btn { font-size: 16px; padding: 10px 4px; white-space: nowrap; }
  }`,
  html: `
<section class="play" id="play" aria-labelledby="playTitle">
  <div class="play-head">
    <h2 id="playTitle">Try it here</h2>
    <span id="zoomLabel">Zoom 100%</span>
  </div>
  <div class="play-grid">
    <div class="panel deck">
      <button class="btn quiet" id="previous">Previous</button>
      <div class="viewport">
        <div id="track">
          <div class="slide">1</div><div class="slide">2</div><div class="slide">3</div>
          <div class="slide">4</div><div class="slide">5</div>
        </div>
      </div>
      <span id="pageLabel">Page 1 of 5</span>
      <button class="btn quiet" id="next">Next</button>
    </div>

    <div class="panel">
      <h3>Click target</h3>
      <p class="hint">Click it with your hand, or look at it and double blink.</p>
      <button class="big-btn" id="tapBtn">Clicked 0 times</button>
    </div>

    <div class="panel">
      <h3>Reaction</h3>
      <p class="hint">Thumbs up or down, nod or shake, smile or kiss.</p>
      <div class="reaction"><span id="reaction">🫥</span><span id="reactionLabel">No reaction yet</span></div>
    </div>

    <div class="panel sandbox">
      <h3>Drag area</h3>
      <p class="hint">Pinch over the card to pick it up.</p>
      <div id="field"><div id="card">Drag me</div></div>
    </div>
  </div>
</section>`,
  setup(root) {
    const $ = id => root.getElementById(id);
    $("previous").onclick = () => turnPage(-1);
    $("next").onclick = () => turnPage(1);
    $("tapBtn").onclick = () => { taps++; each("try", showTry); };
    showTry(root);
    placeCard(root);
  }
};

PANELS.about = {
  title: "About gestures", side: "left",
  css: `
  .tips { max-width: 70ch; }
  .tips h2 { font-size: 28px; letter-spacing: -0.02em; margin-bottom: 12px; }
  .tips ul { margin: 0; padding-left: 1.2em; color: var(--muted); }
  .tips li { margin-bottom: 8px; }
  .tips b { color: var(--ink); }`,
  html: `
<section class="tips" aria-labelledby="tipsTitle">
  <h2 id="tipsTitle">Getting reliable tracking</h2>
  <ul>
    <li><b>Light your face and hands from the front.</b> A bright window behind you makes hands and eyes hard to see.</li>
    <li><b>Sit about an arm's length away</b> for hand and face gestures, and step back until your raised arms fit in the frame for the dance and T-pose.</li>
    <li><b>Recenter the eye pointer</b> whenever it drifts: face the middle of the screen and close your eyes for a second, or use the Recenter button.</li>
    <li><b>Steer mostly with your head.</b> Webcams see eye movement only roughly, so eyes fine-tune where the head points.</li>
    <li><b>Make a fist or wink to stop</b> before reaching for a mug or looking away from the screen for a while.</li>
    <li><b>Keep this tab visible.</b> Browsers stop the camera loop in hidden tabs.</li>
  </ul>
</section>`,
  setup() {}
};

// ---------- The panels ----------
const shown = new Set();   // every <motion-panel> in the page
const each = (name, fn) => { for (const p of shown) if (p.panel === name) fn(p.shadowRoot, p); };
const isDark = () => document.documentElement.classList.contains("dark") || !!document.body?.classList.contains("dark");

class MotionPanel extends HTMLElement {
  get panel() { return this.getAttribute("panel"); }
  connectedCallback() {
    const def = PANELS[this.panel];
    if (!def) return;
    addFont();
    this.toggleAttribute("dark", isDark());
    shown.add(this);
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${COLORS}${BASE}${def.css}</style>
      <button class="close" type="button" aria-label="Close ${def.title}" title="Close" data-local><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
      <div class="body">${def.html}</div>${GRIPS}`;
    for (const g of root.querySelectorAll(".grip")) g.addEventListener("pointerdown", e => resizePanel(this, g, e));
    root.querySelector(".close").onclick = () => close(this.panel);
    root.querySelector(".body").addEventListener("scroll", () => menus.forEach(m => m.close(false)), { passive: true });
    def.setup(root);
  }
  disconnectedCallback() { shown.delete(this); }
}
// Follow the page as it switches between light and dark
function syncDark() {
  const dark = isDark();
  for (const p of shown) p.toggleAttribute("dark", dark);
  overlay?.toggleAttribute("dark", dark);
}
const darkWatch = new MutationObserver(syncDark);
darkWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
const watchBody = () => darkWatch.observe(document.body, { attributes: true, attributeFilter: ["class"] });
document.body ? watchBody() : document.addEventListener("DOMContentLoaded", watchBody);

// The font has to be in the page itself, since shadow roots can't load one
function addFont() {
  if (document.querySelector('link[href*="Familjen+Grotesk"]')) return;
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = "https://fonts.googleapis.com/css2?family=Familjen+Grotesk:wght@400;500;600;700&display=swap";
  document.head.append(l);
}

// ---------- Drop-down menus ----------
// onPick returns true to keep the menu open (for checkboxes)
const menus = [];
function setupMenu(btn, menu, onPick) {
  const items = () => [...menu.querySelectorAll("[role^=menuitem]")];
  const close = refocus => {
    if (menu.hidden) return;
    menu.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if (refocus) btn.focus();
  };
  const open = () => {
    menus.forEach(m => m.close(false));
    menu.hidden = false;
    const r = btn.getBoundingClientRect();
    const fitsBelow = r.bottom + 6 + menu.offsetHeight <= innerHeight - 8;
    menu.style.top = (fitsBelow ? r.bottom + 6 : Math.max(8, r.top - menu.offsetHeight - 6)) + "px";
    menu.style.left = clamp(r.right - menu.offsetWidth, 8, innerWidth - menu.offsetWidth - 8) + "px";
    btn.setAttribute("aria-expanded", "true");
    (items().find(i => i.getAttribute("aria-checked") === "true") ?? items()[0]).focus();
  };
  btn.onclick = () => menu.hidden ? open() : close(true);
  menu.addEventListener("click", e => {
    const it = e.target.closest("[role^=menuitem]");
    if (it && !onPick(it)) close(true);
  });
  menu.addEventListener("keydown", e => {
    const list = items(), i = list.indexOf(menu.getRootNode().activeElement);
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); list[(i + step + list.length) % list.length].focus(); }
    if (e.key === "Escape" || e.key === "Tab") close(true);
  });
  menus.push({ btn, menu, close });
}
document.addEventListener("pointerdown", e => {
  const path = e.composedPath();   // reaches into the panels
  for (const m of menus) if (!path.includes(m.menu) && !path.includes(m.btn)) m.close(false);
});
addEventListener("scroll", () => menus.forEach(m => m.close(false)), { passive: true });

// ---------- Gestures: rows light up live ----------
function flash(g) {
  each("gestures", root => {
    const li = root.querySelector(`.gestures li[data-g="${g}"]`);
    if (!li) return;
    li.classList.remove("flash"); void li.offsetWidth; li.classList.add("flash");
  });
}
// live: how far along each gesture seen in this frame is, by its row
function paintGuide(live) {
  each("gestures", root => {
    for (const li of root.querySelectorAll(".gestures li")) {
      li.classList.toggle("on", li.dataset.g in live);
      li.style.setProperty("--p", live[li.dataset.g] ?? 0);
    }
    for (const t of root.querySelectorAll(".tab"))
      t.classList.toggle("live", !!root.getElementById(t.getAttribute("aria-controls")).querySelector("li.on"));
  });
}

// Hand icons. Each finger is "up", "dip" (moving down, with its old outline and an arrow) or "fold".
function handSVG({ index = "up", middle = "up" } = {}) {
  const skin = 'fill="#FFC83D" stroke="#B7791F" stroke-width="1.1"';
  const ghost = 'fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="1" stroke-dasharray="2 1.6"';
  const bothDip = index === "dip" && middle === "dip";
  const finger = (x, tip, state) => {
    const w = 4.4, base = 19;
    if (state === "fold") return `<rect x="${x}" y="13" width="${w}" height="6.5" rx="2.2" ${skin}/>`;
    const top = state === "dip" ? tip + 6 : tip;
    const solid = `<rect x="${x}" y="${top}" width="${w}" height="${base - top}" rx="2.2" ${skin}/>`;
    // A single moving finger shows its old outline; when both move, the arrows say enough
    return state === "dip" && !bothDip ? `<rect x="${x}" y="${tip}" width="${w}" height="${base - tip}" rx="2.2" ${ghost}/>` + solid : solid;
  };
  const arrow = x => `<path d="M${x} 3.5v7m-2.6-2.6 2.6 2.6 2.6-2.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
  const overArrow = x => `<path d="M${x} 0.9v6.2m-1.9-1.9 1.9 1.9 1.9-1.9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`;
  return `<svg viewBox="0 0 32 32" aria-hidden="true">
    <rect x="17.4" y="12.6" width="4.2" height="6.4" rx="2.1" ${skin}/>
    <rect x="21.4" y="13.8" width="3.8" height="5.4" rx="1.9" ${skin}/>
    ${finger(12.8, 2.8, middle)}${finger(8.2, 4, index)}
    <rect x="7.5" y="15" width="18" height="13.5" rx="5.5" ${skin}/>
    <rect x="3.6" y="16.5" width="4.6" height="9.5" rx="2.3" transform="rotate(-28 5.9 21.2)" ${skin}/>
    ${index === "dip" && middle === "dip"
      ? overArrow(10.4) + overArrow(15)                     // both fingers: arrows side by side over them
      : (index === "dip" ? arrow(4.4) : "") + (middle === "dip" ? arrow(20.4) : "")}
  </svg>`;
}

const METHODS = {
  both: { icon: { index: "dip", middle: "dip" }, where: "At pink circle",
    how: "Point with two fingers, then quickly dip both together and lift them. The click lands where your fingertips were just before they started to move." },
  middle: { icon: { index: "up", middle: "dip" }, where: "At pink circle",
    how: "Keep your index finger still and fold your middle finger down. The click lands where your index tip was just before the fold began." },
  single: { icon: { index: "dip", middle: "fold" }, where: "Where you look",
    how: "Point with your index finger alone and dip it. The click lands on the blue eye circle, or on the pink circle when your eyes aren't tracked. If that circle has sat still for 10 seconds (dashed outline), tap three times quickly." }
};
let clickMethod = "both";
try { const saved = localStorage.getItem("gesture-click-method"); if (saved in METHODS) clickMethod = saved; } catch {}
function showClickMethod(root) {
  const m = METHODS[clickMethod];
  for (const it of root.querySelectorAll("#clickMenu [role=menuitemradio]")) it.setAttribute("aria-checked", it.dataset.method === clickMethod);
  root.getElementById("clickGlyph").innerHTML = handSVG(m.icon);
  root.getElementById("clickHow").textContent = m.how;
  root.getElementById("clickWhere").textContent = m.where;
}
function setClickMethod(m, say = false) {
  clickMethod = m;
  each("gestures", showClickMethod);
  save("gesture-click-method", m);
  hashChanged();
  P.engine?.clickMethodChanged?.();
  if (say) announce("Click method changed");
}

// ---------- Eye pointer: face readout and settings ----------
// Where each gesture starts, as a position on its bar. Drag the marks to change them; they're saved in this browser.
// The line on each bar is how far the bar must fill for that gesture to start.
const CUTOFF_DEFAULTS = { eyeL: 0.5, eyeR: 0.5, mouth: 0.45, smile: 0.6, pucker: 0.6, brows: 0.425 };
const cutoff = { ...CUTOFF_DEFAULTS };
const savedCutoffs = load("gesture-cutoffs");
for (const k in CUTOFF_DEFAULTS) if (typeof savedCutoffs[k] === "number") cutoff[k] = savedCutoffs[k];
const saveCutoffs = () => { save("gesture-cutoffs", JSON.stringify(cutoff)); hashChanged(); };
const METERS = [
  ["eyeL", "Left eye closed"], ["eyeR", "Right eye closed"],
  ["lookX", "Gaze left or right", true], ["lookY", "Gaze up or down", true],
  ["mouth", "Mouth open (Scroll up with finger on nose)"], ["smile", "Smile"], ["pucker", "Pucker"], ["brows", "Eyebrows raised"],
  ["turn", "Head turn", true], ["nodM", "Head up or down", true], ["tiltM", "Head tilt", true]
];
function placeMarks(root) {
  for (const key in CUTOFF_DEFAULTS) {
    const meter = root.querySelector(`.meter[data-key="${key}"]`), mk = meter.querySelector(".mark"), v = cutoff[key];
    mk.style.left = v * 100 + "%";
    mk.setAttribute("aria-valuenow", Math.round(v * 100));
    mk.setAttribute("aria-valuetext", Math.round(v * 100) + "%");
    meter.querySelector("em").textContent = Math.round(v * 100) + "%";
  }
}
function makeAdjustable(meter, key) {
  const el = meter.querySelector(".bar");
  const setFrom = x => {
    const r = el.getBoundingClientRect();
    cutoff[key] = clamp((x - r.left) / r.width, 0.05, 0.95);
    each("eyes", placeMarks);
  };
  // Drag a mark, or press anywhere on the bar to move the mark there
  el.addEventListener("pointerdown", e => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    meter.classList.add("adjusting");
    setFrom(e.clientX);
    const move = ev => setFrom(ev.clientX);
    const up = () => {
      meter.classList.remove("adjusting");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      saveCutoffs();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  });
  // Keyboard: arrows move the mark by 1% (hold Shift for 5%)
  el.addEventListener("keydown", e => {
    const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    cutoff[key] = clamp(cutoff[key] + dir * (e.shiftKey ? 0.05 : 0.01), 0.05, 0.95);
    each("eyes", placeMarks);
    saveCutoffs();
  });
}
const SIGNED = new Set(METERS.filter(m => m[2]).map(m => m[0]));
function setMeter(key, v) {
  each("eyes", root => {
    const el = root.querySelector(`.meter[data-key="${key}"] .bar`);
    if (SIGNED.has(key)) {
      v = clamp(v);
      el.style.setProperty("--l", 0.5 + Math.min(0, v) / 2);
      el.style.setProperty("--w", Math.abs(v) / 2);
    } else {
      el.style.setProperty("--l", 0);
      el.style.setProperty("--w", clamp(v, 0, 1));
    }
  });
}

let faceOn = true, faceStatus = "Waiting for your face";
function showFace(root) {
  const b = root.getElementById("faceToggle"), s = root.getElementById("faceStatus");
  b.setAttribute("aria-pressed", faceOn);
  b.textContent = faceOn ? "Turn off" : "Turn on";
  if (s.textContent !== faceStatus) s.textContent = faceStatus;
}
function setFaceOn(v) {
  faceOn = v;
  each("eyes", showFace);
  announce(v ? "Eye pointer on" : "Eye pointer off");
  hashChanged();
  if (v) P.engine?.recenter?.();
}
function setFaceStatus(text) {
  if (text === faceStatus) return;
  faceStatus = text;
  each("eyes", showFace);
}

// What the video's menus choose (index.html), saved in this browser. The tracking calls viewChanged after changing it.
const VIEW_DEFAULTS = { style: "mesh", hands: true, face: true, body: true, trails: false, video: "transparent", character: "", eyes: "simple", mirror: true };
const COSTUMES = ["rabbit", "santa", "reindeer", "snowman", "elf", "gingerbread"];
const view = { ...VIEW_DEFAULTS, ...load("gesture-view") };
try {
  // Characters used to be one of the backgrounds, each with a scene of its own
  if (COSTUMES.includes(view.video)) { view.character = view.video; view.video = "transparent"; }
  // Transparent became the default: switch to it once, then remember your choices as usual
  if (!localStorage.getItem("gesture-transparent-default")) { view.video = "transparent"; save("gesture-transparent-default", "1"); }
  // Lines and Face Mesh became the default: switch to it once, then remember your choices as usual
  if (!localStorage.getItem("gesture-mesh-default")) { view.style = "mesh"; save("gesture-mesh-default", "1"); }
} catch {}
function viewChanged() {
  save("gesture-view", JSON.stringify(view));
  hashChanged();
}

// Settings saved in this browser: eye-pointer sensitivity, background blur, face close-up scale and the characters' body size
const SETTING_DEFAULTS = { sensitivity: 1, bgBlur: 0, faceZoom: 1, bodySize: 1 };
const settings = { ...SETTING_DEFAULTS, ...load("gesture-settings") };
const SLIDERS = { sens: "sensitivity", bgBlur: "bgBlur", faceZoom: "faceZoom", bodySize: "bodySize" };
function showSettings(root) {
  const $ = id => root.getElementById(id);
  for (const [id, key] of Object.entries(SLIDERS)) $(id).value = settings[key];
  $("bgBlurOut").textContent = settings.bgBlur + " px";
  $("faceZoomOut").textContent = settings.faceZoom.toFixed(1) + "x";
  $("bodySizeOut").textContent = settings.bodySize.toFixed(1) + "x";
}
function settingsChanged() {
  each("eyes", showSettings);
  save("gesture-settings", JSON.stringify(settings));
  hashChanged();
  P.engine?.settingsChanged?.();
}
function restoreDefaults() {
  Object.assign(cutoff, CUTOFF_DEFAULTS);
  saveCutoffs();
  each("eyes", placeMarks);
  Object.assign(settings, SETTING_DEFAULTS);
  P.engine?.restored?.();
  settingsChanged();
  announce("Defaults restored");
}

// ---------- Choices in the page's hash ----------
// Each choice by its name in the hash (see the top): how to get and set it, its text there, and what that text means
// (undefined when it isn't one of its values). own: how you use it, which a link without it leaves alone.
const one = (of, key, normal, values) => ({ get: () => of[key], set: v => { of[key] = v; }, normal, write: v => v, read: t => values.includes(t) ? t : undefined });
const flag = (of, key, normal) => ({ get: () => of[key], set: v => { of[key] = v; }, normal, write: v => v ? "on" : "off", read: t => ({ on: true, off: false })[t] });
const range = (of, key, normal, lo, hi, own = false, scale = 1) => ({ get: () => of[key], set: v => { of[key] = v; }, normal, own,
  write: v => String(+(v * scale).toFixed(2)), read: t => t !== "" && isFinite(t) ? clamp(t / scale, lo, hi) : undefined });
const percent = key => range(cutoff, key, CUTOFF_DEFAULTS[key], 0.05, 0.95, true, 100);
const CHOICES = {
  character: one(view, "character", "", COSTUMES),
  eyes: one(view, "eyes", "simple", ["simple", "googly", "elf"]),
  lines: one(view, "style", "mesh", ["mesh", "both", "lines", "dots", "off"]),
  background: one(view, "video", "transparent", ["transparent", "dark", "snow", "relax", "moon", "camera", "dim", "mono", "blur", "night"]),
  hands: flag(view, "hands", true), face: flag(view, "face", true), body: flag(view, "body", true),
  trails: flag(view, "trails", false), mirror: flag(view, "mirror", true),
  zoom: range(settings, "faceZoom", 1, 1, 4), blur: range(settings, "bgBlur", 0, 0, 20), bodysize: range(settings, "bodySize", 1, 0.5, 1.5),
  pointer: { ...flag(null, null, true), get: () => faceOn, set: v => { faceOn = v; } },
  sensitivity: range(settings, "sensitivity", 1, 0.5, 2, true),
  click: { ...one(null, null, "both", Object.keys(METHODS)), own: true, get: () => clickMethod, set: v => { clickMethod = v; } },
  lefteye: percent("eyeL"), righteye: percent("eyeR"), mouth: percent("mouth"), smile: percent("smile"), pucker: percent("pucker"), brows: percent("brows")
};
// The hash's motion values by name, or null with none. localsite.js reads and writes the hash where it's loaded.
function readHash() {
  let found = {};
  if (typeof window.getHash === "function") found = window.getHash().motion;
  else for (const pair of location.hash.slice(1).split("&")) {
    const [, name, text] = /^motion\.([^=]+)=(.*)$/.exec(pair) || [];
    if (name) found[name] = text;
  }
  if (!found || typeof found !== "object" || !Object.keys(found).length) return null;
  const decoded = t => { try { return decodeURIComponent(t); } catch { return String(t); } };
  return Object.fromEntries(Object.entries(found).map(([name, text]) => [name, decoded(text)]));
}
// Replaces all of the hash's motion values, keeping the rest of it, without adding to the browser's history
function putHash(values) {
  hashSeen = hashText(values);
  if (hashSeen === hashText(readHash())) return;
  if (typeof window.goHashQuiet === "function") { window.goHashQuiet({ motion: values }, "motion"); return; }
  const rest = location.hash.slice(1).split("&").filter(pair => pair && !pair.startsWith("motion."));
  const hash = [...rest, ...Object.entries(values).map(([name, text]) => `motion.${name}=${encodeURIComponent(text).replace(/%2C/g, ",")}`)].join("&");
  history.replaceState(history.state, "", location.pathname + location.search + (hash && "#" + hash));
}
const hashText = values => JSON.stringify(Object.entries(values || {}).sort());
let hashLink = null, hashSeen = "", hashTimer = 0;
// Keeps the hash up to date from here on. A page that shows the view among other things (the Talk Circle) adds what's
// its own: extra() gives its values, apply(values) follows them, and cleared() is for when the hash no longer has any.
function linkHash(options = {}) {
  hashLink = options;
  hashSeen = hashText(readHash());
  hashChanged();
}
function unlinkHash() {
  hashLink = null;
  clearTimeout(hashTimer); hashTimer = 0;
  putHash({});
}
// A moment after the last change, since browsers limit how often a page's address changes
function hashChanged() {
  if (!hashLink) return;
  clearTimeout(hashTimer);
  hashTimer = setTimeout(writeHash, 300);
}
function writeHash() {
  clearTimeout(hashTimer); hashTimer = 0;
  const values = { ...hashLink.extra?.() };
  for (const [name, c] of Object.entries(CHOICES)) {
    const text = c.write(c.get());
    if (text !== c.write(c.normal)) values[name] = text;
  }
  putHash(values);
}
function applyHash(values) {
  for (const [name, c] of Object.entries(CHOICES)) {
    const v = name in values ? c.read(values[name]) : undefined;
    if (v !== undefined) c.set(v);
    else if (!c.own) c.set(c.normal);
  }
  each("eyes", root => { placeMarks(root); showFace(root); });
  saveCutoffs();
  setClickMethod(clickMethod);
  settingsChanged();
  viewChanged();
  P.engine?.viewChanged?.();
}
// The hash changed some other way: typed, a link, or Back
function followHash() {
  if (!hashLink) return;
  if (hashTimer) { writeHash(); return; }   // a choice made just now comes first
  const values = readHash();
  if (hashText(values) === hashSeen) return;
  hashSeen = hashText(values);
  if (!values && hashLink.cleared) { hashLink.cleared(); return; }
  applyHash(values || {});
  hashLink.apply?.(values || {});
}
document.addEventListener("hashChangeEvent", followHash);   // localsite.js
addEventListener("hashchange", followHash);

// ---------- Try it here ----------
const PAGES = 5, CARD_AT = "16px";
let page = 1, taps = 0, zoom = 1, pageZoom = 1, reaction = ["🫥", "No reaction yet"];
const trying = () => [...shown].some(p => p.panel === "try");
function showTry(root) {
  const $ = id => root.getElementById(id);
  $("track").style.transform = `translateX(${-(page - 1) * 100}%)`;
  $("pageLabel").textContent = `Page ${page} of ${PAGES}`;
  $("tapBtn").textContent = `Clicked ${taps} ${taps === 1 ? "time" : "times"}`;
  $("reaction").textContent = reaction[0];
  $("reactionLabel").textContent = reaction[1];
  $("play").style.zoom = zoom;
  $("zoomLabel").textContent = "Zoom " + Math.round(zoom * 100) + "%";
}
function placeCard(root) { const c = root.getElementById("card"); c.style.left = c.style.top = CARD_AT; }
// Turns the page here. Where this panel isn't open, the page around can turn something of its own instead: it gets a
// motion-panels:page event with the step, 1 or -1 (the Talk Circle changes its question).
function turnPage(step) {
  if (!trying()) { document.dispatchEvent(new CustomEvent("motion-panels:page", { detail: { step } })); return; }
  page = clamp(page + step, 1, PAGES);
  each("try", showTry);
}
function react(emoji, label) { reaction = [emoji, label]; each("try", showTry); }
// Zooms this panel, or where it isn't open over another page, that page's content: what's marked data-motion-zoom, else
// what follows its first screen (.after-fullscreen), else its <main>
const zoomed = () => document.querySelector("[data-motion-zoom]") || document.querySelector(".after-fullscreen") || document.querySelector("main");
function setZoom(z) {
  z = clamp(z, 0.6, 1.8);
  if (surrounding && !trying()) { pageZoom = z; const c = zoomed(); if (c) c.style.zoom = z === 1 ? "" : z; return; }
  zoom = z;
  each("try", showTry);
}
// The card to drag and the field it's in, or null while the panel isn't in view
function dragCard() {
  const p = [...shown].find(p => p.panel === "try" && p.getClientRects().length);
  return p ? { card: p.shadowRoot.getElementById("card"), field: p.shadowRoot.getElementById("field") } : null;
}
function reset() {
  page = 1; reaction = ["🫥", "No reaction yet"];
  setZoom(1);
  each("try", root => { showTry(root); placeCard(root); });
  scrollTo({ top: 0, behavior: "smooth" });
}
// Light or dark: the site's own switch where there is one (localsite.js), else .dark on <html>, as on the motion page
function toggleTheme() {
  if (typeof window.toggleDarkMode === "function") window.toggleDarkMode();
  else save("gesture-theme", document.documentElement.classList.toggle("dark") ? "dark" : "light");
  return isDark();
}

// ---------- Over the page: the pointer circles, clicks, messages and confetti ----------
let overlay = null, surrounding = false, toastTimer;
function layer() {
  if (overlay) return overlay.shadowRoot;
  addFont();
  overlay = document.createElement("div");
  overlay.className = "motion-overlay";
  overlay.setAttribute("data-words-stay", "");
  overlay.toggleAttribute("dark", isDark());
  const root = overlay.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${COLORS}
  /* On-screen circles: pink follows your hand, blue follows your eyes and head */
  #cursor, #eyeCursor { position: fixed; left: 0; top: 0; border-radius: 50%; pointer-events: none;
                        display: none; transition: background .1s, transform .1s, opacity .3s; }
  #cursor { width: 30px; height: 30px; margin: -15px 0 0 -15px; border: 3px solid var(--pink); z-index: 21; }
  #cursor.idle { opacity: .45; }
  #cursor.grab { background: var(--pink); transform: scale(.75); }
  #cursor.tapping { transform: scale(.55); background: var(--pink); }
  #eyeCursor { width: 38px; height: 38px; margin: -19px 0 0 -19px; border: 3px solid var(--cobalt); z-index: 20;
               box-shadow: 0 0 0 6px color-mix(in srgb, var(--cobalt) 18%, transparent); }
  #eyeCursor.tapping { transform: scale(.55); background: var(--cobalt); }
  #cursor.rested, #eyeCursor.rested { border-style: dashed; }
  .splash { position: fixed; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%;
            pointer-events: none; z-index: 25; border: 3px solid var(--c);
            background: color-mix(in srgb, var(--c) 30%, transparent);
            animation: splash .6s cubic-bezier(.2, .7, .3, 1) forwards; }
  .splash.ptr { --c: var(--pink); }  .splash.eye { --c: var(--cobalt); }  .splash.mouse { --c: var(--muted); }
  @keyframes splash { from { transform: scale(.4); opacity: 1; } to { transform: scale(3.6); opacity: 0; } }

  .confetti { position: fixed; top: -50px; font-size: 34px; pointer-events: none; z-index: 30;
              animation: fall 2.6s cubic-bezier(.3, .1, .6, 1) forwards; }
  @keyframes fall { to { transform: translateY(115vh) rotate(680deg); } }
  /* Messages, where the page has nowhere of its own for them */
  #toast { position: fixed; z-index: 22; left: 50%; top: var(--toast-top, 18px); translate: -50% 0; pointer-events: none; white-space: nowrap;
           padding: 8px 18px; border-radius: 999px; background: #F8F7FC; color: #1F1B3D;
           font: 700 18px/1.45 "Familjen Grotesk", system-ui, sans-serif; letter-spacing: -0.01em; box-shadow: 0 4px 18px rgb(20 17 43 / .3);
           opacity: 0; transform: translateY(10px) scale(.96); transition: opacity .18s, transform .18s; }
  #toast.show { opacity: 1; transform: none; }
</style><div id="eyeCursor"></div><div id="cursor"></div><div id="toast" role="status" aria-live="polite"></div>`;
  document.body.append(overlay);
  return root;
}
function announce(msg) {
  if (P.engine?.announce) return P.engine.announce(msg);
  if (!surrounding) return;
  const t = layer().getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1400);
}
// The pink circle follows your hand ("ptr") and the blue one your eyes ("eye")
function paintCircle(which, on, x, y, className) {
  const c = layer().getElementById(which === "eye" ? "eyeCursor" : "cursor");
  c.style.display = on ? "block" : "none";
  c.style.left = x + "px";
  c.style.top = y + "px";
  c.className = className;
}
// A ripple where a click lands. kind: "ptr" (pink), "eye" (blue) or "mouse"
function splash(x, y, kind) {
  const s = document.createElement("div");
  s.className = "splash " + kind;
  s.style.left = x + "px";
  s.style.top = y + "px";
  layer().append(s);
  setTimeout(() => s.remove(), 700);
}
function burst(emojis, count = 44) {
  if (calm) return;
  for (let i = 0; i < count; i++) {
    const c = document.createElement("div");
    c.className = "confetti";
    c.textContent = emojis[i % emojis.length];
    c.style.left = Math.random() * 100 + "vw";
    c.style.animationDelay = Math.random() * 0.9 + "s";
    layer().append(c);
    setTimeout(() => c.remove(), 4000);
  }
}

// What a click at a point lands on, looking inside the panels and other shadow roots
const CLICKABLE = "button, a, input, label, select, summary, [onclick], [role=button], [role=tab], [role^=menuitem]";
function targetAt(x, y) {
  let el = document.elementFromPoint(x, y);
  for (let inner; el?.shadowRoot && (inner = el.shadowRoot.elementFromPoint(x, y)) && inner !== el;) el = inner;
  const t = el?.closest(CLICKABLE) ?? el;
  return t === document.documentElement || t === document.body ? null : t;
}

// ---------- Panels open over a page ----------
// "gestures" opens at the right and "eyes" and "about" at the left, GAP from the window's edges, below TOP and above BOTTOM
// (surround's options: the page's header, and any controls along its bottom). "try" spans the bottom. Where the window
// hasn't room for both sides and SPARE between them, opening one side closes the other. On windows under NARROW, one
// panel is open at a time, across the bottom.
// Dragging an edge or a corner resizes a panel (resizePanel), no smaller than MIN_W (or its minWidth) by MIN_H, and still
// leaving SPARE and KEEP clear for the page. A resized panel keeps its size until the page reloads, also when closed and
// opened again. The page hears of each change by a motion-panels:change event, with resizing true during a drag.
const GAP = 14, WIDTH = 380, SPARE = 280, NARROW = 700, KEEP = 230, MIN_W = 260, MIN_H = 110;
let edges = {}, docks = null, resizing = false;
const edge = name => { const v = edges[name]; return (typeof v === "function" ? v() : v) || 0; };
const narrow = () => innerWidth < NARROW;
const openPanels = () => [...shown].filter(p => p.hasAttribute("docked"));
const isOpen = name => openPanels().some(p => p.panel === name);
function makeDocks() {
  docks = {};
  for (const side of ["left", "right", "bottom"]) {
    const d = docks[side] = document.createElement("div");
    d.className = "motion-dock motion-dock-" + side;
    d.setAttribute("data-words-stay", "");
    d.style.cssText = `position: fixed; z-index: 900; display: flex; flex-direction: column; gap: ${GAP}px; pointer-events: none; align-items: ${{ left: "flex-start", right: "flex-end", bottom: "stretch" }[side]};`;
    document.body.append(d);
  }
  // The sides stay above the bottom panel as it grows, and the page hears of the change
  new ResizeObserver(() => arrange()).observe(docks.bottom);
  addEventListener("resize", () => arrange());
}
function open(name) {
  if (!PANELS[name] || isOpen(name)) return;
  if (!docks) makeDocks();
  const side = PANELS[name].side, crowded = innerWidth < 2 * WIDTH + 4 * GAP + SPARE;
  for (const p of openPanels()) {
    const s = PANELS[p.panel].side;
    if (narrow() || (crowded && side !== "bottom" && s !== "bottom" && s !== side)) p.remove();
  }
  const el = document.createElement("motion-panel");
  el.setAttribute("panel", name);
  el.setAttribute("docked", "");
  el.setAttribute("role", "region");
  el.setAttribute("aria-label", PANELS[name].title);
  docks[side].append(el);
  arrange();
}
function close(name) {
  for (const p of openPanels()) if (!name || p.panel === name) p.remove();
  if (docks) arrange();
}
function arrange() {
  layout();
  document.dispatchEvent(new CustomEvent("motion-panels:change", { detail: { open: openPanels().map(p => p.panel), resizing } }));
  if (!resizing) hashChanged();   // which panels are open
}
function layout() {
  if (narrow()) openPanels().slice(0, -1).forEach(p => p.remove());   // the window may have been wider
  const top = edge("top") + GAP, low = edge("bottom") + GAP, across = innerWidth - 2 * GAP;
  const place = (d, css) => Object.assign(d.style, { left: "", right: "", top: "", bottom: "", width: "", maxHeight: "" }, css);
  // At least KEEP of the window's height stays clear above the bottom panel
  const tall = Math.max(120, innerHeight - top - low - KEEP);
  const sheet = d => {
    place(d, { left: GAP + "px", right: GAP + "px", bottom: low + "px", maxHeight: tall + "px" });
    for (const p of d.children) {
      const z = sizeOf(p), spare = Math.max(0, across - minWidth(p)), left = clamp(z.left || 0, 0, spare), right = clamp(z.right || 0, 0, spare - left);
      fit(p, "auto", z.height, `0 ${right}px ${clamp(z.bottom || 0, 0, Math.max(0, tall - MIN_H))}px ${left}px`);
    }
  };
  sheet(docks.bottom);
  if (narrow()) { sheet(docks.left); sheet(docks.right); return; }
  const b = docks.bottom.childElementCount ? docks.bottom.offsetHeight + GAP : 0;
  const height = Math.max(120, innerHeight - top - low - b);
  // How far each side reaches into the window. Where that leaves less than SPARE, the side that was widened most gives way.
  const reach = {};
  for (const side of ["left", "right"]) reach[side] = Math.max(0, ...[...docks[side].children].map(p => (sizeOf(p).near || 0) + (sizeOf(p).width || WIDTH)));
  for (const side of reach.left > reach.right ? ["left", "right"] : ["right", "left"])
    reach[side] -= clamp(reach.left + reach.right + SPARE - across, 0, Math.max(0, reach[side] - WIDTH));
  for (const side of ["left", "right"]) {
    place(docks[side], { [side]: GAP + "px", top: top + "px", width: reach[side] + "px", maxHeight: height + "px" });
    for (const p of docks[side].children) {
      const z = sizeOf(p), near = clamp(z.near || 0, 0, reach[side] - MIN_W), down = clamp(z.top || 0, 0, Math.max(0, height - MIN_H));
      fit(p, Math.min(z.width || WIDTH, reach[side] - near) + "px", z.height, `${down}px ${side === "right" ? near : 0}px 0 ${side === "left" ? near : 0}px`);
    }
  }
}
const fit = (p, width, height, margin) => Object.assign(p.style, { width, height: height ? height + "px" : "", margin });

// What dragging set, by panel, and apart for phone widths. At the sides: near (the space to the window's edge), top (the
// space above it), width and height. Along the bottom: left, right and bottom (the space around it), and height.
const sizes = {};
const minWidth = p => PANELS[p.panel].minWidth || MIN_W;
const sizeOf = p => sizes[p.panel + (narrow() ? " narrow" : "")] ??= {};
function resizePanel(panel, grip, e) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  menus.forEach(m => m.close(false));
  const to = grip.dataset.edge, dock = panel.parentElement, side = narrow() || dock === docks.bottom ? "bottom" : dock === docks.left ? "left" : "right";
  const z = sizeOf(panel), was = panel.getBoundingClientRect(), from = { x: e.clientX, y: e.clientY };
  // Where each edge can go, which includes where it is now
  const others = [...dock.children], after = others.slice(others.indexOf(panel) + 1).length * (MIN_H + GAP);
  const low = innerHeight - edge("bottom") - GAP, end = innerWidth - GAP;
  const room = end - GAP - SPARE - (side === "bottom" ? 0 : docks[side === "left" ? "right" : "left"].offsetWidth);
  const min = { x: side === "right" ? end - room : GAP, y: side === "bottom" ? low - parseFloat(dock.style.maxHeight) : was.top - parseFloat(panel.style.marginTop) };
  const max = { x: side === "left" ? GAP + room : end, y: side === "bottom" ? low : dock.getBoundingClientRect().top + parseFloat(dock.style.maxHeight) - after };
  const within = (v, lo, hi, now) => clamp(v, Math.min(lo, now), Math.max(hi, now));
  // The panels sharing this side give way first
  for (const p of others) p.style.flexShrink = p === panel ? 1 : 1000;
  let at = null, frame = 0;
  resizing = true;
  const apply = () => {
    frame = 0;
    const dx = at.clientX - from.x, dy = at.clientY - from.y;
    const left = to.includes("w") ? within(was.left + dx, min.x, was.right - minWidth(panel), was.left) : was.left;
    const right = to.includes("e") ? within(was.right + dx, was.left + minWidth(panel), max.x, was.right) : was.right;
    const top = to.includes("n") ? within(was.top + dy, min.y, was.bottom - MIN_H, was.top) : was.top;
    const bottom = to.includes("s") ? within(was.bottom + dy, was.top + MIN_H, max.y, was.bottom) : was.bottom;
    if (/[we]/.test(to)) Object.assign(z, side === "bottom" ? { left: left - GAP, right: end - right } : { near: side === "left" ? left - GAP : end - right, width: right - left });
    if (/[ns]/.test(to)) Object.assign(z, { height: bottom - top }, side === "bottom" ? { bottom: low - bottom } : { top: top - min.y });
    arrange();
  };
  const move = e => { at = e; frame ||= requestAnimationFrame(apply); };
  const done = () => {
    if (frame) { cancelAnimationFrame(frame); apply(); }
    grip.removeEventListener("pointermove", move);
    for (const type of ["pointerup", "pointercancel"]) grip.removeEventListener(type, done);
    each("try", keepCard);
    resizing = false;
    arrange();
  };
  grip.setPointerCapture(e.pointerId);
  grip.addEventListener("pointermove", move);
  for (const type of ["pointerup", "pointercancel"]) grip.addEventListener(type, done);
}
// The card stays in its area as that gets smaller
function keepCard(root) {
  const card = root.getElementById("card"), field = root.getElementById("field");
  card.style.left = clamp(card.offsetLeft, 0, Math.max(0, field.clientWidth - card.offsetWidth)) + "px";
  card.style.top = clamp(card.offsetTop, 0, Math.max(0, field.clientHeight - card.offsetHeight)) + "px";
}
// The part of the window the open panels leave clear, below the page's header, or null with none open
function clearBox() {
  if (!openPanels().length) return null;
  layout();   // for the window's size now
  const used = side => docks[side].childElementCount ? docks[side].getBoundingClientRect() : null;
  const top = edge("top"), sheet = narrow() ? used("left") || used("right") || used("bottom") : used("bottom");
  const left = !narrow() && used("left")?.right || 0, right = !narrow() && used("right")?.left || innerWidth;
  return { left, top, width: right - left, height: (sheet ? sheet.top : innerHeight - edge("bottom")) - top };
}

// Gestures from a framed index.html?embed apply to this page, from surround(true, { top, bottom }) until surround(false).
// top and bottom: what to keep the panels clear of at the window's top and bottom, in pixels or as functions.
function surround(on, options = {}) {
  surrounding = on;
  edges = on ? options : edges;
  layer();
  // Above the page's own menus and header
  overlay.style.cssText = on ? `position: fixed; inset: 0; z-index: 20000; pointer-events: none; --toast-top: ${edge("top") + 18}px;` : "display: none;";
  if (on) return;
  close();
  P.engine = null;
  if (pageZoom !== 1) { const c = zoomed(); if (c) c.style.zoom = ""; pageZoom = 1; }
  paintCircle("ptr", false); paintCircle("eye", false);
  faceStatus = "Waiting for your face";
}

const P = window.MotionPanels = {
  open, close, isOpen, clearBox, surround,
  toggle: name => isOpen(name) ? close(name) : open(name),
  list: () => ["gestures", "eyes", "try", "about"].map(name => ({ name, title: PANELS[name].title })),
  get surrounding() { return surrounding; },
  // For the tracking (index.html). It sets engine to what the panels call back: recenter, viewChanged, settingsChanged,
  // restored, clickMethodChanged, and announce where it shows messages itself.
  engine: null,
  view, viewChanged, settings, cutoff, METERS, CLICKABLE, setupMenu,
  readHash, applyHash, linkHash, unlinkHash, hashChanged,
  get clickMethod() { return clickMethod; },
  get faceOn() { return faceOn; },
  get zoom() { return surrounding && !trying() ? pageZoom : zoom; },
  flash, paintGuide, setMeter, setFaceOn, setFaceStatus,
  turnPage, react, setZoom, dragCard, reset, toggleTheme,
  announce, paintCircle, splash, burst, targetAt
};
customElements.define("motion-panel", MotionPanel);
})();

/* The controls every goal world shares, from this one file, so a scene doesn't need its own (controls.md lists them for
   visitors, below the scenes on the world page):
   - arrowKeys(): the arrow keys move as W, A, S and D do, in every scene. Each arrow is passed on as its letter (code, key
     and keyCode), so a scene that reads any of them moves; what it does with the arrows itself is left out. Not in a field,
     a slider or the fly-through's direction pad, or the panel's lists, which use the arrows themselves.
   - stillClock(): "Stop all motion", which a double-click on the world does (flythru.js click), and the button beside the
     fly-through's play button. It holds the page's clock: the time each requestAnimationFrame callback is given stands
     still, so whatever a scene moves by it (its time, its dt) stops, and goes on from there once it's let go. Looking around
     still works, since the scene goes on drawing. Its sound stops too, and starts again with it: that's the fly-through's
     (setStill), through the world's sound button, in every world. Returns { rest(on), get still, rate }, rest being
     flyThru's, and rate how fast the clock goes (1 as it is): goals/scene.js makes it FAST while Shift is held during a
     scene's tour or cinematic mode, so the tour goes faster, with all that moves in it.
   - fast(): whether Shift is held, which speeds up the fly-through (flythru.js) and a tour (above) by FAST.
   - The fly-through itself (flythru.js), with what a click does while it flies (it goes toward what was clicked, with a
     circle on it), and a tour that hands the camera to it when it's clicked or dragged, is goals/scene.js's in the Goals
     plugin (worlds-plugin), and each world's own in cave and kelp.
   The Goals plugin's nav.js calls arrowKeys() in every episode, and scene.js gives stillClock().rest to the fly-through.
   A world page on its own (aquatic/) calls them itself. Each runs once per page however often it's called. */

// Where the arrows are already used: typing, sliders, the fly-through's pad, the panel's lists and its floorplan
const OWN = "input, select, textarea, [contenteditable], [role=slider], #fly-pad, #worldPanel";
const AS = { ArrowUp: ["KeyW", "w", 87], ArrowLeft: ["KeyA", "a", 65], ArrowDown: ["KeyS", "s", 83], ArrowRight: ["KeyD", "d", 68] };

export function arrowKeys(win = window) {
  if (win.__goalsArrows) return;
  win.__goalsArrows = true;
  const swap = (e) => {
    const k = AS[e.code];
    if (!k || e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.(OWN)) return;
    e.stopImmediatePropagation(); e.preventDefault(); // and the page doesn't scroll
    const as = new win.KeyboardEvent(e.type, { code: k[0], key: e.shiftKey ? k[1].toUpperCase() : k[1], keyCode: k[2], which: k[2], shiftKey: e.shiftKey, repeat: e.repeat, bubbles: true, cancelable: true, composed: true });
    // keyCode and which, for a scene that reads them, where the browser leaves them out of a made event
    if (as.keyCode !== k[2]) for (const p of ["keyCode", "which"]) Object.defineProperty(as, p, { value: k[2] });
    (e.target instanceof win.Node ? e.target : win).dispatchEvent(as);
  };
  win.addEventListener("keydown", swap, true);
  win.addEventListener("keyup", swap, true);
}

export const FAST = 2.5;

export function stillClock(win = window) {
  if (win.__goalsStill) return win.__goalsStill;
  const raf = win.requestAnimationFrame.bind(win);
  // The time given (given), from the frames' own (last): standing while held, and rate times as fast otherwise. The callbacks
  // of one frame are all given the same.
  let held = false, given = -1, last = 0;
  const time = (t) => {
    if (given < 0) given = t;
    else if (t > last && !held) given += (t - last) * clock.rate;
    if (t > last) last = t;
    return given;
  };
  win.requestAnimationFrame = (f) => raf((t) => f(time(t)));
  const clock = win.__goalsStill = {
    rate: 1,
    rest(on) {
      if (!on === !held) return;
      held = !!on; if (!held) last = Math.max(last, win.performance.now()); // the time it was held isn't counted
    },
    get still() { return held; },
  };
  return clock;
}

export function fast(win = window) {
  if (!win.__goalsShift) {
    const s = win.__goalsShift = { on: false }, set = (e) => { s.on = !!e.shiftKey; };
    for (const t of ["keydown", "keyup", "pointerdown", "pointermove"]) win.addEventListener(t, set, true);
    win.addEventListener("blur", () => { s.on = false; });
  }
  return win.__goalsShift.on;
}

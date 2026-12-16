/* The page scrolls over a goal world's scene in #fullscreen until the scene is clicked, as localsite does for the Earth map
   (localsite.js initEarthScrollCover). Then the scene takes the wheel, to zoom or move, until the pointer leaves #fullscreen
   or something outside it is clicked, or it's clicked again (not dragged) without locking the pointer. Load it in the page's <head>, before the scene's own scripts:
     <script src="../scene-scroll.js"></script>
   The scene is what's marked data-scene in #fullscreen (a canvas, or the element around it), and the Goals plugin's iframe
   (iframe.goals-scene, added by the episode's script). #fullscreen has .scene-scroll, and .scene-active once it's clicked.
   - A canvas: the wheel over it is kept from the scene's own listeners, so the page scrolls instead. On touch screens a
     vertical swipe scrolls the page too (touch-action: pan-y), until a tap makes it the scene's.
   - The iframe: the page can't see the wheel inside it, so it doesn't take the pointer (pointer-events: none) until a click,
     which goes to #fullscreen beneath it, and is passed on to the scene (a mouse's, not a touch), so it's the scene's click
     too: the first of a double-click that stops all motion, or one that takes over a tour.
   Full screen (the Fullscreen API, or energy/'s full browser window) gives the scene the wheel without a click.
   The keys are the scene's from the start: the iframe gets the keyboard with the click that makes the scene active, and before
   that, a key pressed on the page (nothing else having the keyboard) while the scene fills the middle of the window is passed
   to it, and the keyboard with it, so its keys (T, B, W A S D...) work at once. */
(function () {
  const { hypot } = Math;
  const SCENE = "[data-scene], iframe.goals-scene";
  const STYLE = `
#fullscreen.scene-scroll:not(.scene-active) iframe.goals-scene { pointer-events: none; }
#fullscreen.scene-scroll:not(.scene-active) :is(canvas[data-scene], [data-scene] canvas) { touch-action: pan-y !important; }
`;
  let fullscreen = null;
  const active = () => !!fullscreen && fullscreen.classList.contains("scene-active");
  const whole = () => !!document.fullscreenElement || document.documentElement.classList.contains("energy-full-browser");
  function setActive(on) {
    if (fullscreen) fullscreen.classList.toggle("scene-active", on);
  }
  // Whether a pointer event at this target is on the scene: the scene itself, or what's under the iframe where it ignores the
  // pointer: #fullscreen, or the element around the iframe in it (the world page's #goals-scenes).
  function onScene(e) {
    const t = e.target;
    if (!fullscreen || !(t instanceof Element) || !fullscreen.contains(t)) return false;
    return !!t.closest(SCENE) || under(t);
  }
  const under = (t) => { const f = frame(); return !!f && t !== f && t.contains(f); };
  // Ahead of the scene's own wheel listeners (capturing on window, from the <head>), so the page scrolls by default.
  addEventListener("wheel", (e) => {
    if (active() || whole() || !onScene(e)) return;
    e.stopImmediatePropagation();
  }, { capture: true });
  // The iframe, given the keyboard, without scrolling the page to it
  const frame = () => fullscreen?.querySelector("iframe.goals-scene");
  const give = (f) => { try { f.focus({ preventScroll: true }); f.contentWindow.focus(); } catch { /* not ready */ } };
  // The click that makes the iframe's scene active, passed on to what's under it there
  let passing = false, pressed = null;
  const CONTROL = "button, a[href], [role=button], [role=menuitem], [role=tab], summary, label, input, select, [data-hit]"; // data-hit: a floorplan pin's click area (panels.js)
  const pass = (e, type) => {
    const f = frame(), w = f?.contentWindow; if (!w?.document) return;
    const r = f.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, el = w.document.elementFromPoint(x, y);
    el?.dispatchEvent(new w.PointerEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, screenX: e.screenX, screenY: e.screenY,
      button: e.button, buttons: e.buttons, pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, shiftKey: e.shiftKey }));
    // a press and release on one of its controls (a menu icon, a button) is its click too, so it works on the first click; a click
    // on the scene itself isn't passed (it would start a fly-through or mouse look)
    const control = el?.closest?.(CONTROL);
    if (type === "pointerdown") {
      pressed = control;
      // its release goes to the iframe, which takes the pointer once the scene's active
      if (control) w.addEventListener("pointerup", (u) => { if (u.isTrusted) { passing = false; release(u.target); } }, { capture: true, once: true });
    }
    else release(el);
  };
  // An SVG control (a floorplan pin, role=button) has no click(), so it gets a click event of its own window
  const release = (el) => { const control = el?.closest?.(CONTROL); if (control && control === pressed) { if (typeof control.click === "function") control.click(); else { const v = control.ownerDocument.defaultView; control.dispatchEvent(new v.MouseEvent("click", { bubbles: true, cancelable: true, view: v, detail: 1 })); } } pressed = null; };
  addEventListener("pointerup", (e) => { if (passing) { passing = false; pass(e, "pointerup"); } }, true);
  // Another click on the scene once it's active (a click, not a drag) gives the wheel back to the page, unless it locked the
  // pointer for mouse look (flythru.js), where the wheel zooms. A scene that zooms with any wheel, such as energy/'s orbit,
  // so lets the page be scrolled again, as a click ending mouse look does in the others.
  let again = null;
  addEventListener("pointerup", (e) => {
    const p = again; again = null;
    if (!p || e.pointerId !== p.id || hypot(e.clientX - p.x, e.clientY - p.y) > 6 || performance.now() - p.t > 600) return;
    setTimeout(() => { if (!document.pointerLockElement && active() && !whole()) setActive(false); }, 50);
  }, true);
  addEventListener("pointerdown", (e) => {
    if (!fullscreen) return;
    passing = false; again = null;
    if (onScene(e)) {
      const f = frame(), was = active();
      if (was && !under(e.target) && e.pointerType !== "touch") again = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
      setActive(true); if (f) give(f);
      if (f && !was && under(e.target) && e.pointerType !== "touch") { passing = true; pass(e, "pointerdown"); setTimeout(() => { passing = false; }, 1500); } // its pointerup, if it comes here and not to the iframe
    }
    else if (!fullscreen.contains(e.target)) setActive(false);
  }, true);
  // A key on the page, before the iframe has the keyboard: passed to the scene, if it's in view, with what a scene reads of it
  addEventListener("keydown", (e) => {
    const f = frame(), a = document.activeElement;
    if (!f || e.ctrlKey || e.metaKey || e.altKey || e.key === "Tab" || /^(Shift|Control|Alt|Meta)/.test(e.code)) return;
    if (a && a !== document.body && a !== document.documentElement && a !== fullscreen) return; // typing, or a button's keys
    const r = f.getBoundingClientRect(), mid = innerHeight / 2;
    if (r.top > mid || r.bottom < mid || !r.width) return;
    const w = f.contentWindow; if (!w?.document?.body) return;
    e.preventDefault(); e.stopImmediatePropagation(); give(f); // the scene's key, not the page's
    const k = new w.KeyboardEvent("keydown", { code: e.code, key: e.key, shiftKey: e.shiftKey, repeat: e.repeat, location: e.location, bubbles: true, cancelable: true, composed: true });
    for (const p of ["keyCode", "which"]) if (k[p] !== e[p]) Object.defineProperty(k, p, { value: e[p] });
    (w.document.activeElement || w.document.body).dispatchEvent(k);
  }, true);
  function start() {
    fullscreen = document.getElementById("fullscreen");
    if (!fullscreen) return;
    fullscreen.classList.add("scene-scroll");
    const style = document.createElement("style");
    style.textContent = STYLE;
    document.head.append(style);
    // The parent page sees the pointer leave the iframe too, as it leaves #fullscreen
    fullscreen.addEventListener("mouseleave", () => setActive(false));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();

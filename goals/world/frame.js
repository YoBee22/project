/* Lets a panel be dragged by its handle and resized from its sides and corners, inside the element it's in. Nothing is drawn for
   that: only the cursor changes (panels.css .framed). Used by the world panels (panels.js) and groundwater's own (world.js).

   frame(panel, { handle, least, key, sized, still }) returns { moved, fit() }
     handle  what it's dragged by, other than the buttons and inputs in it (the whole panel)
     least   () => [width, height] it can be resized to at the least
     key     () => which size to use, when a panel has several, such as one for each section
     sized   is called as it's resized
     still   () => true while it's neither dragged nor resized, such as while it's filling the view
   It stays above the voice widget's row (FOOT), which would cover it.
   fit() keeps it inside, and is for when the panel is shown. A panel that's been moved or resized has the class "moved". */

const { min, max, hypot } = Math;
const clamp = (x, a, b) => max(a, min(x, b));
const EDGE = 4, FOOT = 58, SIDE = 6, USED = "button, input, select, textarea, a, summary, [role=button]";

export function frame(panel, { handle = panel, least = () => [180, 120], key = () => "", sized, still = () => false } = {}) {
  const within = panel.parentElement, sizes = new Map(), st = panel.style;
  let moved = false, x = 0, y = 0, act = null;
  panel.classList.add("framed");
  // The corner or side a pointer is on, as "nw" or "n", or "". A button or input under it leaves a corner less room.
  function corner(e) {
    const r = panel.getBoundingClientRect(), z = e.target.closest?.(USED) ? 14 : 24, t = e.clientY - r.top, b = r.bottom - e.clientY, l = e.clientX - r.left, g = r.right - e.clientX;
    const v = t < z ? "n" : b < z ? "s" : "", h = l < z ? "w" : g < z ? "e" : "";
    if (v && h) return v + h;
    return t < SIDE ? "n" : b < SIDE ? "s" : l < SIDE ? "w" : g < SIDE ? "e" : "";
  }
  const shows = (c) => { if (c) panel.dataset.corner = c; else delete panel.dataset.corner; };
  const put = () => { st.left = x + "px"; st.top = y + "px"; st.right = st.bottom = "auto"; };
  function fit() {
    if (!panel.offsetWidth) return;
    const W = within.clientWidth - EDGE * 2, H = within.clientHeight - FOOT - EDGE * 2, s = sizes.get(key());
    st.width = s ? min(s[0], W) + "px" : ""; st.height = s ? min(s[1], H) + "px" : "";
    if (s) st.maxHeight = "none"; else if (moved && parseFloat(st.maxHeight) > H || st.maxHeight === "none") st.maxHeight = H + "px";
    if (!moved) return;
    x = clamp(x, EDGE, max(EDGE, W + EDGE - panel.offsetWidth)); y = clamp(y, EDGE, max(EDGE, H + EDGE - panel.offsetHeight)); put();
  }
  panel.addEventListener("pointermove", (e) => {
    if (!act) { if (!e.buttons) shows(still() ? "" : corner(e)); return; }
    if (e.pointerId !== act.id) return;
    const dx = e.clientX - act.px, dy = e.clientY - act.py;
    if (!act.on) { if (hypot(dx, dy) < 3) return; act.on = moved = true; panel.classList.add("moved"); }
    if (!act.c) { x = act.x + dx; y = act.y + dy; fit(); return; }
    const W = within.clientWidth - EDGE, H = within.clientHeight - FOOT - EDGE, [lw, lh] = least(), right = act.x + act.w, bottom = act.y + act.h;
    const c = act.c; let w = act.w, h = act.h;
    x = act.x; y = act.y;
    if (c.includes("w")) { x = clamp(act.x + dx, EDGE, max(EDGE, right - lw)); w = right - x; } else if (c.includes("e")) { w = clamp(act.w + dx, min(lw, W - x), W - x); }
    if (c.includes("n")) { y = clamp(act.y + dy, EDGE, max(EDGE, bottom - lh)); h = bottom - y; } else if (c.includes("s")) { h = clamp(act.h + dy, min(lh, H - y), H - y); }
    sizes.set(key(), [w, h]); fit(); sized?.();
  });
  panel.addEventListener("pointerdown", (e) => {
    if (e.button || act || still()) return;
    const c = corner(e);
    if (!c && (!handle.contains(e.target) || e.target.closest(USED) || (e.target === panel && e.offsetX > panel.clientWidth))) return; // or on its scroll bar
    const r = panel.getBoundingClientRect(), o = within.getBoundingClientRect();
    act = { id: e.pointerId, c, px: e.clientX, py: e.clientY, x: r.left - o.left - within.clientLeft, y: r.top - o.top - within.clientTop, w: r.width, h: r.height, on: false };
    try { panel.setPointerCapture(e.pointerId); } catch { }
    e.preventDefault(); e.stopPropagation(); // not what's under a corner, nor the world
  }, true);
  const end = (e) => { if (act && e.pointerId === act.id) { act = null; shows(""); } };
  panel.addEventListener("pointerup", end); panel.addEventListener("pointercancel", end);
  panel.addEventListener("pointerleave", () => { if (!act) shows(""); });
  panel.addEventListener("touchstart", (e) => { if (act) e.preventDefault(); }, { passive: false }); // dragged, and not scrolled
  const seen = new ResizeObserver(() => { if (moved && !act && !still()) fit(); }); seen.observe(within); seen.observe(panel);
  return { get moved() { return moved; }, fit };
}

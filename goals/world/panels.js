/* The icons in the upper left of a 3D world page (groundwater/, aquatic/) and their panel, #worldPanel (panels.css):
     goalsTabsIcon  three tabs: Episodes, the 3D worlds in order (episodes.js), Interaction, this page's own commands (the
                    MCP tools it registers, with controls to run them), and Goals, the goals to choose from
                    (../js/world-goals.js), as on the Project Goals page
     hotspotsIcon   the world's hotspots, in a list and on its floorplan. A click flies to one, and a double-click jumps there.
                    A pin's click also closes the panel, and a double-click anywhere on the floorplan jumps to the open place nearest it.
     assetsIcon     things to add to the world (assets.js), and what's been added. Each card's ⋮ menu reviews and refines it
                    (assets.refine, from added.js, on this computer with the talk circle), or deletes it (assets.drop)
   The ⤢ button left of the X grows a floorplan to fill the world's view (#fullscreen), and a second click makes that view fill
   the computer screen. A double-click, Esc, or a third click returns it to its place. Closing the panel, flying from a pin,
   or a scene's tour hiding it, leaves the screen filled with the scene. O opens the floorplan, OO fills the view with it and
   OOO the screen. The page's hash says map=open or map=full while it's open (and opens it so), with no history.
   One section is open at a time. The floorplan is the world's own file (floorplan.svg), with its viewBox in the world's
   meters (east across, south down), so a pin goes where its hotspot is.

   worldPanels({ fullscreen, world, title, flight, camera, hotspots, plan, assets, episodes, found }) returns { tool, show, hide, refresh, say, layer }
     world      the folder's name, which starts the names of its tools
     episodes   this world's story (cave, kelp...), for the Episodes tab. Another episode opens the world page at it
                (its folder's page, episodes.js), or, in the Goals plugin, window.GoalsEpisodes goes there: { list, here, go(story, from),
                site (the site's origin, for the Buzz CareCraft link), tour: { on, set(on) }, attach({ panels, flight, world }) }. Without it there's no Episodes tab.
     flight     flythru.js
     camera     () => [x, y, z, yaw]
     hotspots   hotspots.csv's, as loadHotspots() returns them
     plan       floorplan.svg's URL
     assets     assets.js's worldAssets(), or null
     found      found.js's list: what the world has placed that leads to another episode, listed and pinned as Found
   icons  the row of icons, for a world to add its own to (class "world-icon")
   tool(tool, label, lists) registers a page tool (localsite.js registerPageTool, for Claude's action tags and the browser's own
   agent through WebMCP) and lists it among the page's commands. */

import { frame } from "./frame.js";

const { sin, cos, abs, min, max, hypot, round } = Math;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
// An episode's name in the Episodes tab: its label (episodes.js), or its story's; and that with its world's title, where they differ
const epLabel = (e) => e.label || cap(e.story), epName = (e) => (epLabel(e) === e.title ? e.title : `${epLabel(e)}: ${e.title}`);
const svg = (d, box = 16) => `<svg viewBox="0 0 ${box} ${box}" aria-hidden="true">${d}</svg>`;
const ICONS = { // the first is project/goals/js/goals.js's TABS_ICON
  commands: svg('<rect x="1.5" y="2.5" width="13" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M1.5 6.5h13M6 2.5v4M10.5 2.5v4" fill="none" stroke="currentColor" stroke-width="1.4"/>'),
  hotspots: svg('<path d="M8 1.6a4.6 4.6 0 0 0-4.6 4.6C3.4 9.7 8 14.4 8 14.4s4.6-4.7 4.6-8.2A4.6 4.6 0 0 0 8 1.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8" cy="6.2" r="1.6" fill="currentColor"/>'),
  assets: svg('<path d="M8 1.5 14 4.6v6.8L8 14.5 2 11.4V4.6zM2 4.6l6 3.1 6-3.1M8 7.7v6.8" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>'),
};
const DOTS = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="3.2" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="8" cy="12.8" r="1.5"/></svg>';
const GROW = svg('<path d="M9.5 1.5h5v5M14.5 1.5 9.5 6.5M6.5 14.5h-5v-5M1.5 14.5l5-5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>');
const SHRINK = svg('<path d="M14.5 6.5h-5v-5M9.5 6.5l5-5M1.5 9.5h5v5M6.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>');
const CLOSE = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

const ALL_TABS = { episodes: "Episodes", interaction: "Interaction", goals: "Goals" }; // the first icon's panel

export function worldPanels({ fullscreen, world, title, flight, camera, hotspots, plan, assets, episodes, found = [] }) {
  const host = episodes ? window.GoalsEpisodes : null; // the Goals plugin, which has the episodes in it
  const TABS = Object.fromEntries(Object.entries(ALL_TABS).filter(([n]) => episodes || n !== "episodes"));
  const icons = document.createElement("div"), panel = document.createElement("div");
  // data-words-stay: the icons, and a panel opened from them, stay in view while Claude's words float over the world (voice-chat.js)
  icons.id = "worldIcons"; icons.dataset.wordsStay = ""; icons.setAttribute("role", "group"); icons.setAttribute("aria-label", title);
  const has = ["commands", "hotspots", assets && "assets"].filter(Boolean), IDS = { commands: "goalsTabsIcon", hotspots: "hotspotsIcon", assets: "assetsIcon" };
  const WORDS = { commands: episodes ? "episodes, interaction and goals" : "interaction and goals", hotspots: "the hotspots and floorplan", assets: "things to add" }, HEAD = { commands: episodes ? "Episodes, interaction and goals" : "Interaction and goals", hotspots: "Hotspots", assets: "Add to this world" };
  icons.innerHTML = has.map((n) => `<button type="button" id="${IDS[n]}" class="world-icon" data-section="${n}" aria-controls="worldPanel" aria-expanded="false">${ICONS[n]}</button>`).join("");
  panel.id = "worldPanel"; panel.className = "hideInPlayMode"; panel.dataset.wordsStay = ""; panel.hidden = true; panel.setAttribute("role", "region"); panel.setAttribute("aria-labelledby", "worldPanel-title");
  panel.innerHTML = `<header><h2 id="worldPanel-title"></h2><div class="goals-tabs"><div class="goals-tabs-list" role="tablist" aria-label="${episodes ? "Episodes, interaction" : "Interaction"} and goals">${Object.entries(TABS).map(([n, t]) => `<button type="button" role="tab" id="wp-tab-${n}" data-tab="${n}" aria-controls="wp-side">${t}</button>`).join("")}</div></div><button type="button" id="worldPanel-expand"></button><button type="button" id="worldPanel-close" title="Close" aria-label="Close">${CLOSE}</button></header>
    <div class="wp-body"><div class="wp-side" id="wp-side"></div><figure class="wp-plan" hidden></figure></div><p class="wp-say" role="status"></p>`;
  // The icons go in the upper left row that the talk circle's agents keep below (engine/js/talk-circle.js topLeft).
  let topLeft = fullscreen.querySelector(":scope > .talk-circle-topleft");
  if (!topLeft) { topLeft = fullscreen.appendChild(document.createElement("div")); topLeft.className = "talk-circle-topleft"; topLeft.dataset.wordsStay = ""; }
  topLeft.append(icons);
  fullscreen.append(panel);
  const $ = (s) => panel.querySelector(s), side = $(".wp-side"), figure = $(".wp-plan"), sayEl = $(".wp-say"), btn = (n) => icons.querySelector(`[data-section=${n}]`), tabs = [...panel.querySelectorAll("[role=tab]")];
  let open = "", timer = 0, sayT = 0, tab = Object.keys(TABS)[0], goals = null;
  const say = (t) => { sayEl.textContent = t; clearTimeout(sayT); sayT = setTimeout(() => { sayEl.textContent = ""; }, 6000); };
  const label = () => { for (const n of has) { const on = open === n, t = `${on ? "Hide" : "Show"} ${WORDS[n]}`, b = btn(n); b.title = t; b.setAttribute("aria-label", t); b.setAttribute("aria-expanded", String(on)); } };
  function show(n, t) { // t: which of its tabs, for commands
    if (!has.includes(n)) return;
    panel.classList.toggle("wp-play", document.documentElement.classList.contains("playMode")); // opened during a conversation: it stays in view
    if (TABS[t]) tab = t;
    open = n; panel.hidden = false; panel.dataset.section = n; $("h2").textContent = HEAD[n]; sayEl.textContent = ""; figure.hidden = n === "commands"; if (n === "commands") grow(0, true);
    if (n === "commands") { side.setAttribute("role", "tabpanel"); side.setAttribute("aria-labelledby", "wp-tab-" + tab); panel.dataset.tab = tab; } else { for (const a of ["role", "aria-labelledby"]) side.removeAttribute(a); delete panel.dataset.tab; }
    for (const b of tabs) { const on = b.dataset.tab === tab; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; }
    watch(); label(); draw(); place(); side.scrollTop = 0; mapHash();
    clearInterval(timer); timer = setInterval(track, 100); track();
  }
  function hide() { if (!open) return; grow(0, true); closeMenu(); const b = btn(open), focus = panel.contains(document.activeElement); open = ""; panel.hidden = true; mapHash(); panel.classList.remove("wp-play"); clearInterval(timer); label(); if (focus) b.focus(); }
  for (const n of has) btn(n).addEventListener("click", () => (open === n ? hide() : show(n)));
  $("#worldPanel-close").addEventListener("click", hide);
  for (const b of tabs) {
    b.addEventListener("click", () => { if (tab !== b.dataset.tab) show("commands", b.dataset.tab); });
    b.addEventListener("keydown", (e) => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; const to = tabs[(tabs.indexOf(b) + (e.key === "ArrowLeft" ? -1 : 1) + tabs.length) % tabs.length]; to.click(); to.focus(); e.preventDefault(); });
  }
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (pick && !pickBox.hidden) togglePick(false); else if (big) grow(0); else hide(); e.stopPropagation(); } });

  // ---- The floorplan's size: 0 in its place, 1 filling the world's view (#fullscreen), 2 that view filling the computer screen,
  // with the floorplan filling it. The view is what's made full screen, not the panel, so the screen stays the scene's when the
  // panel fades, as it does for a scene's tour (its cinematic mode) or a conversation. In a scene's frame (the Goals plugin's,
  // economy's), it's the page's #fullscreen that the frame is in.
  // A click goes to the next, and from the screen back to its place. A double-click returns it, so a first click waits to see.
  let big = 0, growT = 0, mapReady = false; // mapReady: once the hash has been read (below)
  const stage = (() => { let s = fullscreen; try { for (let w = window; w.frameElement; w = w.parent) s = w.frameElement.closest("#fullscreen") || w.frameElement; } catch { /* another site's page */ } return s; })();
  const sdoc = stage.ownerDocument, grower = $("#worldPanel-expand");
  const canFill = !!(stage.requestFullscreen || stage.webkitRequestFullscreen) && (sdoc.fullscreenEnabled ?? sdoc.webkitFullscreenEnabled ?? true);
  const filling = () => (sdoc.fullscreenElement || sdoc.webkitFullscreenElement) === stage;
  function grow(n, keep) { // keep: the screen stays filled, as when the panel closes or a pin flies there
    clearTimeout(growT);
    if (n === 2 && !canFill) n = 0;
    if (n === 1 && filling()) n = 2; // the view fills the screen already
    big = n; panel.classList.toggle("wp-big", n > 0);
    if (n === 2 && !filling()) { const r = (stage.requestFullscreen || stage.webkitRequestFullscreen).call(stage); r?.catch?.(() => { if (big === 2) grow(1); }); }
    if (n < 2 && !keep && filling()) (sdoc.exitFullscreen || sdoc.webkitExitFullscreen).call(sdoc);
    const t = n === 0 ? "Expand the floorplan" : n === 1 && canFill ? "Fill the screen with the floorplan. Double-click to reduce" : "Reduce the floorplan";
    grower.title = t; grower.setAttribute("aria-label", t); grower.setAttribute("aria-pressed", String(n > 0)); grower.innerHTML = n === 2 || (n === 1 && !canFill) ? SHRINK : GROW;
    requestAnimationFrame(() => { if (!open) return; place(); pins(); });
    mapHash();
  }
  grower.addEventListener("click", (e) => {
    clearTimeout(growT);
    if (e.detail > 1) return grow(0); // twice: back in its place
    const next = () => grow(big === 0 ? 1 : big === 1 ? 2 : 0);
    if (e.detail === 0 || big === 0) next(); else growT = setTimeout(next, 260); // the keyboard's, or the first, at once
  });
  for (const t of ["fullscreenchange", "webkitfullscreenchange"]) sdoc.addEventListener(t, () => { if (big === 2 && !filling()) grow(1); }); // Esc leaves the screen for the view
  const startMap = mapAsked(); // read before grow(0) sets the hash from the panel
  grow(0);

  // ---- The floorplan in the page's hash: map=open while it's open in its place, map=full while it fills the view or the
  // screen, and neither once it's closed. Each change replaces the hash, so Back doesn't step through them. A page loaded
  // with map=open opens it, and with map=full it fills the view (not the screen, which only a click or key can ask for).
  // open=map and open=full are read the same way. In a scene's frame, it's the page around it whose hash this is.
  function hashWin() { let w = window; try { while (w.parent !== w && w.parent.document) w = w.parent; } catch { /* another site's */ } return w; } // a srcdoc frame's origin reads "null", so it's tried
  function mapAsked() {
    const h = Object.fromEntries(hashWin().location.hash.slice(1).split("&").filter(Boolean).map((kv) => kv.split("=").map(decodeURIComponent)));
    return h.map === "full" || h.open === "full" ? "full" : h.map === "open" || h.open === "map" ? "open" : "";
  }
  function mapHash() {
    if (!mapReady) return;
    const v = open && open !== "commands" ? (big ? "full" : "open") : "", w = hashWin(), was = w.location.hash.slice(1).split("&").filter(Boolean);
    const alias = was.some((kv) => /^open=(map|full)$/.test(kv)), parts = was.filter((kv) => !/^map=/.test(kv) && !/^open=(map|full)$/.test(kv));
    if (v) parts.push("map=" + v);
    if (parts.join("&") === was.join("&")) return;
    const drop = [v ? "" : "map", alias ? "open" : ""].filter(Boolean).join(",");
    if (typeof w.goHashQuiet === "function") w.goHashQuiet(v ? { map: v } : {}, drop || undefined); // localsite.js: no history, and its priorHash knows
    else w.history.replaceState(w.history.state, "", w.location.pathname + w.location.search + (parts.length ? "#" + parts.join("&") : ""));
  }
  function askMap(v) { // from the hash
    if (v === "full") { if (open !== "hotspots" && open !== "assets") show("hotspots"); if (!big) grow(1); }
    else if (v === "open") { if (open !== "hotspots" && open !== "assets") show("hotspots"); if (big) grow(0); }
    else if (open && open !== "commands") hide();
  }
  setTimeout(() => { if (startMap) askMap(startMap); mapReady = true; mapHash(); }); // once the panel's made
  try { hashWin().addEventListener("hashchange", () => { const v = mapAsked(), now = open && open !== "commands" ? (big ? "full" : "open") : ""; if (v !== now) askMap(v); }); } catch { /* another site's */ }

  // ---- O: Overview, the map and plans. Once opens the floorplan (or closes it), twice fills the view with it, and a third time
  // fills the screen (the guides list O only)
  let oCount = 0, oLast = 0;
  addEventListener("keydown", (e) => {
    if (e.code !== "KeyO" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.target?.closest?.("input, select, textarea, [contenteditable]")) return;
    const now = performance.now(); oCount = now - oLast < 450 ? oCount + 1 : 1; oLast = now;
    const shown = open === "hotspots" || open === "assets";
    if (oCount === 1) { if (shown) hide(); else show("hotspots"); }
    else if (oCount === 2) { if (!shown) show("hotspots"); grow(1); }
    else if (oCount === 3) grow(2);
  });
  for (const el of [icons, panel]) for (const t of ["pointerdown", "wheel", "touchstart"]) el.addEventListener(t, (e) => e.stopPropagation(), { passive: true }); // not the world's
  label();
  // Beside the talk circle's icon when that's in the upper left too, and over the agents' column there
  let redraw = 0;
  const framed = frame(panel, { still: () => big > 0, handle: $("header"), key: () => (open === "commands" ? tab : open), least: () => (open === "commands" ? [260, 160] : [420, 200]), sized: () => { redraw ||= requestAnimationFrame(() => { redraw = 0; pins(); }); } });
  function place() { // above the voice widget's row, and above the fly-through's controls where they'd be over it
    if (big) return;
    if (framed.moved) return framed.fit(); // where it was dragged to
    const f = document.getElementById("flyThru")?.getBoundingClientRect(), b = fullscreen.getBoundingClientRect(), over = f?.width && f.left < panel.getBoundingClientRect().right + 8;
    panel.style.maxHeight = max(220, (over ? f.top - b.top - 8 : fullscreen.clientHeight - 62) - panel.offsetTop) + "px";
  }
  const sizes = new ResizeObserver(() => { if (open) { place(); pins(); } }); sizes.observe(fullscreen); sizes.observe(figure); let pad = null;
  const watch = () => { const f = document.getElementById("flyThru"); if (f && f !== pad) sizes.observe(pad = f); }; // its controls can be closed and opened

  // ---- Flying and jumping to hotspots
  function go(name) { if (flight.visit(name)) say(`Flying to ${name}`); else if (flight.jump(name)) say(`There's no way to fly there from here, so it jumped to ${name}`); else { say(`There's no way to ${name}`); return false; } return true; }
  function jump(name) { if (!flight.jump(name)) { say(`There's no way to ${name}`); return false; } say(`At ${name}`); return true; }
  function goes(el, name) { el.addEventListener("click", () => { if (!el.dragged) go(name); }); el.addEventListener("dblclick", () => jump(name)); }
  // A pin on the floorplan also closes the panel once it's going there, so the way is in view: after a click a little later,
  // so a double-click can still jump. When there's no way there, the panel stays open to say so.
  let closing = 0;
  const away = (ok, wait) => { clearTimeout(closing); if (ok) closing = setTimeout(hide, wait); };
  function goesAndCloses(el, name) { el.addEventListener("click", () => { if (!el.dragged) away(go(name), 300); }); el.addEventListener("dblclick", () => away(jump(name), 0)); }

  // ---- The list
  function draw() { ({ commands: tab === "goals" ? drawGoals : tab === "episodes" ? drawEpisodes : drawCommands, hotspots: drawList, assets: drawAssets })[open]?.(); if (open !== "commands") pins(); }
  const added = () => (assets ? assets.placed().filter((a) => a.on) : []);
  function drawList() {
    side.replaceChildren();
    const hint = document.createElement("p"); hint.className = "wp-hint"; hint.textContent = "Click to fly there, or double-click to jump."; side.append(hint);
    const groups = [["Fly to", hotspots.filter((h) => h.kind !== "through")], ["Fly through", hotspots.filter((h) => h.kind === "through")], ["Found", found], ["Added", added()]];
    for (const [name, list] of groups) {
      if (!list.length) continue;
      const h = document.createElement("h3"); h.textContent = name; const ul = document.createElement("ul"); ul.className = "wp-list"; side.append(h, ul);
      for (const s of list) { const li = document.createElement("li"), b = document.createElement("button"); b.type = "button"; b.dataset.spot = s.name; b.textContent = s.name; if (s.says) b.title = cap(s.says); goes(b, s.name); lights(b, s.name); li.append(b); ul.append(li); }
    }
  }
  // Pointing at a row lights its pin, and the other way round
  function lights(el, name) { for (const [t, on] of [["pointerenter", true], ["pointerleave", false], ["focus", true], ["blur", false]]) el.addEventListener(t, () => { for (const x of panel.querySelectorAll("[data-spot]")) if (x.dataset.spot === name) x.classList.toggle("lit", on); }); }

  // ---- The floorplan
  let chart = null, layer = null, eye = null, hint = null, box = [0, 0, 1, 1];
  const NS = "http://www.w3.org/2000/svg", el = (n, a = {}) => { const x = document.createElementNS(NS, n); for (const [k, v] of Object.entries(a)) x.setAttribute(k, v); return x; };
  fetch(plan, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(`${r.status} ${plan}`); return r.text(); }).then((t) => {
    chart = document.importNode(new DOMParser().parseFromString(t, "image/svg+xml").documentElement, true);
    if (chart.nodeName !== "svg") throw new Error("floorplan.svg isn't an SVG");
    box = chart.getAttribute("viewBox").split(/[\s,]+/).map(Number); chart.setAttribute("role", "group"); chart.setAttribute("aria-label", "Floorplan");
    layer = el("g", { class: "wp-pins" }); eye = el("g", { class: "wp-eye" }); eye.innerHTML = '<path d="M0 0 -13 -24 A27 27 0 0 1 13 -24z"/><circle r="4.5"/>';
    hint = el("g", { class: "wp-plan-hint" }); hint.innerHTML = '<text text-anchor="end">Double-click to jump.</text>';
    chart.append(layer, eye, hint); figure.append(chart); if (open) pins();
    // A double-click anywhere but a pin jumps to the open place nearest it, and closes the panel
    chart.addEventListener("dblclick", (e) => { if (e.target.closest?.(".wp-pin, .wp-hits")) return; const p = planAt(e); if (!p) return; if (flight.jumpTo(p[0], p[1])) { say("Jumped there"); away(true, 0); } else say("There's no way there"); });
  }).catch((e) => console.warn(world, e.message));
  const unit = () => box[2] / (chart.clientWidth || 400); // meters to a pixel of it
  const middle = (h) => h.pin || (h.at ? [h.at[0], h.at[2]] : [h.path[h.path.length >> 1][0], h.path[h.path.length >> 1][2]]);
  // The pins. Each short name goes to the side of its pin where it overlaps the least
  function pins() {
    if (!chart || figure.hidden || !figure.clientWidth) return;
    if (big) { const c = getComputedStyle(figure), w = figure.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), h = figure.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom); chart.style.width = max(120, min(w, h * box[2] / box[3])) + "px"; } // all of it in view, at its own shape
    else chart.style.width = "";
    const u = unit(), focus = document.activeElement?.closest?.(".wp-pin")?.dataset.spot; layer.replaceChildren();
    hint.setAttribute("transform", `translate(${box[0] + box[2] - 12 * u} ${box[1] + box[3] - 10 * u}) scale(${u})`);
    const all = [...(open === "assets" ? [] : [...hotspots, ...found].map((h) => ({ h, at: middle(h), short: h.short, kind: h.kind }))), ...added().map((h) => ({ h, at: [h.at[0], h.at[2]], short: h.short, kind: "asset" }))];
    for (const p of all) p.at = [max(box[0] + 8 * u, min(box[0] + box[2] - 8 * u, p.at[0])), max(box[1] + 8 * u, min(box[1] + box[3] - 8 * u, p.at[1]))]; // a pin on the edge, or past it (a view from outside), stays in view
    const taken = all.map((p) => [p.at[0] / u - 6, p.at[1] / u - 6, 12, 12]), L = box[0] / u, T = box[1] / u, R = L + box[2] / u, B = T + box[3] / u;
    // Each pin's click area, beneath every pin's dot and name so a later pin's never covers an earlier one's, and no wider than
    // half the way to the nearest pin, so close pins split the space between them
    const hits = el("g", { class: "wp-hits" }); layer.append(hits);
    const over = (a, b) => max(0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])) * max(0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]));
    for (const p of all) {
      const g = el("g", { class: "wp-pin " + p.kind, tabindex: 0, role: "button", transform: `translate(${p.at[0]} ${p.at[1]}) scale(${u})`, "aria-label": p.h.name }); g.dataset.spot = p.h.name; p.g = g;
      const near = min(...all.filter((q) => q !== p).map((q) => hypot(q.at[0] - p.at[0], q.at[1] - p.at[1]) / u)), hit = el("circle", { r: max(7, min(13, near / 2)).toFixed(1), transform: `translate(${p.at[0]} ${p.at[1]}) scale(${u})` });
      hit.classList.add("hit");
      if (p.kind === "asset") { hit.removeAttribute("transform"); g.append(hit); } // in its pin, which can be dragged or move by itself
      else { hit.dataset.hit = p.h.name; goesAndCloses(hit, p.h.name); lights(hit, p.h.name); hits.append(hit); }
      g.insertAdjacentHTML("beforeend", `<title>${esc(p.h.name)}</title>${p.kind === "through" ? '<path class="dot" d="M0-6.4 6.4 0 0 6.4-6.4 0z"/>' : '<circle class="dot" r="5"/>'}<text>${esc(p.short)}</text>`);
      goesAndCloses(g, p.h.name); lights(g, p.h.name); g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); away(e.shiftKey ? jump(p.h.name) : go(p.h.name), 0); } });
      if (p.kind === "asset") drags(g, p.h);
      layer.append(g);
      if (p.kind === "asset") { g.dataset.key = p.h.key; }
    }
    for (const p of all) {
      const t = p.g.querySelector("text"), w = t.getComputedTextLength?.() || p.short.length * 6, x = p.at[0] / u, y = p.at[1] / u; let best = null, least = 1e9;
      for (const [dx, dy, a] of [[9, 4, 0], [-9, 4, 1], [0, -10, .5], [0, 18, .5], [8, -7, 0], [8, 15, 0], [-8, -7, 1], [-8, 15, 1]]) {
        const r = [x + dx - w * a - 1, y + dy - 10, w + 2, 13]; let c = 0; for (const q of taken) c += over(r, q);
        c += (max(0, L + 3 - r[0]) + max(0, r[0] + r[2] - R + 3)) * 30 + (max(0, T + 3 - r[1]) + max(0, r[1] + r[3] - B + 3)) * 30;
        if (c < least - .5) { least = c; best = [dx, dy, a, r]; }
      }
      taken.push(best[3]); t.setAttribute("x", best[0]); t.setAttribute("y", best[1]); t.setAttribute("text-anchor", ["start", "middle", "end"][best[2] * 2]);
      if (p.h.name === focus) p.g.focus();
    }
    track();
  }
  const planAt = (e) => { const r = chart.getBoundingClientRect(), u = box[2] / r.width; return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom ? null : [box[0] + (e.clientX - r.left) * u, box[1] + (e.clientY - r.top) * u]; };
  function drags(g, a) { // an added thing's pin, moved to another place
    let from = null; g.dragged = false;
    g.addEventListener("pointerdown", (e) => { from = [e.clientX, e.clientY]; g.dragged = false; g.setPointerCapture(e.pointerId); });
    g.addEventListener("pointermove", (e) => { if (!from || hypot(e.clientX - from[0], e.clientY - from[1]) < 5 && !g.dragged) return; g.dragged = true; const p = planAt(e); if (p) g.setAttribute("transform", `translate(${p[0]} ${p[1]}) scale(${unit()})`); });
    const end = (e) => { if (!from) return; from = null; if (!g.dragged) return; const p = e.type === "pointerup" && planAt(e); if (!p || !assets.move(a.key, p[0], p[1])) { if (p) say(`There's no room for ${a.name} there`); pins(); } else draw(); setTimeout(() => { g.dragged = false; }); };
    g.addEventListener("pointerup", end); g.addEventListener("pointercancel", end);
  }
  function track() { // where the camera is, where it's flying to, and where things that move are
    if (!open || open === "commands") return;
    const now = flight.on && flight.hotspot?.name;
    for (const x of panel.querySelectorAll("[data-spot]")) x.classList.toggle("now", x.dataset.spot === now);
    if (!chart) return;
    const [x, , z, yaw] = camera(), u = unit();
    eye.setAttribute("transform", `translate(${x.toFixed(2)} ${z.toFixed(2)}) rotate(${(yaw * 57.2958).toFixed(1)}) scale(${u.toFixed(4)})`);
    for (const g of layer.querySelectorAll("[data-key]")) { const a = !g.dragged && assets.find(g.dataset.key); if (a?.moves) g.setAttribute("transform", `translate(${a.at[0].toFixed(2)} ${a.at[2].toFixed(2)}) scale(${u})`); }
  }

  // ---- Things to add
  let pick = null, pickBox = null, sure = 0, menu = null; // menu: a card's ⋮ menu, { el, card, dots }
  function drawAssets() {
    const was = pickBox && !pickBox.hidden; closeMenu(); side.replaceChildren(); sure = 0;
    const hint = document.createElement("p"); hint.className = "wp-hint"; hint.textContent = "Add puts it in view. Or drag one onto the floorplan, and drag its pin to move it."; side.append(hint);
    const cards = document.createElement("div"); cards.className = "wp-cards"; side.append(cards);
    for (const k of assets.kinds) {
      const c = document.createElement("div"), n = assets.placed().filter((a) => a.id === k.id).length, says = cap(k.says || k.name); c.className = "wp-card"; c.dataset.id = k.id;
      c.innerHTML = `<button type="button" class="wp-dots" aria-haspopup="menu" aria-expanded="false" aria-label="More for the ${esc(k.name.toLowerCase())}" title="Review, refine or delete">${DOTS}</button><div class="wp-art" title="${esc(says)}">${assets.drawing(k.id)}</div><b title="${esc(says)}">${esc(k.name)}</b><span>${n ? n + " added" : ""}</span><button type="button" class="wp-add" ${n >= k.max ? "disabled" : ""}>Add</button>`;
      c.querySelector(".wp-add").addEventListener("click", () => { const a = assets.add(k.id); say(a ? `${a.name} added` : `There's no room for a ${k.name.toLowerCase()} in view. Turn or move, or drag it onto the floorplan`); draw(); });
      c.querySelector(".wp-dots").addEventListener("click", (e) => { if (menu?.card === c) closeMenu(); else openMenu(c, k, e.detail === 0); });
      dragCard(c, k); cards.append(c);
    }
    if (assets.gone?.length) { // deleted from the list, which can come back
      const b = document.createElement("button"); b.type = "button"; b.className = "wp-back"; b.title = assets.gone.map((k) => k.name).join(", ");
      b.textContent = `Bring back ${assets.gone.length === 1 ? "the deleted " + assets.gone[0].name.toLowerCase() : assets.gone.length + " deleted"}`;
      b.addEventListener("click", () => { const back = assets.restore(); say(`${back.map((k) => k.name).join(", ")} ${back.length === 1 ? "is" : "are"} back`); draw(); });
      side.append(b);
    }
    const list = assets.placed(), off = list.filter((a) => !a.on);
    pick = document.createElement("div"); pick.className = "wp-pick";
    pick.innerHTML = `<button type="button" class="wp-select" aria-expanded="false" aria-controls="wp-checks" ${list.length ? "" : "disabled"}>${list.length ? `${list.length - off.length} of ${list.length} added ${list.length > 1 ? "assets" : "asset"} shown` : "Nothing added yet"}</button><div id="wp-checks" role="group" aria-label="Added assets" hidden></div>`;
    side.append(pick); pickBox = pick.querySelector("#wp-checks");
    pick.querySelector(".wp-select").addEventListener("click", () => togglePick(pickBox.hidden));
    for (const a of list) {
      const row = document.createElement("div"); row.className = "wp-check"; row.dataset.spot = a.name;
      row.innerHTML = `<input type="checkbox" id="wp-${a.key}" ${a.on ? "checked" : ""} aria-label="Show ${esc(a.name)}"><button type="button" title="Fly to it, or double-click to jump" ${a.on ? "" : "disabled"}>${esc(a.name)}</button>`;
      row.firstChild.addEventListener("change", (e) => { assets.set(a.key, e.target.checked); draw(); pickBox.querySelector(`#wp-${a.key}`)?.focus(); });
      goes(row.lastChild, a.name); lights(row, a.name); pickBox.append(row);
    }
    const foot = document.createElement("div"); foot.className = "wp-foot"; pickBox.append(foot);
    foot.innerHTML = `<button type="button" ${off.length ? "" : "disabled"} title="Removes the unchecked ones for good">Remove${off.length ? " " + off.length : ""}</button><button type="button">Remove all</button>`;
    foot.firstChild.addEventListener("click", () => { assets.removeUnchecked(); draw(); });
    foot.lastChild.addEventListener("click", (e) => { if (!sure) { sure = 1; e.target.textContent = `Remove all ${list.length}?`; e.target.classList.add("sure"); setTimeout(() => { if (sure && e.target.isConnected) { sure = 0; e.target.textContent = "Remove all"; e.target.classList.remove("sure"); } }, 4000); return; } assets.removeAll(); draw(); });
    if (was && list.length) togglePick(true);
  }
  // ---- A card's ⋮ menu: review and refine it, with notes or without, or delete it
  function closeMenu(focus) {
    if (!menu) return; const { el, dots } = menu; menu = null; el.remove(); dots.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside, true); side.removeEventListener("scroll", scrolled); if (focus) dots.focus();
  }
  const scrolled = () => closeMenu();
  function outside(e) { if (menu && !menu.el.contains(e.target) && !menu.dots.contains(e.target)) closeMenu(); }
  function refinable(k) { // why it can't be refined now, or ""
    const lower = k.name.toLowerCase();
    if (!k.shape) return `The ${lower} is one of the world's own models, which can't be refined`;
    if (!assets.refine) return assets.refineSet ? "Refining was set up on this page, then removed. Reload it" : `Refining wasn't set up on this page: ${assets.refineError || "its world never asked for it"}`;
    if (!assets.refine.ok()) return assets.refine.why?.() || "Refining needs the talk circle, through its local bridge";
    if (assets.refine.busy?.()) return "Something is being looked over now. Its card can stop it";
    return "";
  }
  function openMenu(card, k, keys) {
    closeMenu();
    const dots = card.querySelector(".wp-dots"), lower = k.name.toLowerCase(), why = refinable(k), n = assets.placed().filter((a) => a.id === k.id).length;
    const el = document.createElement("div"); el.className = "wp-menu"; el.setAttribute("role", "menu"); el.setAttribute("aria-label", k.name); el.id = "wp-menu";
    el.innerHTML = `<button type="button" role="menuitem" data-do="refine" ${why ? "disabled" : ""} title="A critic looks at its picture and a designer revises it, up to three rounds, on a card">Review and refine</button>
<button type="button" role="menuitem" data-do="notes" ${why ? "disabled" : ""} title="Say what to change first">Refine with notes…</button>${why ? `<p class="wp-why">${esc(why)}</p>` : ""}
<hr><button type="button" role="menuitem" data-do="delete" class="wp-delete" title="${n ? `Also removes the ${n} added` : `Takes it off this list`}">Delete</button>`;
    panel.append(el); dots.setAttribute("aria-expanded", "true"); dots.setAttribute("aria-controls", el.id); // in the panel, so the cards' scrolling doesn't clip it
    menu = { el, card, dots }; place();
    document.addEventListener("pointerdown", outside, true); side.addEventListener("scroll", scrolled, { passive: true });
    function place() { // below the ⋮, its right edge at the ⋮'s, or above it where there's no room below
      const p = panel.getBoundingClientRect(), b = dots.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, x0 = p.left + panel.clientLeft, y0 = p.top + panel.clientTop;
      let y = b.bottom - y0 + 4; if (y + h > panel.clientHeight - 6) y = max(6, b.top - y0 - h - 4);
      el.style.left = max(6, min(b.right - x0 - w, panel.clientWidth - w - 6)) + "px"; el.style.top = y + "px";
    }
    const items = () => [...el.querySelectorAll("[role=menuitem]:enabled")];
    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { closeMenu(true); e.stopPropagation(); e.preventDefault(); return; }
      if (e.target.closest("form")) return;
      const l = items(), i = l.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: l.length - 1 }[e.key];
      if (to != null) { l[(to + l.length) % l.length]?.focus(); e.preventDefault(); }
    });
    el.addEventListener("focusout", (e) => { if (menu?.el === el && !el.contains(e.relatedTarget) && e.relatedTarget !== dots && e.relatedTarget) closeMenu(); });
    const refine = (notes) => { try { assets.refine(k.id, notes); closeMenu(); hide(); } catch (e) { say(e.message); draw(); } };
    el.querySelector("[data-do=refine]").addEventListener("click", () => refine(""));
    el.querySelector("[data-do=notes]").addEventListener("click", (e) => {
      const f = document.createElement("form"); f.className = "wp-notes";
      f.innerHTML = `<label for="wp-notes-text">What to change in the ${esc(lower)}</label><textarea id="wp-notes-text" rows="3" maxlength="600" placeholder="Such as: a longer tail, and brighter scales"></textarea><div><button type="submit">Refine</button><button type="button">Cancel</button></div>`;
      e.currentTarget.replaceWith(f); el.querySelector("[data-do=refine]")?.remove(); el.querySelector(".wp-why")?.remove(); place();
      const t = f.querySelector("textarea"); t.focus();
      t.addEventListener("keydown", (k2) => { if (k2.key === "Enter" && !k2.shiftKey) { k2.preventDefault(); f.requestSubmit(); } });
      f.addEventListener("submit", (s2) => { s2.preventDefault(); if (!t.value.trim()) { t.focus(); return; } refine(t.value.trim()); });
      f.querySelector("[type=button]").addEventListener("click", () => closeMenu(true));
    });
    let sure2 = 0; const del = el.querySelector("[data-do=delete]");
    del.addEventListener("click", () => {
      if (!sure2) { sure2 = setTimeout(() => { sure2 = 0; if (del.isConnected) { del.textContent = "Delete"; del.classList.remove("sure"); } }, 4000); del.textContent = `Delete the ${lower}?`; del.classList.add("sure"); return; }
      clearTimeout(sure2); closeMenu(); const r = assets.drop(k.id); if (!r) return;
      say(`The ${lower} was deleted` + (n ? `, with the ${n} added` : "") + (r.back ? ". Bring it back below the cards" : ""));
      draw(); side.querySelector(".wp-dots")?.focus();
    });
    if (keys) items()[0]?.focus(); // opened from the keyboard
  }
  function togglePick(on) { pickBox.hidden = !on; const b = pick.querySelector(".wp-select"); b.setAttribute("aria-expanded", String(on)); if (!on && pickBox.contains(document.activeElement)) b.focus(); if (on) pick.scrollIntoView({ block: "nearest" }); }
  function dragCard(card, k) {
    let from = null, ghost = null;
    const art = card.querySelector(".wp-art");
    art.addEventListener("pointerdown", (e) => { if (assets.placed().filter((a) => a.id === k.id).length >= k.max) return; from = [e.clientX, e.clientY]; art.setPointerCapture(e.pointerId); e.preventDefault(); });
    art.addEventListener("pointermove", (e) => { if (!from) return; if (!ghost && hypot(e.clientX - from[0], e.clientY - from[1]) > 6) { ghost = document.createElement("div"); ghost.className = "wp-ghost"; ghost.innerHTML = art.innerHTML; panel.append(ghost); } if (ghost) { ghost.style.left = e.clientX + "px"; ghost.style.top = e.clientY + "px"; } });
    const end = (e) => { if (!from) return; from = null; if (!ghost) return; ghost.remove(); ghost = null; const p = e.type === "pointerup" && chart && planAt(e); if (!p) return; const a = assets.add(k.id, p); say(a ? `${a.name} added` : `There's no room for a ${k.name.toLowerCase()} there`); draw(); };
    art.addEventListener("pointerup", end); art.addEventListener("pointercancel", end);
  }

  // ---- The goals, made when they're first shown. All of them to start with, and none of it in the page's hash
  function drawGoals() {
    if (!goals) { goals = document.createElement("section"); import("../js/world-goals.js").then((m) => m.worldGoals(goals, { display: "grid" })).catch((e) => { console.warn(world, e.message); goals.textContent = "The goals couldn't be loaded."; }); }
    if (side.firstChild !== goals) side.replaceChildren(goals);
  }

  // ---- The episodes: each a card with its goal's icon and color, and the tour of them all
  let shows = null; // the episodes, from the plugin or episodes.js
  const icons_ = new Map(); // the goals' SVGs, inlined so they take the card's color
  async function drawEpisodes() {
    if (!shows) {
      side.replaceChildren(Object.assign(document.createElement("p"), { className: "wp-hint", textContent: "Loading the episodes…" }));
      try { shows = host?.list || await import("./episodes.js").then((m) => m.loadEpisodes()); } catch (e) { console.warn(world, e.message); side.firstChild.textContent = "The episodes couldn't be loaded."; return; }
      if (!(open === "commands" && tab === "episodes")) return;
    }
    const here = host?.here || episodes, tour = host?.tour;
    side.replaceChildren();
    const hint = document.createElement("p"); hint.className = "wp-hint"; hint.textContent = "Each episode is a world for one of the goals. Pick one to go there."; side.append(hint);
    const ol = document.createElement("ol"); ol.className = "wp-episodes"; side.append(ol);
    shows.forEach((e, i) => {
      const li = document.createElement("li"), b = document.createElement("button"), on = e.story === here;
      b.type = "button"; b.className = "wp-episode"; b.dataset.story = e.story; b.style.setProperty("--goal-color", e.color);
      b.innerHTML = `<span class="wp-ep-num">${i + 1}</span><span class="wp-ep-icon" aria-hidden="true"></span><span class="wp-ep-text"><b>${esc(epLabel(e))}</b><span>${esc(e.line || `Goal ${e.goal} · ${e.name}`)}</span></span>${on ? '<span class="wp-ep-here">You\'re here</span>' : ""}`;
      if (on) b.setAttribute("aria-current", "true");
      b.title = on ? `You're in ${epName(e)}` : `Go to ${epName(e)}`; // its name in this list first, its world's title here
      b.addEventListener("click", () => { if (on) say(`You're in ${e.title}`); else goEpisode(e.story, b); });
      const art = b.querySelector(".wp-ep-icon");
      if (icons_.has(e.icon)) art.innerHTML = icons_.get(e.icon);
      else fetch(e.icon).then((r) => (r.ok ? r.text() : "")).then((t) => { icons_.set(e.icon, t); art.innerHTML = t; }).catch(() => {});
      li.append(b); ol.append(li);
    });
    const sw = document.createElement("label"); sw.className = "wp-ep-tour";
    sw.innerHTML = `<input type="checkbox" role="switch"> Tour all episodes`;
    const box = sw.firstChild; box.checked = !!tour?.on;
    box.addEventListener("change", () => {
      if (tour) { tour.set(box.checked); return; }
      if (box.checked) import("./episodes.js").then((m) => { location.href = m.tourUrl(here); }); // the world page tours them
    });
    // and Buzz CareCraft (WorldSeasons Spring, the episodes in its garden), on the right: on the site, or the plugin's site
    const care = document.createElement("a"); care.className = "wp-ep-care"; care.textContent = "Buzz CareCraft";
    care.href = new URL(host?.site ? "/buzz/worldseasons/spring/" : "../../../buzz/worldseasons/spring/", host?.site || import.meta.url).href;
    let top0 = null; try { top0 = top.location.origin; } catch {} // the page the scene's in, where that's the site's (a frame of another site's can't read it)
    if (new URL(care.href).origin === top0) care.target = "_top"; else { care.target = "_blank"; care.rel = "noopener"; }
    const foot = document.createElement("div"); foot.className = "wp-ep-foot"; foot.append(sw, care);
    side.append(foot);
  }
  function goEpisode(story, from) { if (host?.go) host.go(story, from); else import("./episodes.js").then((m) => { location.href = m.storyUrl(story); }); }

  // ---- This page's commands
  const tools = new Map();
  function tool(t, label, lists = {}) { // lists: what to suggest for a text field, as functions by its name
    window.registerPageTool?.(t);
    tools.set(t.name, { t, lists, label: label || cap(t.name.replace(world + "_", "").replace(/_/g, " ")) });
    if (open === "commands" && tab === "interaction") drawCommands();
  }
  function drawCommands() {
    side.replaceChildren();
    const hint = document.createElement("p"); hint.className = "wp-hint"; hint.textContent = "Claude can run these too: ask by voice, or from a browser agent that reads the page's MCP tools."; side.append(hint);
    for (const { t, label, lists } of tools.values()) {
      const box = document.createElement("article"); box.className = "wp-command";
      box.innerHTML = `<h3>${esc(label)} <code>${esc(t.name)}</code></h3><div class="wp-run"></div><p class="wp-out" role="status"></p><details><summary>About</summary><p>${esc(t.description)}</p></details>`;
      const out = box.querySelector(".wp-out"), run_ = box.querySelector(".wp-run");
      const run = async (input) => { try { out.classList.remove("bad"); const r = await t.execute(input); out.textContent = typeof r === "string" ? r : JSON.stringify(r); } catch (e) { out.classList.add("bad"); out.textContent = e.message; } };
      controls(run_, t.inputSchema || {}, run, lists); side.append(box);
    }
  }
  // Controls from a tool's inputSchema. A single choice, number or switch runs as it's changed
  function controls(into, schema, run, lists) {
    const props = Object.entries(schema.properties || {}), need = schema.required || [], button = (text, go) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.addEventListener("click", go); return b; };
    if (props.length === 1) {
      const [k, p] = props[0];
      if (p.enum && p.enum.length <= 12) { for (const x of p.enum) into.append(button(cap(String(x).replace(/-/g, " ")), () => run({ [k]: x }))); return; }
      if (p.type === "boolean") { into.append(button("On", () => run({ [k]: true })), button("Off", () => run({ [k]: false }))); return; }
      if (p.type === "number" && p.minimum != null && p.maximum != null) {
        const r = document.createElement("input"), o = document.createElement("output"); Object.assign(r, { type: "range", min: p.minimum, max: p.maximum, step: p.maximum - p.minimum > 20 ? 1 : .1 }); r.setAttribute("aria-label", k); r.value = p.default ?? (p.minimum + p.maximum) / 2; o.textContent = r.value;
        r.addEventListener("input", () => { o.textContent = r.value; run({ [k]: Number(r.value) }); }); into.append(r, o); return;
      }
    }
    const fields = props.map(([k, p]) => {
      const l = document.createElement("label"); l.append(cap(k.replace(/_/g, " ")) + " "); let f;
      const choices = lists[k]?.() || p.enum || (p.type === "boolean" ? ["On", "Off"] : null);
      if (choices) { f = document.createElement("select"); f.innerHTML = (need.includes(k) ? "" : "<option></option>") + choices.map((x) => `<option>${esc(x)}</option>`).join(""); }
      else { f = document.createElement("input"); f.type = p.type === "number" ? "number" : "text"; if (p.type === "number") { f.min = p.minimum ?? ""; f.max = p.maximum ?? ""; f.step = "any"; } }
      l.append(f); into.append(l); return [k, p, f];
    });
    into.append(button("Run", () => { const input = {}; for (const [k, p, f] of fields) { if (f.value !== "") input[k] = p.type === "number" ? Number(f.value) : p.type === "boolean" ? f.value === "On" : f.value; } run(input); }));
  }
  const api = { icons, layer: fullscreen, tool, show, hide, say, refresh() { if (open) draw(); }, get open() { return open; }, get tab() { return open === "commands" ? tab : ""; } };
  host?.attach?.({ panels: api, flight, world });
  return api;
}

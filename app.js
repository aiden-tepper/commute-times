/* Drive-time map. All together is the longest of everyone's drives, each person at their own departure.

The page opens only with a share link (#k=<key>). The key stays in the URL fragment,
which browsers never send to a server. Without a valid key there is nothing to show. */

const STOPS = [
  [0.00, [0, 0, 4]],
  [0.13, [28, 16, 68]],
  [0.28, [79, 18, 123]],
  [0.42, [140, 41, 96]],
  [0.55, [196, 58, 51]],
  [0.68, [237, 105, 37]],
  [0.80, [251, 155, 6]],
  [0.90, [247, 209, 61]],
  [1.00, [252, 255, 164]],
];

const HEAT_ALPHA = 148;
const FIELD_WIDTH = 720;
const LUT_SIZE = 1024;

const root = document.documentElement;
const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const reduced = () => reducedQuery.matches;
const SPRING = getComputedStyle(root).getPropertyValue("--spring").trim() || "cubic-bezier(.3,1.3,.4,1)";

const state = {
  who: "aiden",
  mode: "to_work",
  index: {},
  tap: null,
  placeLabel: "",
};

let data = null;
let map = null;
let heat = null;
let pin = null;
let grid = new Map();
let searchTimer = 0;
let searchAbort = null;
const areaRing = [];
const geocoder = getGeocoder("photon");
const rolls = {};

const $ = (id) => document.getElementById(id);
const whoBar = $("who");
const modeBar = $("mode");
const sliderBox = $("sliders");
const sheet = $("sheet");
const about = $("about");
const dock = $("dock");
const dockHead = $("dock-head");
const dockWrap = $("dock-wrap");
const dockBody = $("dock-body");
const searchForm = $("search");
const searchInput = $("search-input");
const searchOpen = $("search-open");
const suggestions = $("suggestions");
const searchNote = $("search-note");

/* ---------- Unlock ---------- */

function keyFromHash() {
  const match = /(?:^#|&)k=([A-Za-z0-9_-]{43})(?:&|$)/.exec(location.hash);
  return match ? match[1] : null;
}

function b64decode(text) {
  const raw = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function loadPrivate(keyText) {
  if (!(window.crypto && crypto.subtle)) throw new Error("This browser cannot open the map.");
  const response = await fetch("data/commute-tt.enc", { cache: "no-cache" });
  if (!response.ok) throw new Error("The map could not be loaded. Try again in a moment.");
  const box = await response.json();
  let plain;
  try {
    const key = await crypto.subtle.importKey("raw", b64decode(keyText), "AES-GCM", false, ["decrypt"]);
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64decode(box.iv) }, key, b64decode(box.ct));
  } catch (error) {
    const wrong = new Error("That link did not open the map.");
    wrong.wrongKey = true;
    throw wrong;
  }
  return JSON.parse(new TextDecoder().decode(plain));
}

function showLocked(note) {
  document.body.classList.remove("is-loading");
  document.body.classList.add("locked");
  $("locked").hidden = false;
  if (note) {
    $("locked-note").textContent = note;
    $("locked-note").hidden = false;
  }
}

window.addEventListener("hashchange", () => location.reload());

(function unlock() {
  const keyText = keyFromHash();
  if (!keyText) {
    showLocked(/(?:^#|&)k=/.test(location.hash) ? "That link did not open the map." : "");
    return;
  }
  loadPrivate(keyText)
    .then((payload) => {
      if (payload.together !== "longer") throw new Error("This page only draws the longer commute.");
      data = payload;
      boot();
    })
    .catch((error) => showLocked(error.message));
})();

/* ---------- Motion helpers ---------- */

function springValue(t, damping = 0.78, freq = 2.1) {
  // Damped spring from 0 to 1. t is seconds.
  const w = 2 * Math.PI * freq;
  const wd = w * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-damping * w * t) * (Math.cos(wd * t) + (damping * w / wd) * Math.sin(wd * t));
}

function makeRoll(initial) {
  const el = document.createElement("span");
  el.className = "roll";
  let current = [];
  function set(text, direction = 1, animate = true) {
    const chars = Array.from(text);
    const old = current;
    el.replaceChildren();
    const nodes = chars.map((char, i) => {
      const node = document.createElement("span");
      node.className = "ch";
      node.textContent = char;
      el.append(node);
      return node;
    });
    current = chars;
    if (!animate || reduced() || !old.length) return;
    nodes.forEach((node, i) => {
      const before = old[old.length - (chars.length - i)];
      if (before === char(node)) return;
      node.animate(
        [
          { transform: "translateY(" + direction * 60 + "%)", opacity: 0, filter: "blur(3px)" },
          { transform: "translateY(0)", opacity: 1, filter: "blur(0)" },
        ],
        { duration: 520, easing: SPRING }
      );
    });
  }
  function char(node) { return node.textContent; }
  set(initial, 1, false);
  return { el, set };
}

/* ---------- Boot ---------- */

function boot() {
  for (const person of data.commuters) {
    state.index[person.id] = {
      to_work: preferred(person.slots.to_work, "08:30"),
      from_work: preferred(person.slots.from_work, "18:00"),
    };
  }
  $("badge-text").textContent = data.source_label || "Typical weekday traffic (TomTom)";
  $("badge").hidden = false;
  legendRolls.min = makeRoll(fmtMin(viewScale(state.who).min_minutes) + " min");
  legendRolls.max = makeRoll(fmtMin(viewScale(state.who).max_minutes) + " min");
  $("leg-min").replaceChildren(legendRolls.min.el);
  $("leg-max").replaceChildren(legendRolls.max.el);
  buildLegendTicks();
  legendShown = { min: viewScale(state.who).min_minutes, max: viewScale(state.who).max_minutes };
  updateLegendLabel();
  for (const point of data.area) areaRing.push(point);
  grid = new Map(data.cells.map((cell) => [cell.row + "," + cell.col, cell]));
  buildLattice();
  buildWho();
  renderSliders();
  fillAbout();
  buildMap();
  watchSegments();
  watchPanels();
  initDock();
  initDismiss(sheet, $("sheet-head"), closeSheet);
  initDismiss(about, about.querySelector(".sheet-head"), closeAbout);
  buildBest();
  initDismiss(best, $("best-head"), closeBest);
  bestOpen.addEventListener("click", () => (best.classList.contains("open") ? closeBest() : openBest()));
  $("best-close").addEventListener("click", closeBest);
  document.body.classList.remove("is-loading");
  document.body.classList.add("ready");
  window.__commute = { data, map, state, geocoder };
  requestField(0);
}

function preferred(slots, want) {
  const found = slots.indexOf(want);
  return found >= 0 ? found : 0;
}

/* ---------- People, trips, sliders ---------- */

function shownPeople() {
  return state.who === "together"
    ? data.commuters
    : data.commuters.filter((person) => person.id === state.who);
}

function lead(mode) {
  return mode === "to_work" ? "Leaving for work at " : "Leaving work at ";
}

function buildWho() {
  for (const old of whoBar.querySelectorAll("button")) old.remove();
  for (const person of data.commuters) whoBar.append(whoButton(person.name, person.id));
  whoBar.append(whoButton("All together", "together"));
}

function whoButton(label, id) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.dataset.who = id;
  button.setAttribute("aria-pressed", id === state.who ? "true" : "false");
  button.addEventListener("click", () => {
    if (state.who === id) return;
    state.who = id;
    for (const item of whoBar.querySelectorAll("button")) {
      item.setAttribute("aria-pressed", item === button ? "true" : "false");
    }
    placeThumb(whoBar, true);
    changeSliders();
    updateLegend(650);
    requestField(650);
    updateRouteVisibility();
    if (routeLayers.size && state.tap && sheet.classList.contains("open")) fitRoutes(state.tap);
  });
  return button;
}

modeBar.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-mode]");
  if (!button || state.mode === button.dataset.mode) return;
  state.mode = button.dataset.mode;
  for (const item of modeBar.querySelectorAll("button")) {
    item.setAttribute("aria-pressed", item === button ? "true" : "false");
  }
  placeThumb(modeBar, true);
  resizeDockBody(renderSliders);
  requestField(650);
  if (state.tap && sheet.classList.contains("open")) scheduleRoutes();
});

function changeSliders() {
  resizeDockBody(renderSliders);
}

function renderSliders() {
  sliderBox.replaceChildren();
  const summary = $("dock-summary");
  summary.replaceChildren();
  const together = state.who === "together";
  for (const person of shownPeople()) {
    const slots = person.slots[state.mode];
    const index = Math.min(Math.max(state.index[person.id][state.mode], 0), slots.length - 1);
    state.index[person.id][state.mode] = index;
    const clock = formatTime(slots[index]);

    const line = document.createElement("span");
    line.className = "line";
    const summaryRoll = makeRoll(clock);
    if (together) line.append(textEl("span", "who", person.name));
    line.append(textEl("span", "txt", lead(state.mode)), summaryRoll.el);
    summary.append(line);

    const row = document.createElement("label");
    row.className = "slider";
    const caption = document.createElement("span");
    caption.className = "cap";
    const captionRoll = makeRoll(clock);
    if (together) caption.append(textEl("span", "who", person.name));
    caption.append(textEl("span", "txt", lead(state.mode)), captionRoll.el);
    const input = document.createElement("input");
    input.type = "range";
    input.min = "0";
    input.max = String(slots.length - 1);
    input.step = "1";
    input.value = String(index);
    const label = () => (together ? person.name + ", " : "") + lead(state.mode) + formatTime(slots[Number(input.value)]);
    input.setAttribute("aria-label", label());
    const fill = () => {
      const fraction = slots.length > 1 ? Number(input.value) / (slots.length - 1) : 0;
      input.style.setProperty("--p", "calc(" + fraction + " * (100% - 32px) + 16px)");
    };
    fill();
    input.addEventListener("input", () => {
      const next = Number(input.value);
      const previous = state.index[person.id][state.mode];
      if (next === previous) return;
      state.index[person.id][state.mode] = next;
      const text = formatTime(slots[next]);
      const direction = next > previous ? 1 : -1;
      summaryRoll.set(text, direction);
      captionRoll.set(text, direction);
      input.setAttribute("aria-valuetext", label());
      input.setAttribute("aria-label", label());
      fill();
      requestField(240);
    });
    row.append(caption, input);
    sliderBox.append(row);
  }
}

/* Keep the sheet's height changes soft when the number of sliders changes. */
function resizeDockBody(mutate) {
  const settled = dockSpring.open > 0.99 && !dockSpring.raf;
  if (!settled) {
    mutate();
    measureDock();
    return;
  }
  const before = dockWrap.offsetHeight;
  mutate();
  measureDock();
  if (reduced() || Math.abs(before - bodyHeight) < 2) return;
  dockWrap.animate([{ height: before + "px" }, { height: bodyHeight + "px" }], { duration: 700, easing: SPRING });
}

/* ---------- Segmented controls ---------- */

function placeThumb(seg, animate) {
  const pressed = seg.querySelector('button[aria-pressed="true"]');
  const thumb = seg.querySelector(".seg-thumb");
  if (!pressed || !thumb || !pressed.offsetWidth) return;
  if (!animate) seg.classList.remove("animate");
  seg.style.setProperty("--x", pressed.offsetLeft + "px");
  seg.style.setProperty("--w", pressed.offsetWidth + "px");
  seg.classList.add("ready");
  if (!animate) {
    void seg.offsetWidth;
    seg.classList.add("animate");
  }
}

function watchSegments() {
  for (const seg of [whoBar, modeBar]) {
    placeThumb(seg, false);
    if ("ResizeObserver" in window) new ResizeObserver(() => placeThumb(seg, false)).observe(seg);
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { placeThumb(whoBar, false); placeThumb(modeBar, false); });
}

/* ---------- Bottom sheet: spring expand, collapse and drag ---------- */

const dockSpring = { open: 0, vel: 0, target: 0, raf: 0 };
let bodyHeight = 0;

function measureDock() {
  bodyHeight = dockBody.offsetHeight;
}

function applyOpen(value) {
  const clamped = Math.min(Math.max(value, 0), 1);
  dockSpring.open = value;
  const settledOpen = value >= 0.999 && Math.abs(dockSpring.vel) < 0.01 && !dragState;
  dockWrap.style.height = settledOpen ? "" : Math.max(0, bodyHeight * value) + "px";
  dockWrap.style.opacity = String(clamped);
  dock.style.setProperty("--open", String(clamped));
  dockHead.setAttribute("aria-expanded", clamped > 0.5 ? "true" : "false");
}

function springTo(target, velocity = 0) {
  dockSpring.target = target;
  dockSpring.vel = velocity;
  measureDock();
  if (reduced()) {
    cancelAnimationFrame(dockSpring.raf);
    dockSpring.raf = 0;
    dockSpring.vel = 0;
    applyOpen(target);
    return;
  }
  if (dockSpring.raf) return;
  let last = performance.now();
  const stiffness = 320;
  const damping = 2 * 0.78 * Math.sqrt(stiffness);
  const step = (now) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    const accel = -stiffness * (dockSpring.open - dockSpring.target) - damping * dockSpring.vel;
    dockSpring.vel += accel * dt;
    const next = dockSpring.open + dockSpring.vel * dt;
    if (Math.abs(next - dockSpring.target) < 0.0015 && Math.abs(dockSpring.vel) < 0.02) {
      dockSpring.raf = 0;
      dockSpring.vel = 0;
      applyOpen(dockSpring.target);
      return;
    }
    applyOpen(next);
    dockSpring.raf = requestAnimationFrame(step);
  };
  dockSpring.raf = requestAnimationFrame(step);
}

function setDockOpen(open) {
  springTo(open ? 1 : 0);
}

let dragState = null;

function initDock() {
  measureDock();
  applyOpen(0);
  dockHead.addEventListener("pointerdown", (event) => {
    if (event.button > 0) return;
    cancelAnimationFrame(dockSpring.raf);
    dockSpring.raf = 0;
    measureDock();
    dragState = {
      id: event.pointerId,
      startY: event.clientY,
      startOpen: dockSpring.open,
      lastY: event.clientY,
      lastT: event.timeStamp,
      vel: 0,
      moved: 0,
      startT: event.timeStamp,
    };
    dockHead.setPointerCapture(event.pointerId);
    dock.classList.add("dragging");
  });
  dockHead.addEventListener("pointermove", (event) => {
    if (!dragState || event.pointerId !== dragState.id) return;
    const dy = dragState.startY - event.clientY;
    dragState.moved = Math.max(dragState.moved, Math.abs(dy));
    const dt = Math.max(event.timeStamp - dragState.lastT, 1);
    const instant = ((dragState.lastY - event.clientY) / Math.max(bodyHeight, 1)) / (dt / 1000);
    dragState.vel = dragState.vel * 0.6 + instant * 0.4;
    dragState.lastY = event.clientY;
    dragState.lastT = event.timeStamp;
    // Past either end the sheet resists, like a rubber band.
    let raw = dragState.startOpen + dy / Math.max(bodyHeight, 1);
    if (raw > 1) raw = 1 + (raw - 1) * 0.25;
    if (raw < 0) raw = raw * 0.25;
    applyOpen(raw);
  });
  const finish = (event) => {
    if (!dragState || event.pointerId !== dragState.id) return;
    const drag = dragState;
    dragState = null;
    dock.classList.remove("dragging");
    let target;
    if (drag.moved < 6 && event.timeStamp - drag.startT < 600) {
      target = drag.startOpen > 0.5 ? 0 : 1;
      drag.vel = 0;
    } else {
      const projected = dockSpring.open + drag.vel * 0.15;
      target = projected > 0.5 ? 1 : 0;
    }
    springTo(target, drag.vel);
  };
  dockHead.addEventListener("pointerup", finish);
  dockHead.addEventListener("pointercancel", finish);
  dockHead.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setDockOpen(dockSpring.target < 0.5);
    }
  });
  $("about-open").addEventListener("click", openAbout);
  $("about-close").addEventListener("click", closeAbout);
  $("close").addEventListener("click", closeSheet);
  window.addEventListener("resize", measureDock);
}

/* Result and about panels: swipe down to dismiss. */
function initDismiss(panel, handle, onClose) {
  let drag = null;
  handle.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button")) return;
    drag = { id: event.pointerId, startY: event.clientY, lastY: event.clientY, lastT: event.timeStamp, vel: 0 };
    handle.setPointerCapture(event.pointerId);
    panel.classList.add("dragging");
  });
  handle.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dy = Math.max(0, event.clientY - drag.startY);
    const dt = Math.max(event.timeStamp - drag.lastT, 1);
    drag.vel = drag.vel * 0.6 + ((event.clientY - drag.lastY) / dt) * 0.4;
    drag.lastY = event.clientY;
    drag.lastT = event.timeStamp;
    panel.style.transform = "translateY(" + dy + "px)";
  });
  const end = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dy = Math.max(0, event.clientY - drag.startY);
    const fast = drag.vel > 0.6;
    drag = null;
    panel.classList.remove("dragging");
    if (dy > 70 || fast) {
      panel.style.transform = "";
      onClose();
    } else {
      panel.style.transform = "";
    }
  };
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
}

/* Show one of: the dock, the result sheet, the about panel. */
function setPanel(name) {
  const detail = name === "sheet" || name === "about" || name === "best";
  document.body.classList.toggle("detail-open", detail);
  sheet.classList.toggle("open", name === "sheet");
  about.classList.toggle("open", name === "about");
  best.classList.toggle("open", name === "best");
  sheet.inert = name !== "sheet";
  about.inert = name !== "about";
  best.inert = name !== "best";
  if (name !== "best") bestOpen.setAttribute("aria-expanded", "false");
  dock.inert = detail;
  updatePanelHeight();
}

function updatePanelHeight() {
  let panel = dock;
  if (about.classList.contains("open")) panel = about;
  else if (sheet.classList.contains("open")) panel = sheet;
  else if (best.classList.contains("open")) panel = best;
  root.style.setProperty("--panel-h", panel.offsetHeight + "px");
}

function watchPanels() {
  if (!("ResizeObserver" in window)) return;
  const observer = new ResizeObserver(updatePanelHeight);
  for (const panel of [dock, sheet, about, best]) observer.observe(panel);
}

/* ---------- Search ---------- */

searchOpen.addEventListener("click", () => setSearchOpen(!searchForm.classList.contains("open")));
searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const first = suggestions.querySelector("button");
  if (first) first.click();
});
searchInput.addEventListener("input", () => {
  window.clearTimeout(searchTimer);
  const query = searchInput.value.trim();
  if (query.length < 3) {
    clearSuggestions();
    return;
  }
  searchTimer = window.setTimeout(() => runSearch(query), 350);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (searchForm.classList.contains("open")) setSearchOpen(false);
  else if (about.classList.contains("open")) closeAbout();
  else if (best.classList.contains("open")) closeBest();
  else if (sheet.classList.contains("open")) closeSheet();
});

function setSearchOpen(open) {
  searchForm.classList.toggle("open", open);
  searchForm.inert = !open;
  searchOpen.setAttribute("aria-expanded", open ? "true" : "false");
  document.body.classList.toggle("search-open", open);
  if (open) searchInput.focus({ preventScroll: true });
  else {
    searchInput.blur();
    clearSuggestions();
  }
}

function clearSuggestions() {
  suggestions.replaceChildren();
  suggestions.hidden = true;
  searchNote.hidden = true;
}

async function runSearch(query) {
  if (searchAbort) searchAbort.abort();
  searchAbort = new AbortController();
  searchNote.hidden = true;
  try {
    const places = await geocoder.suggest(query, { signal: searchAbort.signal });
    if (searchInput.value.trim() !== query) return;
    showSuggestions(places);
  } catch (error) {
    if (error.name === "AbortError") return;
    suggestions.hidden = true;
    searchNote.hidden = false;
    searchNote.textContent = "Search isn't available right now.";
  }
}

function showSuggestions(places) {
  suggestions.replaceChildren();
  if (!places.length) {
    suggestions.hidden = true;
    searchNote.hidden = false;
    searchNote.textContent = "No matches in the Los Angeles area.";
    return;
  }
  searchNote.hidden = true;
  places.forEach((place, i) => {
    const item = document.createElement("li");
    item.style.setProperty("--i", String(i));
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "option");
    button.textContent = place.label;
    button.addEventListener("click", () => choosePlace(place));
    item.append(button);
    suggestions.append(item);
  });
  suggestions.hidden = false;
}

function choosePlace(place) {
  searchInput.value = place.label;
  setSearchOpen(false);
  setDockOpen(false);
  clearPocket();
  state.tap = { lat: place.lat, lon: place.lon };
  state.placeLabel = place.label;
  openSheet(true);
  dropPin(); // place the marker, or move it if one is already on the map
  scheduleRoutes();
  if (insideRing(place.lon, place.lat, areaRing)) return; // the routes fit handles the move
  const zoom = Math.max(map.getZoom(), 14);
  // Park the place in the open space above the sheet.
  const target = map.unproject(map.project([place.lat, place.lon], zoom).add([0, 120]), zoom);
  if (reduced()) {
    map.setView(target, zoom, { animate: false });
    dropPin();
  } else {
    map.once("moveend", dropPin);
    map.flyTo(target, zoom, { duration: 1.6, easeLinearity: 0.2 });
  }
}

/* ---------- Map ---------- */

const HeatCanvas = L.ImageOverlay.extend({
  initialize(canvas, bounds, options) {
    this._canvas = canvas;
    L.ImageOverlay.prototype.initialize.call(this, "", bounds, options);
  },
  _initImage() {
    const canvas = (this._image = this._canvas);
    L.DomUtil.addClass(canvas, "leaflet-image-layer");
    if (this._zoomAnimated) L.DomUtil.addClass(canvas, "leaflet-zoom-animated");
    if (this.options.className) L.DomUtil.addClass(canvas, this.options.className);
    canvas.onselectstart = L.Util.falseFn;
    canvas.onmousemove = L.Util.falseFn;
  },
});

function buildMap() {
  map = L.map("map", { zoomControl: false, attributionControl: false });
  L.control.attribution({ position: "bottomleft", prefix: false }).addTo(map);
  // OpenStreetMap tiles are free. The stylesheet tones them to match the glass theme.
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap",
  }).addTo(map);
  const origin = data.origin;
  const bounds = L.latLngBounds([[origin.south, origin.west], [origin.north, origin.east]]);
  data.commuters.forEach((person) => {
    bounds.extend([person.lat, person.lon]);
    const icon = L.divIcon({
      className: "workplace",
      html: '<span class="dot"></span><em>' + escapeHtml(person.label) + "</em>",
      iconSize: [14, 14],
      iconAnchor: [7, 7],
    });
    L.marker([person.lat, person.lon], { icon, interactive: false, zIndexOffset: 800 }).addTo(map);
  });
  map.fitBounds(bounds, { paddingTopLeft: [12, 112], paddingBottomRight: [12, 170], animate: false });
  map.on("click", (event) => {
    if (searchForm.classList.contains("open")) setSearchOpen(false);
    clearPocket();
    state.tap = { lat: event.latlng.lat, lon: event.latlng.lng };
    state.placeLabel = "Around here";
    setDockOpen(false);
    openSheet(true);
    dropPin();
    scheduleRoutes();
    // Nudge the map so the spot stays above the sheet. Inside the area the
    // routes fit takes over once they arrive.
    if (insideRing(event.latlng.lng, event.latlng.lat, areaRing)) return;
    const point = map.latLngToContainerPoint(event.latlng);
    const limit = map.getSize().y - 280;
    if (point.y > limit && !reduced()) map.panBy([0, point.y - limit], { duration: 0.7 });
    else if (point.y > limit) map.panBy([0, point.y - limit], { animate: false });
  });

  const canvas = document.createElement("canvas");
  canvas.width = FIELD_WIDTH;
  canvas.height = Math.max(80, Math.round(FIELD_WIDTH * (origin.north - origin.south) / (origin.east - origin.west)));
  canvas.style.opacity = "0";
  heatCanvas = canvas;
  heat = new HeatCanvas(canvas, [[origin.south, origin.west], [origin.north, origin.east]], { className: "heat", interactive: false, opacity: 1 });
  heat.addTo(map);
}

let heatCanvas = null;

function dropPin() {
  if (!state.tap || !map) return;
  // One marker only: later taps and searches move it instead of adding another.
  if (pin) {
    pin.setLatLng([state.tap.lat, state.tap.lon]);
    if (!map.hasLayer(pin)) pin.addTo(map);
    const dot = pin.getElement() && pin.getElement().firstElementChild;
    if (dot && !reduced()) {
      dot.style.animation = "none";
      void dot.offsetWidth;
      dot.style.animation = "";
    }
    return;
  }
  pin = L.marker([state.tap.lat, state.tap.lon], {
    icon: L.divIcon({ className: "search-pin", html: "<span></span>", iconSize: [18, 18], iconAnchor: [9, 9] }),
    interactive: false,
  }).addTo(map);
}

/* ---------- Heat field: computed once per view, morphed between views ---------- */

let lattice = null;
let geometry = null;
let lut = null;
let ctx2d = null;
let imageData = null;
const buffers = {};
let morph = { raf: 0 };
let fieldQueued = null;
let firstField = true;

function buildLattice() {
  let rMin = Infinity, rMax = -Infinity, cMin = Infinity, cMax = -Infinity;
  for (const cell of data.cells) {
    rMin = Math.min(rMin, cell.row); rMax = Math.max(rMax, cell.row);
    cMin = Math.min(cMin, cell.col); cMax = Math.max(cMax, cell.col);
  }
  lattice = { rMin, cMin, rows: rMax - rMin + 1, cols: cMax - cMin + 1, cache: new Map() };
}

function latticeFor(personId) {
  const index = state.index[personId][state.mode];
  const key = personId + "|" + state.mode + "|" + index;
  let array = lattice.cache.get(key);
  if (array) return array;
  array = new Float32Array(lattice.rows * lattice.cols).fill(NaN);
  for (const cell of data.cells) {
    const series = cell.times[personId] && cell.times[personId][state.mode];
    const value = series ? series[index] : null;
    if (value != null) array[(cell.row - lattice.rMin) * lattice.cols + (cell.col - lattice.cMin)] = value;
  }
  lattice.cache.set(key, array);
  return array;
}

function buildGeometry() {
  const origin = data.origin;
  const width = heatCanvas.width;
  const height = heatCanvas.height;
  const covered = [];
  const rowAt = [];
  const colAt = [];
  for (let y = 0; y < height; y += 1) {
    const lat = origin.north - ((y + 0.5) / height) * (origin.north - origin.south);
    for (let x = 0; x < width; x += 1) {
      const lon = origin.west + ((x + 0.5) / width) * (origin.east - origin.west);
      if (!insideRing(lon, lat, areaRing)) continue;
      const [row, col] = latticeIndex(lat, lon, origin.south, origin.west, origin.dlat, origin.dlon);
      covered.push(y * width + x);
      rowAt.push(row);
      colAt.push(col);
    }
  }
  geometry = { width, height, pix: Int32Array.from(covered), row: Float32Array.from(rowAt), col: Float32Array.from(colAt) };
  const size = width * height;
  for (const name of ["a", "b", "target", "shown", "from"]) buffers[name] = new Float32Array(size).fill(NaN);
  lut = new Uint8ClampedArray(LUT_SIZE * 3);
  for (let i = 0; i < LUT_SIZE; i += 1) {
    const [r, g, b] = thermal(i / (LUT_SIZE - 1));
    lut[i * 3] = r; lut[i * 3 + 1] = g; lut[i * 3 + 2] = b;
  }
  ctx2d = heatCanvas.getContext("2d");
  imageData = ctx2d.createImageData(width, height);
}

// Same inverse-distance blend as interpolate.js idw(), on a flat array.
function fillPerson(out, personId) {
  const values = latticeFor(personId);
  const { rows, cols, rMin, cMin } = lattice;
  const { pix, row, col } = geometry;
  for (let k = 0; k < pix.length; k += 1) {
    const r = row[k];
    const c = col[k];
    const r0 = Math.round(r);
    const c0 = Math.round(c);
    let total = 0;
    let weight = 0;
    for (let nr = r0 - 2; nr <= r0 + 2; nr += 1) {
      const ri = nr - rMin;
      if (ri < 0 || ri >= rows) continue;
      for (let nc = c0 - 2; nc <= c0 + 2; nc += 1) {
        const ci = nc - cMin;
        if (ci < 0 || ci >= cols) continue;
        const value = values[ri * cols + ci];
        if (value !== value) continue;
        const dx = c - nc;
        const dy = r - nr;
        const share = 1 / (dx * dx + dy * dy + 0.18);
        total += value * share;
        weight += share;
      }
    }
    out[pix[k]] = weight > 0 ? total / weight : NaN;
  }
}

function computeTarget() {
  const out = buffers.target;
  if (state.who !== "together") {
    fillPerson(out, state.who);
    return;
  }
  // Longest of everyone's drives, each at their own departure time.
  const { pix } = geometry;
  data.commuters.forEach((person, i) => {
    const key = "p" + i;
    if (!buffers[key] || buffers[key].length !== out.length) buffers[key] = new Float32Array(out.length);
    fillPerson(buffers[key], person.id);
    for (let k = 0; k < pix.length; k += 1) {
      const p = pix[k];
      const x = buffers[key][p];
      if (i === 0) out[p] = x;
      else if (x !== x || out[p] !== out[p]) out[p] = NaN;
      else if (x > out[p]) out[p] = x;
    }
  });
}

/* Per-view color scale: one range per view, shared by both directions and all departure times. */
const legendRolls = { min: null, max: null };
let scaleShown = null; // {low, high} currently painted

function viewScale(who) {
  const byView = data.color_by_view && data.color_by_view[who];
  return byView || data.color;
}

function fmtMin(x) {
  const r = Math.round(x * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/* Color position 0..1 for a minute value under one view's scale.
   Linear scales map minutes straight onto the ramp. Quantile scales map through the
   view's value distribution between the bounds, so evenly spaced colors hold evenly
   many values. Values outside the bounds clamp to the end colors. */
function colorPos(scale, v) {
  const lo = scale.min_minutes;
  const hi = scale.max_minutes;
  if (v <= lo) return 0;
  if (v >= hi) return 1;
  if (scale.mapping !== "quantile" || !scale.knots) return (v - lo) / (hi - lo || 1);
  const rank = knotRank(scale.knots, v);
  const rLo = knotRank(scale.knots, lo);
  const rHi = knotRank(scale.knots, hi);
  return Math.min(Math.max((rank - rLo) / (rHi - rLo || 1), 0), 1);
}

function knotRank(knots, v) {
  if (v <= knots[0][0]) return knots[0][1];
  const last = knots[knots.length - 1];
  if (v >= last[0]) return last[1];
  let a = 0;
  let b = knots.length - 1;
  while (b - a > 1) {
    const mid = (a + b) >> 1;
    if (knots[mid][0] <= v) a = mid; else b = mid;
  }
  const span = knots[b][0] - knots[a][0] || 1;
  const w = (v - knots[a][0]) / span;
  return knots[a][1] + (knots[b][1] - knots[a][1]) * w;
}

function buildLegendTicks() {
  const box = $("legend-ticks");
  if (!box) return;
  box.replaceChildren();
  for (const t of [0.25, 0.5, 0.75]) {
    const tick = document.createElement("span");
    tick.className = "tick";
    tick.style.left = t * 100 + "%";
    const roll = makeRoll("");
    tick.append(roll.el);
    box.append(tick);
    legendRolls["t" + t] = roll;
  }
  setLegendTicks(viewScale(state.who), false);
}

function setLegendTicks(scale, animate) {
  const box = $("legend-ticks");
  if (!box) return;
  const ticks = scale.ticks || [];
  box.hidden = !ticks.length;
  for (const t of [0.25, 0.5, 0.75]) {
    const found = ticks.find((item) => Math.abs(item[0] - t) < 1e-6);
    const roll = legendRolls["t" + t];
    if (roll && found) roll.set(fmtMin(found[1]), 1, animate);
  }
}

function updateLegendLabel() {
  const s = viewScale(state.who);
  const legend = $("legend");
  if (!legend) return;
  const ticks = (s.ticks || []).filter((item) => item[0] > 0 && item[0] < 1).map((item) => fmtMin(item[1]));
  legend.setAttribute("aria-label", "Color scale for this view, from " + fmtMin(s.min_minutes) + " min (shorter) to " + fmtMin(s.max_minutes) + " min (longer)" + (ticks.length ? ", middle ticks " + ticks.join(", ") + " min" : ""));
}

function updateLegend(duration) {
  const s = viewScale(state.who);
  if (!legendRolls.min) return;
  const animate = duration > 0;
  legendRolls.min.set(fmtMin(s.min_minutes) + " min", s.min_minutes >= legendShown.min ? 1 : -1, animate);
  legendRolls.max.set(fmtMin(s.max_minutes) + " min", s.max_minutes >= legendShown.max ? 1 : -1, animate);
  setLegendTicks(s, animate);
  legendShown = { min: s.min_minutes, max: s.max_minutes };
  updateLegendLabel();
}
let legendShown = { min: 0, max: 0 };

function drawField(from, to, amount, scaleMix = 1, fromScale = null, toScale = null) {
  const { pix } = geometry;
  const target = viewScale(state.who);
  const blendScales = Boolean(fromScale && toScale);
  const m = Math.min(Math.max(scaleMix, 0), 1);
  scaleShown = { low: target.min_minutes, high: target.max_minutes };
  const shown = buffers.shown;
  const pixels = imageData.data;
  for (let k = 0; k < pix.length; k += 1) {
    const p = pix[k];
    const a = from[p];
    const b = to[p];
    let v;
    if (b !== b) v = a;
    else if (a !== a) v = b;
    else v = a + (b - a) * amount;
    shown[p] = v;
    const o = p * 4;
    if (v !== v) {
      pixels[o + 3] = 0;
      continue;
    }
    let pos = colorPos(target, v);
    if (blendScales) {
      const pa = colorPos(fromScale, v);
      pos = pa + (pos - pa) * m;
    }
    let slot = Math.round(pos * (LUT_SIZE - 1));
    if (slot < 0) slot = 0; else if (slot >= LUT_SIZE) slot = LUT_SIZE - 1;
    pixels[o] = lut[slot * 3];
    pixels[o + 1] = lut[slot * 3 + 1];
    pixels[o + 2] = lut[slot * 3 + 2];
    pixels[o + 3] = HEAT_ALPHA;
  }
  ctx2d.putImageData(imageData, 0, 0);
}

/* Ask for a repaint. duration is how long the heat takes to morph, in ms. */
function requestField(duration) {
  if (fieldQueued !== null) {
    fieldQueued = Math.max(fieldQueued, duration);
    return;
  }
  fieldQueued = duration;
  requestAnimationFrame(() => {
    const wanted = fieldQueued;
    fieldQueued = null;
    runField(wanted);
  });
}

function runField(duration) {
  if (!map) return;
  if (!geometry) buildGeometry();
  cancelAnimationFrame(morph.raf);
  morph.raf = 0;
  buffers.from.set(buffers.shown);
  morph.fromScale = morph.toScale || viewScale(state.who);
  morph.toScale = viewScale(state.who);
  computeTarget();
  if (state.tap && sheet.classList.contains("open")) fillSheet(false);
  const first = firstField;
  firstField = false;
  if (first || duration === 0 || reduced()) {
    drawField(buffers.target, buffers.target, 1);
    if (first) {
      // Gentle fade-in once the first frame is painted.
      requestAnimationFrame(() => requestAnimationFrame(() => { heatCanvas.style.opacity = "1"; }));
    }
    return;
  }
  const started = performance.now();
  const spring = duration > 400;
  const frame = (now) => {
    const elapsed = now - started;
    const t = Math.min(elapsed / duration, 1);
    if (t >= 1) {
      drawField(buffers.target, buffers.target, 1);
      morph.raf = 0;
      return;
    }
    // Views settle with a slight spring; slider scrubbing uses a quick ease-out.
    const amount = spring ? springValue(elapsed / 1000, 0.8, 1.9) : 1 - Math.pow(1 - t, 3);
    drawField(buffers.from, buffers.target, amount, amount, morph.fromScale, morph.toScale);
    morph.raf = requestAnimationFrame(frame);
  };
  morph.raf = requestAnimationFrame(frame);
}

/* Tap values use the same blend through the Map based helpers. */
function displayed(lat, lon) {
  if (state.who !== "together") return samplePerson(lat, lon, state.who);
  const values = data.commuters.map((person) => samplePerson(lat, lon, person.id));
  if (values.some((value) => value == null)) return null;
  return Math.max(...values);
}

function samplePerson(lat, lon, personId) {
  const origin = data.origin;
  const [row, col] = latticeIndex(lat, lon, origin.south, origin.west, origin.dlat, origin.dlon);
  const centerRow = Math.round(row);
  const centerCol = Math.round(col);
  const values = new Map();
  for (let nextRow = centerRow - 2; nextRow <= centerRow + 2; nextRow += 1) {
    for (let nextCol = centerCol - 2; nextCol <= centerCol + 2; nextCol += 1) {
      const cell = grid.get(nextRow + "," + nextCol);
      values.set(nextRow + "," + nextCol, cell ? minutesOf(cell, personId) : null);
    }
  }
  return idw(values, row, col);
}

function minutesOf(cell, personId) {
  const series = cell.times[personId] && cell.times[personId][state.mode];
  if (!series) return null;
  const value = series[state.index[personId][state.mode]];
  return value == null ? null : value;
}

function thermal(amount) {
  const t = Math.min(1, Math.max(0, amount));
  let lower = STOPS[0];
  let upper = STOPS[STOPS.length - 1];
  for (let index = 1; index < STOPS.length; index += 1) {
    if (t <= STOPS[index][0]) {
      lower = STOPS[index - 1];
      upper = STOPS[index];
      break;
    }
  }
  const span = upper[0] - lower[0] || 1;
  const mix = (t - lower[0]) / span;
  return lower[1].map((channel, index) => Math.round(channel + (upper[1][index] - channel) * mix));
}


/* ---------- Routes: likely driving path from the point to each workplace ---------- */

const ROUTE_NOTE = "Route lines show the likely driving path, from OpenStreetMap routing (OSRM). The drive times come from the TomTom data, not from these lines.";
const ROUTE_URL = "https://router.project-osrm.org/route/v1/driving/";
// Distinct hues that stay clear of the thermal ramp: cyan for Aiden, lime for Jonah, pink for Evan.
const ROUTE_COLORS = { aiden: "#22d3ee", jonah: "#a3e635", evan: "#ff6bd6" };
const routeCache = new Map();
const routeLayers = new Map(); // personId -> { casing, glow, line, end }
let routeTimer = 0;
let routeAbort = null;
let routeSeq = 0;

function routeKey(point, mode, person) {
  return point.lat.toFixed(5) + "," + point.lon.toFixed(5) + "|" + mode + "|" + person.id;
}

function requestRoute(point, mode, person) {
  const key = routeKey(point, mode, person);
  if (routeCache.has(key)) return routeCache.get(key);
  const here = point.lon + "," + point.lat;
  const work = person.lon + "," + person.lat;
  const pair = mode === "from_work" ? work + ";" + here : here + ";" + work;
  const promise = fetch(ROUTE_URL + pair + "?overview=full&geometries=geojson", {
    signal: routeAbort ? routeAbort.signal : undefined,
    headers: { Accept: "application/json" },
  }).then((response) => {
    if (!response.ok) throw new Error("route " + response.status);
    return response.json();
  }).then((payload) => {
    const coords = payload && payload.code === "Ok" && payload.routes && payload.routes[0]
      && payload.routes[0].geometry && payload.routes[0].geometry.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) throw new Error("no route");
    return coords.map(([lon, lat]) => [lat, lon]);
  }).catch((error) => {
    if (error.name !== "AbortError") routeCache.delete(key); // try again next time
    throw error;
  });
  routeCache.set(key, promise);
  return promise;
}

function scheduleRoutes() {
  window.clearTimeout(routeTimer);
  routeSeq += 1;
  if (routeAbort) routeAbort.abort();
  routeAbort = null;
  if (!state.tap || !map) return;
  if (!insideRing(state.tap.lon, state.tap.lat, areaRing)) {
    clearRouteLayers();
    return;
  }
  const seq = routeSeq;
  const point = { lat: state.tap.lat, lon: state.tap.lon };
  const mode = state.mode;
  const cached = data.commuters.every((person) => routeCache.has(routeKey(point, mode, person)));
  routeTimer = window.setTimeout(() => loadRoutes(seq, point, mode), cached ? 0 : 220);
}

async function loadRoutes(seq, point, mode) {
  routeAbort = new AbortController();
  let results;
  try {
    results = await Promise.all(data.commuters.map((person) =>
      requestRoute(point, mode, person).then((latlngs) => ({ person, latlngs }), () => null)));
  } catch (error) {
    results = [];
  }
  if (seq !== routeSeq) return;
  const found = results.filter(Boolean);
  clearRouteLayers();
  if (!found.length) {
    // Routing failed or is busy: no lines, no error. Keep the point in view.
    fitToPoint(point);
    return;
  }
  for (const { person, latlngs } of found) routeLayers.set(person.id, makeRoute(person, latlngs));
  updateRouteVisibility(true);
  fitRoutes(point);
}

function makeRoute(person, latlngs) {
  const color = ROUTE_COLORS[person.id] || "#22d3ee";
  const base = { interactive: false, lineCap: "round", lineJoin: "round", smoothFactor: 1.2 };
  const casing = L.polyline(latlngs, { ...base, color: "#07070c", weight: 8, opacity: 0.55, className: "route-casing" });
  const glow = L.polyline(latlngs, { ...base, color, weight: 12, opacity: 0.32, className: "route-glow" });
  const line = L.polyline(latlngs, { ...base, color, weight: 4, opacity: 1, className: "route-line" });
  const work = [person.lat, person.lon];
  const end = L.marker(work, {
    interactive: false,
    keyboard: false,
    zIndexOffset: 300,
    icon: L.divIcon({
      className: "route-end",
      html: '<span class="ring" style="--route:' + color + '"></span><b>Work</b>',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    }),
  });
  return { casing, glow, line, end };
}

function routeShown(personId) {
  return state.who === "together" || state.who === personId;
}

function updateRouteVisibility(animate = false) {
  if (!map) return;
  // Later people draw on top so both are readable where the routes overlap.
  const order = data ? data.commuters.map((p) => p.id) : [];
  order.forEach((id, i) => {
    const r = routeLayers.get(id);
    if (!r) return;
    const show = routeShown(id) && sheet.classList.contains("open");
    for (const part of [r.casing, r.glow, r.line, r.end]) {
      const on = map.hasLayer(part);
      if (show && !on) part.addTo(map);
      if (!show && on) map.removeLayer(part);
    }
    if (show) {
      for (const part of [r.casing, r.glow, r.line]) {
        if (part.bringToFront) part.bringToFront();
      }
      if (animate || !r.drawn) {
        drawIn(r, i);
        r.drawn = true;
      }
    }
  });
}

function drawIn(route, index) {
  if (reduced()) return;
  const paths = [route.casing, route.glow, route.line].map((part) => part.getElement()).filter(Boolean);
  for (const path of paths) {
    let length = 0;
    try { length = path.getTotalLength(); } catch (error) { length = 0; }
    if (!length) continue;
    path.style.transition = "none";
    path.style.strokeDasharray = length + " " + length;
    path.style.strokeDashoffset = String(length);
  }
  // Force a style flush so the transition starts from the hidden state.
  if (paths[0]) void paths[0].getBoundingClientRect();
  const delay = 120 + index * 160;
  for (const path of paths) {
    path.style.transition = "stroke-dashoffset 1.3s cubic-bezier(.35,.1,.2,1) " + delay + "ms";
    path.style.strokeDashoffset = "0";
  }
}

function clearRouteLayers() {
  for (const r of routeLayers.values()) {
    for (const part of [r.casing, r.glow, r.line, r.end]) if (map && map.hasLayer(part)) map.removeLayer(part);
  }
  routeLayers.clear();
}

function clearRoutes() {
  window.clearTimeout(routeTimer);
  routeSeq += 1;
  if (routeAbort) routeAbort.abort();
  routeAbort = null;
  clearRouteLayers();
}

/* Padding that keeps things clear of the top bar and the bottom sheet. */
function routePadding() {
  const size = map.getSize();
  const top = (document.getElementById("top").getBoundingClientRect().bottom || 110) + 44;
  let bottom = 220;
  if (sheet.classList.contains("open")) {
    bottom = size.y - sheet.getBoundingClientRect().top + 56;
  }
  bottom = Math.min(bottom, size.y * 0.5);
  return { top: Math.min(top, size.y * 0.3), bottom };
}

function fitRoutes(point) {
  const bounds = L.latLngBounds([[point.lat, point.lon]]);
  let any = false;
  for (const [id, r] of routeLayers) {
    if (!routeShown(id)) continue;
    bounds.extend(r.line.getBounds());
    any = true;
  }
  if (!any) return fitToPoint(point);
  const pad = routePadding();
  map.fitBounds(bounds, {
    paddingTopLeft: [44, pad.top],
    paddingBottomRight: [44, pad.bottom],
    maxZoom: 14,
    animate: !reduced(),
    duration: 1.1,
    easeLinearity: 0.22,
  });
}

function fitToPoint(point) {
  const zoom = Math.max(map.getZoom(), 13);
  const pad = routePadding();
  const shift = (pad.bottom - pad.top) / 2;
  const target = map.unproject(map.project([point.lat, point.lon], zoom).add([0, shift]), zoom);
  if (reduced()) map.setView(target, zoom, { animate: false });
  else map.flyTo(target, zoom, { duration: 1.1, easeLinearity: 0.22 });
}

/* ---------- Best spots: top 3 pockets, computed at build time and kept in the encrypted data ---------- */

const best = $("best");
const bestOpen = $("best-open");
let pocket = null;

function bestPicks() {
  return data && data.best_spots && Array.isArray(data.best_spots.picks) ? data.best_spots.picks : [];
}

function chipColor(score) {
  // The best scores sit at the dark end of the ramp, which reads as black on the glass.
  // Chips use the readable middle-to-light part of the ramp: lower score, deeper orange.
  const scale = viewScale("together");
  const rgb = thermal(0.5 + 0.45 * colorPos(scale, score));
  return "rgb(" + rgb.join(",") + ")";
}

function buildBest() {
  const picks = bestPicks();
  if (!picks.length) return;
  bestOpen.hidden = false;
  const list = $("best-list");
  list.replaceChildren();
  picks.forEach((pick, i) => {
    const item = document.createElement("li");
    item.style.setProperty("--i", String(i));
    const button = document.createElement("button");
    button.type = "button";
    button.className = "best-pick";
    button.setAttribute("aria-label", pick.rank + ". " + pick.name + ", combined score " + fmtMin(pick.score) + " min. Show on the map.");
    const rank = textEl("span", "best-rank", String(pick.rank));
    const main = document.createElement("span");
    main.className = "best-main";
    const nameRow = document.createElement("span");
    nameRow.className = "best-name-row";
    const chip = document.createElement("i");
    chip.className = "best-chip";
    chip.style.background = chipColor(pick.score);
    chip.setAttribute("aria-hidden", "true");
    nameRow.append(chip, textEl("span", "best-name", pick.name));
    main.append(nameRow);
    const grid = document.createElement("span");
    grid.className = "best-grid";
    grid.append(textEl("span", "", ""), textEl("span", "h", "To work"), textEl("span", "h", "From work"));
    for (const person of data.commuters) {
      const t = pick[person.id] || {};
      grid.append(
        textEl("span", "p", person.name),
        textEl("span", "m", t.to_work == null ? "–" : Math.round(t.to_work) + " min"),
        textEl("span", "m", t.from_work == null ? "–" : Math.round(t.from_work) + " min")
      );
    }
    main.append(grid);
    const score = document.createElement("span");
    score.className = "best-score";
    score.append(textEl("b", "", fmtMin(pick.score)), textEl("small", "", "min avg"));
    button.append(rank, main, score);
    button.addEventListener("click", () => chooseBest(pick));
    item.append(button);
    list.append(item);
  });
  $("best-note").textContent = data.best_spots.note || "";
}

function openBest() {
  if (!bestPicks().length) return;
  setDockOpen(false);
  if (searchForm.classList.contains("open")) setSearchOpen(false);
  if (sheet.classList.contains("open")) closeSheet();
  if (about.classList.contains("open")) closeAbout();
  setPanel("best");
  bestOpen.setAttribute("aria-expanded", "true");
}

function closeBest() {
  if (!best.classList.contains("open")) return;
  setPanel(null);
  bestOpen.setAttribute("aria-expanded", "false");
}

function clearPocket() {
  if (pocket && map && map.hasLayer(pocket)) map.removeLayer(pocket);
  pocket = null;
}

function chooseBest(pick) {
  closeBest();
  clearPocket();
  state.tap = { lat: pick.lat, lon: pick.lon };
  state.placeLabel = pick.name;
  setDockOpen(false);
  openSheet(true);
  dropPin();
  pocket = L.circle([pick.lat, pick.lon], {
    radius: pick.radius_m || 1300,
    interactive: false,
    className: "pocket-outline",
    color: "#ffffff",
    weight: 2,
    opacity: 0.85,
    dashArray: "5 6",
    fillColor: "#ffffff",
    fillOpacity: 0.06,
  }).addTo(map);
  scheduleRoutes();
}

/* ---------- Result sheet and about ---------- */

function openSheet(fresh) {
  setPanel("sheet");
  fillSheet(fresh);
}

function closeSheet() {
  setPanel(null);
  clearPocket();
  clearRoutes();
  state.tap = null;
  state.placeLabel = "";
  if (pin) {
    map.removeLayer(pin);
    pin = null;
  }
}

function openAbout() {
  setDockOpen(false);
  if (sheet.classList.contains("open")) closeSheet();
  setPanel("about");
  const paragraphs = $("about-body").querySelectorAll("p");
  paragraphs.forEach((p, i) => p.style.setProperty("--i", String(i)));
}

function closeAbout() {
  setPanel(null);
}

function fillSheet(fresh) {
  $("place").textContent = state.placeLabel || "Around here";
  const rows = $("rows");
  const outside = $("outside");
  const inside = insideRing(state.tap.lon, state.tap.lat, areaRing);
  rows.classList.toggle("fresh", Boolean(fresh));
  if (!inside) {
    outside.hidden = false;
    outside.textContent = "Outside the mapped area. Drive times are only shown inside it.";
    rows.replaceChildren();
    return;
  }
  outside.hidden = true;
  rows.replaceChildren();
  const scored = data.commuters.map((person) => {
    const minutes = samplePerson(state.tap.lat, state.tap.lon, person.id);
    return {
      id: person.id,
      name: person.name,
      whole: minutes == null ? null : Math.round(minutes),
      slot: person.slots[state.mode][state.index[person.id][state.mode]],
    };
  });
  const known = scored.filter((item) => item.whole != null);
  const max = known.length ? Math.max(...known.map((item) => item.whole)) : null;
  const longer = max == null ? [] : known.filter((item) => item.whole === max);
  const longerIds = new Set(longer.map((item) => item.id));
  scored.forEach((item, i) => {
    const row = document.createElement("div");
    row.className = "time-row" + (longerIds.has(item.id) ? " is-longer" : "");
    row.style.setProperty("--i", String(i));
    row.append(
      textEl("span", "who", item.name),
      textEl("span", "when", lead(state.mode) + formatTime(item.slot)),
      textEl("span", "mins", item.whole == null ? "No estimate" : item.whole + " min"),
      textEl("span", "tag", longer.length > 1 ? "Same" : (scored.length > 2 ? "Longest" : "Longer"))
    );
    rows.append(row);
  });
  rows.append(textEl("p", "route-note", ROUTE_NOTE));
}

function fillAbout() {
  const body = $("about-body");
  body.replaceChildren();
  const lines = data.about.slice();
  lines.push("Address search uses OpenStreetMap names through Photon, kept to the Los Angeles area. It is separate from the drive-time data.");
  lines.push(ROUTE_NOTE);
  for (const line of lines) {
    const paragraph = document.createElement("p");
    paragraph.textContent = line;
    body.append(paragraph);
  }
}

/* ---------- Small helpers ---------- */

function textEl(tag, className, value) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = value;
  return node;
}

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function formatTime(hhmm) {
  const [hourText, minute] = hhmm.split(":");
  let hour = Number(hourText);
  const suffix = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  return hour + ":" + minute + " " + suffix;
}

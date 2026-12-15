/* Drive-time map. Together is the longer of the two, each person at their own departure. */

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

// Was 198. About a quarter lower so streets and names show through the heat.
const HEAT_ALPHA = 148;

const state = {
  who: "aiden",
  mode: "to_work",
  index: {},
  tap: null,
  placeLabel: "",
};

let data = null;
let map = null;
let overlay = null;
let pin = null;
let grid = new Map();
let mask = null;
let paintQueued = false;
let searchTimer = 0;
let searchAbort = null;
const areaRing = [];
const geocoder = getGeocoder("photon");

const whoBar = document.getElementById("who");
const modeBar = document.getElementById("mode");
const sliderBox = document.getElementById("sliders");
const togetherNote = document.getElementById("together-note");
const sheet = document.getElementById("sheet");
const about = document.getElementById("about");
const statusEl = document.getElementById("status");
const dock = document.getElementById("dock");
const dockBody = document.getElementById("dock-body");
const dockToggle = document.getElementById("dock-toggle");
const searchForm = document.getElementById("search");
const searchInput = document.getElementById("search-input");
const searchOpen = document.getElementById("search-open");
const suggestions = document.getElementById("suggestions");
const searchNote = document.getElementById("search-note");

document.getElementById("close").addEventListener("click", closeSheet);
document.getElementById("about-open").addEventListener("click", openAbout);
document.getElementById("about-close").addEventListener("click", closeAbout);
dockToggle.addEventListener("click", () => setDockOpen(dockBody.hidden));
searchOpen.addEventListener("click", () => setSearchOpen(searchForm.hidden));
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
  searchTimer = window.setTimeout(() => runSearch(query), 400);
});

modeBar.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-mode]");
  if (!button) return;
  state.mode = button.dataset.mode;
  for (const item of modeBar.querySelectorAll("button")) {
    item.setAttribute("aria-pressed", item === button ? "true" : "false");
  }
  renderSliders();
  renderDockSummary();
  requestPaint();
});

// Optional private view: #k=<base64url key> decrypts data/commute-tt.enc in the browser.
// The key lives only in the URL fragment, which browsers never send to a server.
function loadEstimate() {
  return fetch("data/commute.json").then((response) => {
    if (!response.ok) throw new Error("The map data is not ready yet.");
    return response.json();
  });
}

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
  if (!(window.crypto && crypto.subtle)) throw new Error("This browser cannot open the private data.");
  const response = await fetch("data/commute-tt.enc");
  if (!response.ok) throw new Error("The private data is not available.");
  const box = await response.json();
  const key = await crypto.subtle.importKey("raw", b64decode(keyText), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64decode(box.iv) }, key, b64decode(box.ct));
  return JSON.parse(new TextDecoder().decode(plain));
}

function loadData() {
  const keyText = keyFromHash();
  if (!keyText) return loadEstimate();
  return loadPrivate(keyText).catch(() => {
    privateFailed = true;
    return loadEstimate();
  });
}

let privateFailed = false;

loadData()
  .then((payload) => {
    if (payload.together !== "longer") throw new Error("This page only draws the longer commute.");
    data = payload;
    boot();
    if (privateFailed) {
      statusEl.hidden = false;
      statusEl.textContent = "Could not open the private data. Showing the estimate.";
      setTimeout(() => { statusEl.hidden = true; }, 7000);
    }
  })
  .catch((error) => {
    statusEl.hidden = false;
    statusEl.textContent = error.message;
  });

function boot() {
  for (const person of data.commuters) {
    state.index[person.id] = {
      to_work: preferred(person.slots.to_work, "08:30"),
      from_work: preferred(person.slots.from_work, "18:00"),
    };
  }
  document.getElementById("badge").textContent = data.source_label || "Estimated";
  document.getElementById("leg-min").textContent = `${data.color.min_minutes} min`;
  document.getElementById("leg-max").textContent = `${data.color.max_minutes} min`;
  for (const point of data.area) areaRing.push(point);
  grid = new Map(data.cells.map((cell) => [`${cell.row},${cell.col}`, cell]));
  buildWho();
  renderSliders();
  renderDockSummary();
  fillAbout();
  buildMap();
  syncDock();
  requestPaint();
  window.__commute = { data, map, state, geocoder };
}

function preferred(slots, want) {
  const found = slots.indexOf(want);
  return found >= 0 ? found : 0;
}

function buildWho() {
  whoBar.replaceChildren();
  for (const person of data.commuters) whoBar.append(whoButton(person.name, person.id));
  whoBar.append(whoButton("Together", "together"));
}

function whoButton(label, id) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.setAttribute("aria-pressed", id === state.who ? "true" : "false");
  button.addEventListener("click", () => {
    state.who = id;
    for (const item of whoBar.querySelectorAll("button")) {
      item.setAttribute("aria-pressed", item === button ? "true" : "false");
    }
    togetherNote.hidden = id !== "together" || dockBody.hidden;
    renderSliders();
    renderDockSummary();
    requestPaint();
  });
  return button;
}

function renderSliders() {
  sliderBox.replaceChildren();
  const people = shownPeople();
  for (const person of people) {
    const slots = person.slots[state.mode];
    const index = Math.min(Math.max(state.index[person.id][state.mode], 0), slots.length - 1);
    state.index[person.id][state.mode] = index;
    const row = document.createElement("label");
    row.className = "slider";
    const caption = document.createElement("span");
    caption.textContent = sentence(person, slots[index]);
    const input = document.createElement("input");
    input.type = "range";
    input.min = "0";
    input.max = String(slots.length - 1);
    input.value = String(index);
    input.setAttribute("aria-label", caption.textContent);
    input.addEventListener("input", () => {
      const next = Number(input.value);
      state.index[person.id][state.mode] = next;
      caption.textContent = sentence(person, slots[next]);
      input.setAttribute("aria-label", caption.textContent);
      renderDockSummary();
      requestPaint();
    });
    row.append(caption, input);
    sliderBox.append(row);
  }
}

function shownPeople() {
  return state.who === "together"
    ? data.commuters
    : data.commuters.filter((person) => person.id === state.who);
}

function sentence(person, slot) {
  const clock = formatTime(slot);
  const line = state.mode === "to_work" ? `Leaving for work at ${clock}` : `Heading home at ${clock}`;
  return state.who === "together" ? `${person.name} · ${line}` : line;
}

function renderDockSummary() {
  const summary = document.getElementById("dock-summary");
  summary.replaceChildren();
  for (const person of shownPeople()) {
    const slots = person.slots[state.mode];
    const line = document.createElement("span");
    line.textContent = sentence(person, slots[state.index[person.id][state.mode]]);
    summary.append(line);
  }
  syncDock();
}

function setDockOpen(open) {
  dockBody.hidden = !open;
  dockToggle.setAttribute("aria-expanded", open ? "true" : "false");
  togetherNote.hidden = !open || state.who !== "together";
  syncDock();
}

function syncDock() {
  if (!dock) return;
  document.documentElement.style.setProperty("--dock", `${dock.offsetHeight}px`);
}

function setSearchOpen(open) {
  searchForm.hidden = !open;
  searchOpen.setAttribute("aria-expanded", open ? "true" : "false");
  if (map) map.getContainer().classList.toggle("hide-credit", open || !sheet.hidden || !about.hidden);
  if (open) searchInput.focus();
  else clearSuggestions();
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
  for (const place of places) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "option");
    button.textContent = place.label;
    button.addEventListener("click", () => choosePlace(place));
    item.append(button);
    suggestions.append(item);
  }
  suggestions.hidden = false;
}

function choosePlace(place) {
  searchInput.value = place.label;
  clearSuggestions();
  setDockOpen(false);
  state.tap = { lat: place.lat, lon: place.lon };
  state.placeLabel = place.label;
  if (map.getZoom() < 13) map.flyTo([place.lat, place.lon], 14, { duration: 0.45 });
  else map.flyTo([place.lat, place.lon], map.getZoom(), { duration: 0.45 });
  openSheet();
}

function buildMap() {
  map = L.map("map", { zoomControl: false, attributionControl: false });
  L.control.attribution({ position: "bottomleft", prefix: false }).addTo(map);
  // CARTO's dark tiles now watermark without an API key. OpenStreetMap
  // tiles are free. The stylesheet turns them into a neutral dark base so
  // the heat layer stays readable. Attribution stays on the map.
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
      html: `<span class="dot"></span><em>${escapeHtml(person.label)}</em>`,
      iconSize: [12, 12],
      iconAnchor: [6, 6],
    });
    L.marker([person.lat, person.lon], { icon, interactive: false, zIndexOffset: 800 }).addTo(map);
  });
  map.fitBounds(bounds, { paddingTopLeft: [12, 78], paddingBottomRight: [12, 120] });
  map.on("click", (event) => {
    clearSuggestions();
    state.tap = { lat: event.latlng.lat, lon: event.latlng.lng };
    state.placeLabel = "Around here";
    setDockOpen(false);
    openSheet();
  });
  window.addEventListener("resize", syncDock);
}

function requestPaint() {
  if (paintQueued) return;
  paintQueued = true;
  requestAnimationFrame(() => {
    paintQueued = false;
    paint();
  });
}

function paint() {
  if (!map) return;
  const origin = data.origin;
  const width = 720;
  const height = Math.max(80, Math.round(width * (origin.north - origin.south) / (origin.east - origin.west)));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const pixels = context.createImageData(width, height);
  const covered = ensureMask(width, height);
  const low = data.color.min_minutes;
  const high = data.color.max_minutes;
  const span = high - low || 1;
  for (let y = 0; y < height; y += 1) {
    const lat = origin.north - ((y + 0.5) / height) * (origin.north - origin.south);
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (!covered[y * width + x]) continue;
      const lon = origin.west + ((x + 0.5) / width) * (origin.east - origin.west);
      const minutes = displayed(lat, lon);
      if (minutes == null) continue;
      const [red, green, blue] = thermal((minutes - low) / span);
      pixels.data[offset] = red;
      pixels.data[offset + 1] = green;
      pixels.data[offset + 2] = blue;
      pixels.data[offset + 3] = HEAT_ALPHA;
    }
  }
  context.putImageData(pixels, 0, 0);
  const url = canvas.toDataURL("image/png");
  const bounds = [[origin.south, origin.west], [origin.north, origin.east]];
  if (!overlay) overlay = L.imageOverlay(url, bounds, { opacity: 1, interactive: false }).addTo(map);
  else overlay.setUrl(url);
  if (state.tap && !sheet.hidden) fillSheet();
}

function ensureMask(width, height) {
  if (mask && mask.width === width && mask.height === height) return mask.data;
  const origin = data.origin;
  const covered = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const lat = origin.north - ((y + 0.5) / height) * (origin.north - origin.south);
    for (let x = 0; x < width; x += 1) {
      const lon = origin.west + ((x + 0.5) / width) * (origin.east - origin.west);
      covered[y * width + x] = insideRing(lon, lat, areaRing) ? 1 : 0;
    }
  }
  mask = { width, height, data: covered };
  return covered;
}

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
      const cell = grid.get(`${nextRow},${nextCol}`);
      values.set(`${nextRow},${nextCol}`, cell ? minutesOf(cell, personId) : null);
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

function openSheet() {
  about.hidden = true;
  sheet.hidden = false;
  document.body.classList.add("detail-open");
  map.getContainer().classList.add("hide-credit");
  if (!pin) {
    pin = L.marker([state.tap.lat, state.tap.lon], {
      icon: L.divIcon({ className: "search-pin", html: "<span></span>", iconSize: [16, 16], iconAnchor: [8, 8] }),
      interactive: false,
      zIndexOffset: 900,
    }).addTo(map);
  } else {
    pin.setLatLng([state.tap.lat, state.tap.lon]);
  }
  fillSheet();
}

function closeSheet() {
  sheet.hidden = true;
  if (about.hidden) {
    document.body.classList.remove("detail-open");
    if (searchForm.hidden) map.getContainer().classList.remove("hide-credit");
  }
  state.tap = null;
  state.placeLabel = "";
  if (pin) {
    map.removeLayer(pin);
    pin = null;
  }
}

function fillSheet() {
  document.getElementById("place").textContent = state.placeLabel || "Around here";
  const rows = document.getElementById("rows");
  const outside = document.getElementById("outside");
  const inside = insideRing(state.tap.lon, state.tap.lat, areaRing);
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
      minutes,
      whole: minutes == null ? null : Math.round(minutes),
      slot: person.slots[state.mode][state.index[person.id][state.mode]],
    };
  });
  const known = scored.filter((item) => item.whole != null);
  const max = known.length ? Math.max(...known.map((item) => item.whole)) : null;
  const longer = max == null ? [] : known.filter((item) => item.whole === max);
  const longerIds = new Set(longer.map((item) => item.id));
  for (const item of scored) {
    const row = document.createElement("div");
    row.className = "time-row" + (longerIds.has(item.id) ? " is-longer" : "");
    row.append(
      textEl("span", "who", item.name),
      textEl("span", "when", state.mode === "to_work" ? `Leaving for work at ${formatTime(item.slot)}` : `Heading home at ${formatTime(item.slot)}`),
      textEl("span", "mins", item.whole == null ? "No estimate" : `${item.whole} min`),
      textEl("span", "tag", longer.length > 1 ? "Same" : "Longer")
    );
    rows.append(row);
  }
}

function openAbout() {
  closeSheet();
  about.hidden = false;
  document.body.classList.add("detail-open");
  map.getContainer().classList.add("hide-credit");
}

function closeAbout() {
  about.hidden = true;
  if (sheet.hidden) {
    document.body.classList.remove("detail-open");
    if (searchForm.hidden) map.getContainer().classList.remove("hide-credit");
  }
}

function fillAbout() {
  const body = document.getElementById("about-body");
  body.replaceChildren();
  const lines = data.about.slice();
  lines.push("Address search uses OpenStreetMap names through Photon, kept to the Los Angeles area. It is separate from the drive-time estimate.");
  for (const line of lines) {
    const paragraph = document.createElement("p");
    paragraph.textContent = line;
    body.append(paragraph);
  }
}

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
  return `${hour}:${minute} ${suffix}`;
}

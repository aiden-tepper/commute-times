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

const state = {
  who: "aiden",
  mode: "to_work",
  index: {},
  tap: null,
};

let data = null;
let map = null;
let overlay = null;
let tapMarker = null;
let grid = new Map();
let mask = null;
let paintQueued = false;
const areaRing = [];

const whoBar = document.getElementById("who");
const modeBar = document.getElementById("mode");
const sliderBox = document.getElementById("sliders");
const togetherNote = document.getElementById("together-note");
const legend = document.getElementById("legend");
const sheet = document.getElementById("sheet");
const about = document.getElementById("about");
const statusEl = document.getElementById("status");

document.getElementById("close").addEventListener("click", closeSheet);
document.getElementById("about-open").addEventListener("click", openAbout);
document.getElementById("about-close").addEventListener("click", closeAbout);

modeBar.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-mode]");
  if (!button) return;
  state.mode = button.dataset.mode;
  for (const item of modeBar.querySelectorAll("button")) {
    item.setAttribute("aria-pressed", item === button ? "true" : "false");
  }
  renderSliders();
  requestPaint();
});

fetch("data/commute.json")
  .then((response) => {
    if (!response.ok) throw new Error("The map data is not ready yet.");
    return response.json();
  })
  .then((payload) => {
    if (payload.together !== "longer") throw new Error("This page only draws the longer commute.");
    data = payload;
    boot();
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
  fillAbout();
  buildMap();
  requestPaint();
  window.__commute = { data, map, state };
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
    togetherNote.hidden = id !== "together";
    renderSliders();
    requestPaint();
  });
  return button;
}

function renderSliders() {
  sliderBox.replaceChildren();
  const people = state.who === "together"
    ? data.commuters
    : data.commuters.filter((person) => person.id === state.who);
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
      requestPaint();
    });
    row.append(caption, input);
    sliderBox.append(row);
  }
}

function sentence(person, slot) {
  const clock = formatTime(slot);
  const line = state.mode === "to_work" ? `Leaving for work at ${clock}` : `Heading home at ${clock}`;
  return state.who === "together" ? `${person.name} · ${line}` : line;
}

function buildMap() {
  map = L.map("map", { zoomControl: false, attributionControl: true });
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
      className: person.lon > -118.3 ? "workplace label-left" : "workplace",
      html: `<span class="dot"></span><em>${escapeHtml(person.label)}</em>`,
      iconSize: [12, 12],
      iconAnchor: [6, 6],
    });
    L.marker([person.lat, person.lon], { icon, interactive: false, zIndexOffset: 800 }).addTo(map);
  });
  map.fitBounds(bounds, { paddingTopLeft: [16, 230], paddingBottomRight: [16, 88] });
  map.on("click", (event) => {
    if (!insideRing(event.latlng.lng, event.latlng.lat, areaRing)) {
      closeSheet();
      return;
    }
    state.tap = { lat: event.latlng.lat, lon: event.latlng.lng };
    openSheet();
  });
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
      pixels.data[offset + 3] = 198;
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
  legend.hidden = true;
  map.getContainer().classList.add("hide-credit");
  if (!tapMarker) {
    tapMarker = L.circleMarker([state.tap.lat, state.tap.lon], {
      radius: 6,
      color: "#fffaf5",
      weight: 2,
      fillColor: "#fb9b06",
      fillOpacity: 1,
    }).addTo(map);
  } else {
    tapMarker.setLatLng([state.tap.lat, state.tap.lon]);
  }
  fillSheet();
}

function closeSheet() {
  sheet.hidden = true;
  legend.hidden = false;
  if (about.hidden) map.getContainer().classList.remove("hide-credit");
  state.tap = null;
  if (tapMarker) {
    map.removeLayer(tapMarker);
    tapMarker = null;
  }
}

function fillSheet() {
  const rows = document.getElementById("rows");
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
  const verdict = document.getElementById("verdict");
  if (known.length < data.commuters.length || max == null) {
    verdict.textContent = "Together needs an estimate for both.";
  } else if (longer.length > 1) {
    verdict.textContent = `Together, about ${max} min. Same length.`;
  } else {
    verdict.textContent = `Together, about ${max} min. ${longer[0].name}'s drive is longer.`;
  }
}

function openAbout() {
  closeSheet();
  legend.hidden = true;
  about.hidden = false;
  map.getContainer().classList.add("hide-credit");
}

function closeAbout() {
  about.hidden = true;
  legend.hidden = sheet.hidden ? false : true;
  if (sheet.hidden) map.getContainer().classList.remove("hide-credit");
}

function fillAbout() {
  const body = document.getElementById("about-body");
  body.replaceChildren();
  for (const line of data.about) {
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

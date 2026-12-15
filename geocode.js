/* Address search for the public page.

A geocoder is one object with searchUrl(query), parse(payload), and
suggest(query). getGeocoder(name) picks it. The page uses Photon. Nominatim
is the other free choice. Neither takes a key, and neither is TomTom.
Both are limited to the Los Angeles basin.
*/

const LOS_ANGELES = {
  west: -118.95,
  south: 33.55,
  east: -117.55,
  north: 34.45,
  lat: 34.05,
  lon: -118.25,
};

function getGeocoder(name) {
  if (name === "photon") return photonGeocoder();
  if (name === "nominatim") return nominatimGeocoder();
  throw new Error("Unknown geocoder " + name);
}

function photonGeocoder() {
  return {
    name: "photon",
    searchUrl(query) {
      const box = [LOS_ANGELES.west, LOS_ANGELES.south, LOS_ANGELES.east, LOS_ANGELES.north].join(",");
      const params = new URLSearchParams({
        q: query.trim(),
        limit: "5",
        lat: String(LOS_ANGELES.lat),
        lon: String(LOS_ANGELES.lon),
        bbox: box,
      });
      return "https://photon.komoot.io/api/?" + params.toString();
    },
    parse: parsePhoton,
    suggest(query, options) {
      return fetchPlaces(this, query, options);
    },
  };
}

function nominatimGeocoder() {
  return {
    name: "nominatim",
    searchUrl(query) {
      const viewbox = [LOS_ANGELES.west, LOS_ANGELES.north, LOS_ANGELES.east, LOS_ANGELES.south].join(",");
      const params = new URLSearchParams({
        q: query.trim(),
        format: "jsonv2",
        limit: "5",
        viewbox: viewbox,
        bounded: "1",
        addressdetails: "0",
      });
      return "https://nominatim.openstreetmap.org/search?" + params.toString();
    },
    parse: parseNominatim,
    suggest(query, options) {
      return fetchPlaces(this, query, options);
    },
  };
}

async function fetchPlaces(provider, query, options) {
  const text = String(query || "").trim();
  if (text.length < 3) return [];
  const response = await fetch(provider.searchUrl(text), {
    signal: options && options.signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Search failed");
  return provider.parse(await response.json());
}

function parsePhoton(payload) {
  const features = payload && Array.isArray(payload.features) ? payload.features : [];
  return features.map((feature) => {
    const coordinates = feature.geometry && feature.geometry.coordinates;
    if (!coordinates) return null;
    return place(photonLabel(feature.properties || {}), coordinates[1], coordinates[0]);
  }).filter(Boolean);
}

function photonLabel(properties) {
  const streetLine = [properties.housenumber, properties.street].filter(Boolean).join(" ");
  const name = properties.name || "";
  let title = name || streetLine || "Unnamed place";
  if (name && streetLine && name !== streetLine) title = `${name}, ${streetLine}`;
  const city = properties.city || properties.town || properties.village || properties.county || "";
  const folded = title.toLowerCase();
  const place = city.toLowerCase();
  const already = place && (folded === place || folded.endsWith(", " + place));
  if (city && !already) title = `${title}, ${city}`;
  return title;
}

function parseNominatim(payload) {
  const rows = Array.isArray(payload) ? payload : [];
  return rows.map((row) => place(row.display_name || "Unnamed place", row.lat, row.lon)).filter(Boolean);
}

function place(label, lat, lon) {
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { label: String(label), lat: latitude, lon: longitude };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { LOS_ANGELES, getGeocoder, parsePhoton, parseNominatim };
}

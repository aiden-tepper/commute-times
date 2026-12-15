/* Spatial blend. Whole numbers are cell centers. Keep the numbers in sync with blend.py. */

function latticeIndex(lat, lon, south, west, dlat, dlon) {
  return [(lat - south) / dlat - 0.5, (lon - west) / dlon - 0.5];
}

function idw(values, row, col) {
  const reach = 2;
  const row0 = Math.round(row);
  const col0 = Math.round(col);
  let total = 0;
  let weight = 0;
  for (let nextRow = row0 - reach; nextRow <= row0 + reach; nextRow += 1) {
    for (let nextCol = col0 - reach; nextCol <= col0 + reach; nextCol += 1) {
      const value = values.get(nextRow + "," + nextCol);
      if (value == null) continue;
      const dx = col - nextCol;
      const dy = row - nextRow;
      const share = 1 / (dx * dx + dy * dy + 0.18);
      total += value * share;
      weight += share;
    }
  }
  if (weight <= 0) return null;
  return total / weight;
}

function bilinear(values, row, col) {
  const row0 = Math.floor(row);
  const col0 = Math.floor(col);
  const rowWeight = row - row0;
  const colWeight = col - col0;
  const corners = [
    [row0 + "," + col0, (1 - rowWeight) * (1 - colWeight)],
    [(row0 + 1) + "," + col0, rowWeight * (1 - colWeight)],
    [row0 + "," + (col0 + 1), (1 - rowWeight) * colWeight],
    [(row0 + 1) + "," + (col0 + 1), rowWeight * colWeight],
  ];
  let total = 0;
  let weight = 0;
  for (const [key, share] of corners) {
    if (share <= 0) continue;
    const value = values.get(key);
    if (value == null) continue;
    total += value * share;
    weight += share;
  }
  if (weight <= 0) return null;
  return total / weight;
}

function insideRing(lon, lat, ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [currentLon, currentLat] = ring[index];
    const [previousLon, previousLat] = ring[previous];
    const crosses = (currentLat > lat) !== (previousLat > lat);
    if (!crosses) continue;
    const edge = (previousLon - currentLon) * (lat - currentLat) / (previousLat - currentLat) + currentLon;
    if (lon < edge) inside = !inside;
  }
  return inside;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { latticeIndex, bilinear, idw, insideRing };
}

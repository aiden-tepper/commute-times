# Commute heat map

Estimated drive times on a 0.48-mile grid, for three workplaces: Aiden (SpaceX, Hawthorne), Jonah (LV Construction, Glendale) and Evan (Vesture Group, Burbank). The page is a static file. **All together is the longest of the three commutes**, each person at their own departure time. Every number is an approximate typical-traffic estimate. The public page does not name where anyone lives.

## Evan added on 2026-12-16

- **Workplace.** Vesture Group, 3405 West Pacific Avenue, Burbank, CA 91505, at **34.188868, -118.34808**. Geocoded with TomTom Search (Point Address match) through the new geocoding provider interface, `src/commute_map/providers/geocode.py` (`PYTHONPATH=src python3 -m commute_map.providers.geocode "ADDRESS"` asks TomTom and Nominatim and prints both). Nominatim has no house number there, but reverse-geocodes the TomTom point to 3413 Pacific Avenue, Burbank 91505, next door.
- **Windows.** To work 8:00 to 10:00 AM and from work 5:00 to 8:00 PM, in **30-minute steps** (5 + 7 departures). His slider steps by 30 minutes. Aiden and Jonah keep 15-minute sliders (sampled every 30 minutes, blended in between).
- **Pull.** `PYTHONPATH=src python3 -m commute_map.add_commuter --person evan --cells <decrypted page data> --out <file> --cap 4600` pulls only the new person over the page's existing 366 cells, with the same TomTom Calculate Route call (departAt Wednesday 2026-12-23, historic traffic). `data/run-evan.sh` reruns it until it finishes. The resume file is `data/tomtom-checkpoint-evan.jsonl` (gitignored; never publish it). Aiden's and Jonah's times were not requested again. It made **4,411 HTTP calls** (4,392 samples plus 19 retries after dropped connections), at most 4.5 requests a second. A dropped read (`IncompleteRead`) is now retried like other transient errors.
- **Views.** The pill switch is Aiden, Jonah, Evan, All together. All together colors each spot by the longest of the three drives, with three independent departure sliders. Routes are cyan for Aiden, lime for Jonah and pink for Evan; All together draws all three for a tapped point.
- **Color scales** (same rule as below: 10th to 90th percentile, rounded inward to 2.5 min, quantile mapping, ends clamped, real minute ticks): Aiden 22.5 to 42.5 (ticks 26, 29.9, 35.3) and Jonah 27.5 to 45 (31.8, 35.5, 39.4), both unchanged; **Evan 30 to 47.5** (34.4, 37.9, 41.6); **All together 35 to 50** (38.6, 41.6, 45).
- **Best spots** now score the longest of the three drives, averaged over every combination of the three people's departure times in both directions, then lightly smoothed over neighbors; top 3 at least 1.5 miles apart, named with Nominatim. The sheet lists each person's average to-work and from-work minutes. The color chips on the sheet now use the readable middle-to-light part of the ramp (they were nearly black).
- The page data was re-encrypted with the same share-link key. The plain URL still shows only the locked screen.
- `make refresh PROVIDER=tomtom` now includes Evan for the full original grid, which would pull many more calls. Use `commute_map.add_commuter` for one new person instead.

## Area trimmed on 2026-12-15

At Aiden's request the polygon in `config/area.geojson` was cut down. The sections further down describe the earlier, larger draft.

- **West of Mandeville Canyon and Pacific Palisades are out.** The new west edge follows Mandeville Canyon Road from Mulholland Drive south to near Sunset Boulevard (from the OpenStreetMap road geometry), runs south to the northeast corner of Santa Monica, then follows the Santa Monica city line west to the coast. Vertices are placed along these lines to about 100 m.
- **Marina del Rey is out.** The southwest edge follows Venice Boulevard from the Venice shore southeast to Lincoln Boulevard, then Lincoln Boulevard south to Ballona Creek.
- The other edges are unchanged.

The published map uses the TomTom data that was already pulled. Cells whose square is less than half inside the new polygon were dropped, leaving **395 cells** (was 462). No new TomTom requests were made. The color scale was recomputed from the remaining cells with the same rule (5th to 95th percentile, rounded outward to 5 minutes): **15 to 50 min**, previously 20 to 60 min. The trimmed data is encrypted with the same share-link key.

### Hollywood Hills around Laurel Canyon cut out (later on 2026-12-15)

- Aiden asked to remove the hills along and around Laurel Canyon Boulevard, north of Hollywood Boulevard, where his drive times are mostly 45 min or more. The new edge follows Hollywood Boulevard (about latitude 34.1015) from about longitude -118.4145, west of Laurel Canyon, east to the existing Hollywood Hills edge at longitude -118.3423. Everything north of Hollywood Boulevard between those two lines is out, on both sides of Laurel Canyon. Vertices are hand-placed along Hollywood Boulevard to about 100 m.
- This dropped **29 more cells**, leaving **366**. No TomTom requests were made.
- The color scale is now **per view**: Aiden 15 to 50 min, Jonah 20 to 50 min, Together 25 to 55 min. Each view's range comes from the 3rd and 97th percentile of that view's values over the remaining cells, across both directions and all departure times, rounded to the nearest 5 min. Values outside the range take the end colors. A view keeps its range while the sliders move. The legend shows the current view's range.
- The data is still encrypted with the same share-link key.

## Tighter color range on 2026-12-15

The per-view ranges were tightened to the 10th and 90th percentile of each view's values, rounded inward to 2.5 min: **Aiden 22.5 to 42.5**, **Jonah 27.5 to 45**, **Together 32.5 to 47.5**. Even so, a linear ramp still put most values in the middle of the palette, so each view now maps minutes through its own value distribution (quantile mapping) between the bounds. Values outside the bounds take the end colors. A view keeps its scale across both directions and all departure times. The legend shows the view's bounds and labels the real minute values at the quarter points of the ramp. The data was re-encrypted with the same share-link key, and no TomTom requests were made.

## Best spots on 2026-12-15

A **Best spots** button opens a small sheet with the top 3 places to live for both commutes. For each cell, the longer of Aiden's and Jonah's drives is taken for every pairing of their departure times, in both directions: Aiden to work 8:00-10:00 and from work 5:00-8:00, Jonah to work 6:30-9:00 and from work 5:00-8:00. Those values are averaged into one score, then lightly smoothed over the neighboring cells (half weight for edge neighbors, about a third for corners). The 3 picks are chosen greedily from the lowest smoothed scores, keeping at least 1.5 miles between centers. Each pick is named from a Nominatim reverse geocode at build time, at the neighborhood level. The picks, names, scores and typical minutes are stored only inside the encrypted data, which was re-encrypted with the same share-link key. No TomTom requests were made.

## Change the boundary

Edit **`config/area.geojson`**. That file is the only copy of the polygon. Redrawing the area is an edit to this file. The application code does not contain a second copy of the boundary.

`config/settings.toml` holds the cell size, the weekday, the cache path, and the routing provider. Departure windows live in `config/commuters.toml`. Neither file holds the polygon.

The pictures in `docs/mockups/` were rendered from `config/area.geojson`. They stay as they are until someone renders them again.

Coordinates in the GeoJSON are `[longitude, latitude]`, five decimal places. The ring is counter-clockwise. The tables below are `latitude, longitude`, walked clockwise from the Ballona Creek mouth.

## Mock-ups

![Proposed area, desktop](docs/mockups/proposed-area-desktop.png)

![Proposed area, phone](docs/mockups/proposed-area-phone.png)

Orange is the proposed area on an OpenStreetMap basemap. The star is SpaceX headquarters, 1 Rocket Road, Hawthorne, at 33.92036, -118.32803, south of the area.

## What sits inside

These reference neighborhoods fall entirely inside the polygon: Venice, Marina del Rey, Mar Vista, Brentwood, West Hollywood, Hollywood, Hancock Park, and West Adams.

Hollywood here is the Los Angeles Times neighborhood whose north edge is Franklin Avenue. The Hollywood Hills neighborhood above Franklin is only partly covered.

Santa Monica's land, beach, and downtown are inside. The OpenStreetMap city relation also covers Santa Monica Bay. About 54% of that polygon is water west of the shoreline, and that water is outside the study area.

Culver City north of Ballona Creek is inside, including downtown (city hall is near 34.0211, -118.3965). Culver City south of the creek, including Fox Hills (near 33.987, -118.395), is outside. About 54% of the city polygon is on that south bank. The south edge can move if Fox Hills should be included.

## Bounding box

| | latitude | longitude |
| --- | --- | --- |
| minimum | 33.95976 | -118.53953 |
| maximum | 34.13305 | -118.30910 |

The polygon covers about 107.0 square miles. It has 162 unique vertices (163 positions once the ring is closed).

## Corners

Each row is a corner. The edge that leaves it, walking clockwise, is named in the last column. The same point is the last vertex of the previous edge.

| # | lat | lon | edge that starts here |
| --- | --- | --- | --- |
| 1 | 33.96045 | -118.45794 | Ballona Creek mouth, onto the seaward shore |
| 2 | 33.96030 | -118.45873 | Pacific shore |
| 3 | 34.03386 | -118.53709 | Link to Pacific Coast Highway at Temescal Canyon |
| 4 | 34.03582 | -118.53575 | Temescal Canyon Road |
| 5 | 34.05429 | -118.52885 | Ridge west of Brentwood |
| 6 | 34.12967 | -118.53953 | Mulholland Drive |
| 7 | 34.12293 | -118.34234 | Straight link down to Franklin Avenue |
| 8 | 34.10393 | -118.34234 | Franklin Avenue |
| 9 | 34.10583 | -118.30910 | Western Avenue |
| 10 | 34.01826 | -118.30910 | Obama Boulevard |
| 11 | 34.02189 | -118.37713 | La Cienega Boulevard |
| 12 | 34.02658 | -118.37652 | Ballona Creek, back to the mouth |

## How each side was chosen

**West.** OpenStreetMap coastline from the Ballona Creek mouth through Venice and Santa Monica to Temescal Canyon, offset about 110 meters seaward so beach blocks that end on the shoreline stay inside. A short link then runs inland to Pacific Coast Highway at the foot of Temescal Canyon Road, and the boundary follows Temescal Canyon Road up to 34.05429, -118.52885. That road ends in the hills.

**Northwest.** From the top of Temescal Canyon Road the boundary follows an open-space ridge about 0.57 mile (0.010 degree of longitude) west of Brentwood's western edge, through Temescal Ridge and Topanga State Park, up to Mulholland Drive. Palisades Drive and the Temescal Ridge Trail do not run through from Pacific Coast Highway to Mulholland. To follow Topanga Canyon Boulevard, or a specific trail, edit `config/area.geojson`.

**North.** Mulholland Drive from 34.12967, -118.53953 east to 34.12293, -118.34234. Where Brentwood tracts cross the roadway, the line sits about 150 meters (0.0015 degree) north of the tract edge, so Brentwood is fully inside. This uses the continuous crest. The separate Mulholland segment near Cahuenga, around longitude -118.33, is east of where this crest ends.

**Northeast.** A straight north–south segment, about 1.3 miles, from that Mulholland end (34.12293, -118.34234) down to Franklin Avenue (34.10393, -118.34234). To put this edge on Outpost Drive, Cahuenga Boulevard, or another street, edit the GeoJSON.

**Franklin Avenue.** The mapped avenue, shifted about 50 meters (0.00045 degree) north, from the hills link east to Western Avenue. Hollywood's north edge lies on Franklin, near latitude 34.1053, and the shift keeps that neighborhood inside.

**East.** Western Avenue, drawn as a meridian at longitude -118.30910, a few meters onto the east side of the roadway, from Franklin (34.10583) south to Obama (34.01826). The mapped centerline near Hollywood is about -118.30918 to -118.30938. Hollywood's easternmost reference point is -118.30931, on the avenue. East Hollywood, east of Western, is outside.

**South.** Obama Boulevard (former Rodeo Road) from Western Avenue west to La Cienega Boulevard. Jefferson Boulevard cuts the southeast corner of West Adams, so the south edge is Obama, which stays south of the neighborhood. The mapped Obama centerline runs from about -118.37713 to -118.31407. The boundary extends it due east, about 0.3 mile, at the east-end latitude to Western Avenue. A 0.35 mile link on La Cienega Boulevard then runs north to Ballona Creek.

**Ballona Creek.** From La Cienega (34.02658, -118.37652) downstream to the ocean, shifted about 0.0006 degree (60–70 meters) south so Venice and Marina del Rey stay inside. East of La Cienega the creek turns north and would cut off West Adams, so the boundary leaves the creek there and uses Obama Boulevard.

## People and departure windows

Edit **`config/commuters.toml`**. Each `[[commuter]]` block is one person: name, map label, workplace latitude and longitude, and that person's own windows. Adding someone is a new block, then `make refresh`. It is not a code change. The generated page file does not include the street address.

| Person | Map label | Workplace | Latitude | Longitude |
| --- | --- | --- | --- | --- |
| Aiden | SpaceX | 1 Rocket Road, Hawthorne | 33.92036 | -118.32803 |
| Jonah | LV Construction | Glendale workplace geocoded 15 December 2026 | 34.138617 | -118.266924 |
| Evan | Vesture Group | 3405 West Pacific Avenue, Burbank, geocoded 16 December 2026 | 34.188868 | -118.34808 |

The Glendale workplace was geocoded with Nominatim (OpenStreetMap way 508466812). The SpaceX coordinate was supplied with the request.

`to_work` is the morning trip. `from_work` is the return trip. The page says **To work** and **From work**. The step is 15 minutes and the end time is included.

| Person | Leaving for work | From work |
| --- | --- | --- |
| Aiden | 08:00–10:00 (9 times) | 17:00–20:00 (13 times) |
| Jonah | 06:30–09:00 (11 times) | 17:00–20:00 (13 times) |
| Evan | 08:00–10:00 (5 times, 30-minute steps) | 17:00–20:00 (7 times, 30-minute steps) |

Jonah's slider starts at 6:30 AM. Aiden's and Evan's start at 8:00 AM. All together keeps all three sliders, each on that person's own window.

For the OpenStreetMap estimate, one routing request covers a point, a person, and a direction. The quarter-hour times are filled in locally. A wider window does not add requests.

A TomTom pull, once a key exists, samples every 30 minutes and blends the quarter-hours in between. Aiden is 12 samples per point. Jonah is 13, because 6:30–9:00 adds a 6:30 sample. That is `462 × 25 = 11,550` Calculate Route calls. See `docs/PROVIDERS.md`. TomTom results are not written to the SQLite cache.

Eight morning times for one person: in that person's `to_work` table, set `end` to `09:45`, or set `include_end` to false while `end` stays `10:00`.

Eight evening times: a 15-minute step from 17:00 to 20:00 is thirteen times. Set that person's `from_work.step_minutes` to `25` and `end` to `19:55`.

`src/commute_map/slots.py` builds the lists. `make test` checks the counts. The weekday stored on each cached estimate is Wednesday (`schedule.day_of_week` in `config/settings.toml`).

## The page

Three views: **Aiden**, **Jonah**, and **Together**. The switcher is a slim bar across the top of the map. The departure sliders and the color scale sit in a bottom sheet. Tap the sheet to open it, and tap it again to collapse it back to one line. Each slider stays where you left it when you switch views.

Together paints the longer of Aiden's time at Aiden's departure and Jonah's time at Jonah's departure. The page computes that. It is not stored in the file. A tap lists each person's time and marks the longer one. It does not add a sentence that repeats the total.

The color is a smooth blend between the points, clipped to the study area, and light enough that street names show through. Short drives are dark purple. Long drives run through red and orange to pale yellow. The same scale is used on every view.

The search button looks up an address with [Photon](https://photon.komoot.io/) (OpenStreetMap, no key), biased to the Los Angeles area. Picking a result moves the map, drops a marker, and reads the same blend. A point outside the study area says so instead of inventing a time. `web/geocode.js` is the small provider interface. Nominatim is the other implementation. The public page does not call TomTom.

The badge says **Estimated** on the OpenStreetMap file. A finished TomTom file changes it to **Typical weekday traffic (TomTom)**. The rush-hour note and the blend note live under **About this data**, inside the open bottom sheet.

## TomTom storage limit

`make refresh PROVIDER=tomtom` is the typical-traffic pull. It does nothing until `TOMTOM_API_KEY` is set, and it does not call TomTom without that key.

Each finished sample is appended to `data/tomtom-checkpoint.jsonl`, and the call count sits in the file next to it. A rerun skips samples already there, so a crash or a rate limit does not repeat those calls. The command waits at least 0.2 seconds between requests (5 per second), waits 1, 2, 4, then 8 seconds after an HTTP 429, and stops before the call that would pass 15,000. It writes `web/data/commute.json` only when every sample is present. That file's badge is **Typical weekday traffic (TomTom)**.

TomTom's Calculate Route responses send `Cache-Control: no-cache`. The terms, as read for this project, restrict storing a response and serving a stored response to more than one person. The checkpoint and the page file are stored copies. Read the current TomTom terms before you commit or publish them. They are not written to `data/cache.sqlite`. The estimate on the page now is OpenStreetMap, which this project does store. Details and the 11,550-call budget are in `docs/PROVIDERS.md`. The commands for a fresh machine are in `RUN.md`.

## Cell size

The cell size is **0.48 mile** (`config/settings.toml`, `grid.cell_size_miles`). A point is kept when at least half of its square is inside the polygon. The routed point is the square's center when that center is inside, otherwise a point inside the overlapping part. Points whose nearest road is more than 0.40 mile away are left off the page, as are drives whose unscaled time is over 75 minutes (a mountain track, not a street).

The grid has **462** points at this spacing. The fetch asked the OpenStreetMap router for **1,848** drives: every point, both people, both directions. None were already cached, and every request returned a route. **442** points are drawn. Seven points were left off because the nearest road was more than 0.40 mile away (28 trips). Thirteen were left off because the unscaled drive was over 75 minutes, a mountain track rather than a street (52 trips). The color scale runs from **20** to **65** minutes. The older centroid-inside estimates below are from before this spacing.

The table below is the earlier centroid-inside estimate, at latitude 34.05 (69.0 miles per degree of latitude, 57.17 miles per degree of longitude). It counted a centroid inside the polygon, before the half-area rule and before dropping a cell with no nearby road.

| cell size | degrees latitude | degrees longitude | bounding-box grid | centroids inside |
| --- | --- | --- | --- | --- |
| 0.5 mile | 0.00725 | 0.00875 | 24 rows × 27 columns (648) | 425 |
| 0.75 mile | 0.01087 | 0.01312 | 16 rows × 18 columns (288) | 193 |
| 1.0 mile | 0.01449 | 0.01749 | 12 rows × 14 columns (168) | 109 |

## Publish the page

The source repository stays private. Publish only the built files in `web/`: `index.html`, `app.css`, `app.js`, `interpolate.js`, `geocode.js`, `vendor/`, and `data/commute.json`. Leave out `config/`, `src/`, and the cache. `config/commuters.toml` has a street address, and that address is not in the page file.

This environment can see the GitHub account `aiden-tepper` but cannot create a repository or sign in to a host. To put the page on the public internet with no card:

1. Create a new public repository, for example `aiden-tepper/commute-times`. Do not make this source repository public.
2. Copy the files inside `web/` to the root of that repository.
3. In the new repository, open Settings, then Pages, and deploy from the `main` branch at the root.
4. The address is `https://aiden-tepper.github.io/commute-times/`.

Cloudflare Pages, Netlify, Vercel, and Surge are the same situation: each one needs a sign-in this environment does not have. GitHub Pages does not ask for a payment card.

If a later run replaces `web/data/commute.json` with TomTom numbers, read the storage limit above before that file goes into the public repository.

## View the map

From the repo root:

```bash
python3 -m http.server 8000 -d web
```

Open http://127.0.0.1:8000/ . The page reads `web/data/commute.json`. Opening the HTML file by itself will not load that JSON. There is no backend.

The base map is OpenStreetMap, darkened in the page so the colors read clearly. CARTO's dark tiles now draw a watermark unless you have an API key, so they are not used.

Phone-width views are in `docs/screenshots/`: Aiden, Jonah, Together with both sliders, the bottom sheet collapsed and open, and an address search.

## Refresh

```bash
make refresh-sample
make refresh
```

`refresh-sample` fetches five spread-out cells (Venice, Santa Monica, Brentwood, Hollywood, West Adams), both workplaces, both directions, and prints the times. See `docs/SAMPLE.md`.

`refresh` fetches every missing OpenStreetMap drive and saves `web/data/commute.json`. It waits at least 1.2 seconds between calls. If the demo answers 429 after retries, the script stops and leaves the cache in place so the next run continues. `make export-json` rewrites the JSON from the cache and does not call the router.

`make refresh PROVIDER=tomtom` is the typical-traffic pull. It exits immediately when `TOMTOM_API_KEY` is unset. See the storage limit above.

## Cache

`src/commute_map/cache.py` is SQLite. A row is one tuple: provider, origin, destination, direction, weekday, and departure slot. Coordinates are rounded to five decimal places. The free-flow OSRM result is stored under the slot `free_flow`. Each clock time is a separate `modeled` row, scaled locally. A tuple that is present and unexpired is not fetched again. The default TTL is 30 days (`cache.ttl_days`). `bust()` drops every row, or every row for one provider.

The database path is `data/cache.sqlite`. It is gitignored. The committed file the page needs is `web/data/commute.json`.

TomTom results are refused by the cache. See `docs/PROVIDERS.md`.

## Routing providers

`docs/PROVIDERS.md` is the research write-up. Short version, as of 15 December 2026:

No free source that works without an account returns true historical or time-of-day traffic. The numbers in `web/data/commute.json` are OSRM's public demo (free-flow OpenStreetMap speeds) times the rough factor in `src/commute_map/providers/osrm.py`. The page says they are approximate.

TomTom Calculate Route is the traffic-aware provider that does not require a credit card (20,000 requests a month on the free tier). Its responses are `Cache-Control: no-cache`, so this project does not store them and will not bulk-fetch them. HERE Routing v8 also has time-of-day traffic, and a key requires a payment method on file. The no-card HERE plan ended 31 August 2025.

Keys go in `.env` (`TOMTOM_API_KEY`, `HERE_API_KEY`). Copy `.env.example`. `.env` is gitignored.

`get_provider(name)` in `src/commute_map/providers/` selects `osrm_freeflow`, `tomtom`, or `here`. Adding a source is a new class. The refresh script only calls a provider whose `allows_result_storage` is true.

## Tests

```bash
make test
```

That runs the unit tests for slots, the cache (including the TomTom storage refusal), provider URL shape, the grid, the commuter file, and the longer-commute rule. It does not contact a routing server. The grid test needs shapely, which `requirements.txt` lists. The cache and slot tests use the standard library.

## Map credit

Map data © OpenStreetMap contributors. The boundary was traced from the OpenStreetMap coastline, Temescal Canyon Road, Mulholland Drive, Franklin Avenue, Western Avenue, Obama Boulevard, La Cienega Boulevard, and Ballona Creek, with the offsets described above.

## Vertices

Latitude, longitude, five decimal places. Shared corners appear on both edges they join. Intermediate points follow the same road or landmark as the heading.

### 1. Ballona Creek mouth to the shore

Short step from the south-shifted creek mouth onto the seaward coastline.

From 33.96045, -118.45794 to 33.96030, -118.45873. 2 vertices.

| lat | lon |
| --- | --- |
| 33.96045 | -118.45794 |
| 33.96030 | -118.45873 |

### 2. Pacific shore

OpenStreetMap coastline from the creek mouth through Venice and Santa Monica to Temescal Canyon, offset about 110 m seaward.

From 33.96030, -118.45873 to 34.03386, -118.53709. 29 vertices.

| lat | lon |
| --- | --- |
| 33.96030 | -118.45873 |
| 33.96046 | -118.45779 |
| 33.95976 | -118.46126 |
| 33.96138 | -118.46096 |
| 33.96041 | -118.46045 |
| 33.96223 | -118.46046 |
| 33.96178 | -118.46240 |
| 33.96250 | -118.46314 |
| 33.96370 | -118.46251 |
| 33.96382 | -118.46145 |
| 33.96635 | -118.46121 |
| 33.96851 | -118.46202 |
| 33.97512 | -118.46684 |
| 33.98417 | -118.47532 |
| 33.98497 | -118.47774 |
| 33.98655 | -118.47815 |
| 33.99458 | -118.48485 |
| 34.00444 | -118.49436 |
| 34.01589 | -118.50762 |
| 34.03000 | -118.52715 |
| 34.03031 | -118.52650 |
| 34.03001 | -118.52801 |
| 34.03137 | -118.53126 |
| 34.03320 | -118.53274 |
| 34.03243 | -118.53374 |
| 34.03259 | -118.53478 |
| 34.03394 | -118.53515 |
| 34.03269 | -118.53453 |
| 34.03386 | -118.53709 |

### 3. Pacific Coast Highway at Temescal Canyon

Short link from the offset shoreline inland to Pacific Coast Highway at the foot of Temescal Canyon Road.

From 34.03386, -118.53709 to 34.03582, -118.53575. 2 vertices.

| lat | lon |
| --- | --- |
| 34.03386 | -118.53709 |
| 34.03582 | -118.53575 |

### 4. Temescal Canyon Road

Mapped Temescal Canyon Road. It ends in the hills and does not reach Mulholland Drive.

From 34.03582, -118.53575 to 34.05429, -118.52885. 9 vertices.

| lat | lon |
| --- | --- |
| 34.03582 | -118.53575 |
| 34.03791 | -118.53386 |
| 34.04548 | -118.53098 |
| 34.04730 | -118.52970 |
| 34.05250 | -118.52849 |
| 34.05463 | -118.52903 |
| 34.05690 | -118.52864 |
| 34.05547 | -118.52822 |
| 34.05429 | -118.52885 |

### 5. Ridge west of Brentwood

Not a surface street. Open-space ridge about 0.57 mi west of Brentwood, through Temescal Ridge and Topanga State Park, up to Mulholland Drive.

From 34.05429, -118.52885 to 34.12967, -118.53953. 14 vertices.

| lat | lon |
| --- | --- |
| 34.05429 | -118.52885 |
| 34.06029 | -118.51681 |
| 34.06629 | -118.52054 |
| 34.07229 | -118.52648 |
| 34.07829 | -118.52866 |
| 34.08429 | -118.52860 |
| 34.09029 | -118.53125 |
| 34.09629 | -118.53311 |
| 34.10229 | -118.53489 |
| 34.10829 | -118.53582 |
| 34.11429 | -118.53709 |
| 34.12029 | -118.53872 |
| 34.12629 | -118.53829 |
| 34.12967 | -118.53953 |

### 6. Mulholland Drive

Mapped Mulholland Drive. Lifted about 150 m north of the centerline where Brentwood tracts cross the roadway.

From 34.12967, -118.53953 to 34.12293, -118.34234. 94 vertices.

| lat | lon |
| --- | --- |
| 34.12967 | -118.53953 |
| 34.13119 | -118.53934 |
| 34.13118 | -118.53780 |
| 34.13028 | -118.53621 |
| 34.13167 | -118.53478 |
| 34.12997 | -118.53427 |
| 34.12992 | -118.53347 |
| 34.13095 | -118.53267 |
| 34.12967 | -118.53196 |
| 34.12889 | -118.52809 |
| 34.13061 | -118.52707 |
| 34.13180 | -118.51075 |
| 34.13270 | -118.50855 |
| 34.12953 | -118.50402 |
| 34.12987 | -118.50275 |
| 34.13117 | -118.50227 |
| 34.13090 | -118.50187 |
| 34.13061 | -118.50243 |
| 34.13200 | -118.50205 |
| 34.13062 | -118.50087 |
| 34.13199 | -118.49685 |
| 34.13160 | -118.49456 |
| 34.13261 | -118.49277 |
| 34.13270 | -118.49053 |
| 34.13148 | -118.48822 |
| 34.13149 | -118.47992 |
| 34.12773 | -118.47828 |
| 34.12644 | -118.47456 |
| 34.13005 | -118.47080 |
| 34.12926 | -118.46741 |
| 34.13024 | -118.46547 |
| 34.13011 | -118.46418 |
| 34.13119 | -118.46303 |
| 34.13038 | -118.46076 |
| 34.13057 | -118.45907 |
| 34.13304 | -118.45501 |
| 34.13211 | -118.45337 |
| 34.13203 | -118.44937 |
| 34.13054 | -118.44639 |
| 34.13032 | -118.44341 |
| 34.13168 | -118.43874 |
| 34.13059 | -118.43484 |
| 34.13177 | -118.43291 |
| 34.13207 | -118.43010 |
| 34.13133 | -118.42932 |
| 34.12985 | -118.42138 |
| 34.12746 | -118.41926 |
| 34.12637 | -118.41539 |
| 34.12796 | -118.41412 |
| 34.12907 | -118.41408 |
| 34.12942 | -118.40745 |
| 34.12758 | -118.40609 |
| 34.12788 | -118.40391 |
| 34.12534 | -118.40292 |
| 34.12255 | -118.39904 |
| 34.11957 | -118.39796 |
| 34.11901 | -118.39676 |
| 34.12014 | -118.39328 |
| 34.12117 | -118.39283 |
| 34.12285 | -118.39013 |
| 34.12346 | -118.38760 |
| 34.12138 | -118.38613 |
| 34.12267 | -118.38258 |
| 34.12240 | -118.38161 |
| 34.12314 | -118.38090 |
| 34.12191 | -118.37576 |
| 34.12312 | -118.37582 |
| 34.12398 | -118.37476 |
| 34.12670 | -118.37398 |
| 34.12672 | -118.37158 |
| 34.12874 | -118.37182 |
| 34.13069 | -118.37355 |
| 34.13109 | -118.37243 |
| 34.12923 | -118.36959 |
| 34.12941 | -118.36761 |
| 34.12824 | -118.36127 |
| 34.12752 | -118.36032 |
| 34.12621 | -118.36069 |
| 34.12568 | -118.35932 |
| 34.12381 | -118.35796 |
| 34.12292 | -118.35945 |
| 34.12112 | -118.35482 |
| 34.11953 | -118.35314 |
| 34.12023 | -118.34756 |
| 34.11828 | -118.34698 |
| 34.11643 | -118.34271 |
| 34.11705 | -118.34235 |
| 34.11921 | -118.34409 |
| 34.11954 | -118.34289 |
| 34.12057 | -118.34310 |
| 34.12038 | -118.34177 |
| 34.12114 | -118.34221 |
| 34.12174 | -118.34157 |
| 34.12293 | -118.34234 |

### 7. Hollywood Hills to Franklin Avenue

Straight north–south link, about 1.3 mi. Not a single named street.

From 34.12293, -118.34234 to 34.10393, -118.34234. 2 vertices.

| lat | lon |
| --- | --- |
| 34.12293 | -118.34234 |
| 34.10393 | -118.34234 |

### 8. Franklin Avenue

Mapped Franklin Avenue, shifted about 50 m north so the Hollywood neighborhood stays inside.

From 34.10393, -118.34234 to 34.10583, -118.30910. 7 vertices.

| lat | lon |
| --- | --- |
| 34.10393 | -118.34234 |
| 34.10393 | -118.35396 |
| 34.10388 | -118.34678 |
| 34.10455 | -118.34437 |
| 34.10457 | -118.33865 |
| 34.10564 | -118.33732 |
| 34.10583 | -118.30910 |

### 9. Western Avenue

Meridian a few meters east of the Western Avenue centerline, from Franklin Avenue south to Obama Boulevard.

From 34.10583, -118.30910 to 34.01826, -118.30910. 2 vertices.

| lat | lon |
| --- | --- |
| 34.10583 | -118.30910 |
| 34.01826 | -118.30910 |

### 10. Obama Boulevard

Mapped Obama Boulevard (former Rodeo Road), extended due east from its mapped east end to Western Avenue.

From 34.01826, -118.30910 to 34.02189, -118.37713. 4 vertices.

| lat | lon |
| --- | --- |
| 34.01826 | -118.30910 |
| 34.01830 | -118.32159 |
| 34.02142 | -118.33487 |
| 34.02189 | -118.37713 |

### 11. La Cienega Boulevard

Short link, about 0.35 mi, from the west end of Obama Boulevard north to Ballona Creek.

From 34.02189, -118.37713 to 34.02658, -118.37652. 2 vertices.

| lat | lon |
| --- | --- |
| 34.02189 | -118.37713 |
| 34.02658 | -118.37652 |

### 12. Ballona Creek

Mapped Ballona Creek from La Cienega Boulevard downstream to the ocean, shifted about 60–70 m south.

From 34.02658, -118.37652 to 33.96045, -118.45794. 15 vertices.

| lat | lon |
| --- | --- |
| 34.02658 | -118.37652 |
| 34.02274 | -118.37726 |
| 34.02149 | -118.37811 |
| 34.02075 | -118.37962 |
| 34.01968 | -118.38621 |
| 34.01846 | -118.38802 |
| 34.01298 | -118.39129 |
| 34.00828 | -118.39214 |
| 34.00514 | -118.39878 |
| 34.00045 | -118.40045 |
| 33.99535 | -118.40329 |
| 33.99265 | -118.40587 |
| 33.98914 | -118.41177 |
| 33.97529 | -118.43065 |
| 33.96045 | -118.45794 |

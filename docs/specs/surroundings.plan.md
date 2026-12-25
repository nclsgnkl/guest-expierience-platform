# Plan: Umgebung (temporary, delete with the last block)

Behaviour: `surroundings.md`. Layout approved: `docs/design/assets/surroundings/`. Precedents: `transit` (big download), `weather`.
Module key `umgebung`: in the catalogue since `V2`, enabled, `/umgebung`. No new menu row.
Only new dependency: `maplibre-gl` (kiosk). Image and `compose.yaml` stay as they are. `pmtiles` only cuts test fixtures;
tests of the places write their own small PBF files.
## Approach
- Map: range requests to the newest Protomaps build (`builds.json` names it), as `pmtiles extract` does: about 160 requests, 130 MB, 30 s.
  Centre rounded to 0.1°, so 7 km more each: 32 km to z15, 57 km to z13, 257 km to z8. Kiosks never call the source.
- Places: the smallest Geofabrik extracts that cover the 32 km (`index-v1.json`), at a border two or three: in Germany about 400 MB,
  seldom over 700, Austria is one file of 820. Plain Java, `protobuf-java` is there through `gtfs-realtime-bindings`.
  Prototype on a Pi 5: 513 MB in 33 s, heap under 120 MB. Both sources change daily: skipping mostly spares repeats.
- Tiles and places go into tables. Manager entries live in the module content; an addition only points at `node|way|relation/id`.
- The kiosk gets every place in one live answer (at most 900 + 100, up to 400 characters each; the kiosk stores 500,000) and what
  the manager wrote in the guest view, by the place's id: only there can texts be resolved. It filters by itself and asks for
  tiles one by one with the device token. The core asks again every 30 s: same answer, no redraw.
## Block 0: spike, throw away
- [x] MapLibre 6 in a current Chromium: panning with 1,000 markers, enlarging. The kiosk device, chosen later, must have WebGL2:
      MapLibre has no other renderer
- [x] Coarser ring for missing tiles, labels in the shipped font, lazy `import()` (library 1.0 MB, worker 0.5 MB): results in blocks 4 and 6
## Block 1: map on the box (backend)
- [x] Migration: tiles, places, state of each. PMTiles v3 reader: header, directories, Hilbert ids, neighbouring ranges in one request
- [x] Loader for both parts: own thread, one run at a time, each part replaced in one transaction, state running/finished/failed.
      Same build and area: skip. Limits for size, tiles, time and free disk; an answer without a range is an error
- Tests: rounded area, missing tile, cut-off answer, oversized, failure keeps the old map, restart while loading
## Block 2: places on the box (backend)
- [x] Choose extracts, follow the redirect to the dated file (same name: skip), download one at a time, delete each after reading
- [x] PBF reader in three passes (relations, ways, nodes); tags → our categories in one table; only named places, a place in two
      extracts once. `opening_hours`: parse the common weekday form (83 % in a sample), drop the rest
- Tests: category table, place as node, way and relation, border with two extracts, broken file, one part fails and the other is renewed
## Block 3: content, search, updates (backend)
- [x] No default source of the places: `GXP_UMGEBUNG_EXTRACTS_URL` unset means they are not loaded, no error, no retry (block 7)
- [x] `api/modules/umgebung.yaml`: GET/PUT content (position, categories, signature, additions, own places, hidden places, automatic
      updates on/off), place search, category counts, vanished places, GET state, POST update: 202; running → 409, within the hour → 429
- [x] When to load: a saved position gives a new rounded area; nightly hook after a week or without tiles, delayed by a random
      10 to 120 min. After an error 1 h, then twice as long each time up to a day: Geofabrik asks not to repeat blindly
- [x] An addition with a name, category, position, address, phone or hours, or a second one for the place → 400.
      Hidden wins over added. New data carries over an added or hidden place it lacks.
      Same category and name within 50 m is one place, whichever of its ids the manager uses
- [x] Live data: nearest 150 per category within 25 km plus all entries, each once; `guestView` changes with content and data
- Tests: an addition leaves imported data unchanged, no duplicate, additions survive an update and show its new data, hidden, vanished
  and returning place, limits, last day in the property's time zone, automatic off, parallel and repeated POST, error intervals
## Block 4: what the core must offer modules (backend and kiosk)
- [x] SPI: a module names the images it uses, so that guests may fetch them and they cannot be deleted; asset kind `PLACE`, at most 1600 px.
- [x] SPI and guest endpoint for files of a module (tiles): device role, version in the path, long private cache. `core/modules/`:
      image by id, address plus header for module files; the token itself stays in the core
- [x] A missing tile answers 404: with 204 its area stays blank. Tiles are stored gzip-compressed: send `Content-Encoding: gzip` or unpack
- Tests: image of another module or none → 404, tile without token → 401, delete guard
## Block 5: section without the map (kiosk)
- [x] Design doc from the mock-ups. To draw: badge "Partner der Unterkunft". To change: recommended first, not "nächste zuerst";
      "Natur & Aussicht" for "Wandern"; no contour lines; hours: today in the list, week and holiday note in the place. `route.*`: later
- [x] Definition, texts, filters, source line. `ready` with places or a manager's place. List: 50 rows, 50 more whenever the
      guest nears the end; full width without a map; the open place covers it, so it stays put
- [x] Place: images, hours, QR code (`qrcode-generator` is there), benefit (the kiosk's clock hides it after its last day)
- Tests: malformed answer, today's hours after midnight, recommended first in every filter, last of 1,000 places, position kept after
  "Zur Liste" and a new answer, filter change closes the place, no data with and without own places, offline, both languages, leaving
## Block 6: map (kiosk)
- [x] Set-up: detect support with `canvas.getContext('webgl2')` before the `import()`, plus `try/catch` around the constructor. Ship
      `maplibre-gl-worker.mjs` as an asset and call `setWorkerUrl`; no `maplibre-gl.css`, a few own rules suffice
- [x] One source with `sparse: true` falls back to the coarser ring; free zooming keeps the zoom limit per ring too. No glyph files:
      `text-font: ['Plus Jakarta Sans Bold', 'Plus Jakarta Sans']`, `name:de` first, other characters come from the system font
- [x] Places and clusters are map layers; HTML markers only for the property, the chosen place and recommendations
- [x] Small map: light and dark style from our tokens, home marker, clusters, selection in both directions, section per filter
      from the nearest places within 25 km only. For a chosen place outside the detailed map it zooms no closer than its ring allows
- [x] Enlarged: the same map resized, never a second one; info card, "Details", "Zur Liste"; an open place stays chosen.
      Without WebGL2 or map: block 5 as it is, nothing to enlarge. Release the map on leaving: the screen runs for weeks
- Tests: filter change, recommended place at 40 and 400 km (first view, chosen), "Details" and "Zur Liste" while enlarged,
  normal view after leaving enlarged (menu, 3-minute return), no WebGL2
- [x] Browser check at 1024 × 768 and 1280 × 832: normal, place, enlarged, no map; light/dark, de/en, box switched off
## Block 7: finish
- [ ] Source of the places (owner): Geofabrik's `robots.txt` allows `*.osm.pbf` only to `pyosmium`. Ask them for leave or choose
      another source with a list in the same format. Then set `GXP_UMGEBUNG_EXTRACTS_URL`, as a default or in `compose.yaml`, which
      hands on no `GXP_UMGEBUNG_*` yet, and do one real run: size, time, heap, places per category
- [ ] Open item before rollout, once the device is chosen: repeat block 0 (1,000 markers, enlarging, memory after an hour)
      and the browser check on that real tablet, memory over days
- [x] `module-system.md`: drop "Karten- und POI-Modul" from *Nicht enthalten*; `module-content.md`: add `umgebung`, images;
      `offline-and-staleness.md`: map parts, images; `backend/README.md`: sources, sizes, backup without tiles; `DevDataSeeder`
- [x] Core: uploaded photos are turned upright and lose their metadata. Initial bundle below its budget again
- [ ] After the review: delete this plan

Later, each with its own plan: hiking, once this module is finished (to examine, nothing decided: a Komoot connection);
card and widget "Empfehlung", jump from a place to its stop in `transit`, manager UI (until then coordinates are typed in).

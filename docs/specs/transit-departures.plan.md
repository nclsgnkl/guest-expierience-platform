# Plan: module `transit` (behaviour: transit-departures.md)

## Approach
- Module `transit` (backend `modules/transit`, `api/modules/transit.yaml`, frontend
  `modules/transit`). Stored: `{region?, stop?: {id,name,lat,lon,area?,modes?}}`; guest view
  `{stopName}`, `null` without stop. Live data is separate; content ETag polling is unchanged.
- SPI: `LiveDataModule<C> extends SectionModule<C>` with `Object liveData(C content)`. Core endpoint
  `GET /api/guest/modules/{key}/data` (role device, free-form object): 404 unless the key is a
  live module, enabled in the device room's resolved menu and configured. No outbound call inside
  a DB transaction. The core never names the module or its DTOs.
- Manager: `GET|PUT /api/manager/modules/transit`, `GET .../stops?query=`, `GET .../preview`.
- Live DTO (`preview` returns it, so it is generated): `{serverTime, asOf?, timeZone?, departures:[{id, line, mode, destination, scheduled,
  expected, cancelled, platform?, stops:[{name,time}]}]}`; no `asOf` = nothing to show.
- Config: `gxp.transit.base-url` (env `GXP_TRANSIT_BASE_URL`, default `https://api.transitous.org`),
  `gxp.transit.contact` (`GXP_TRANSIT_CONTACT`, no default). No contact = no call; search and
  preview answer 409 `transit-contact-missing`. `%test` base URL points to a closed local port.

## Transitous (MOTIS 2.11.4, checked with curl)
- JDK HttpClient, no redirects, connect 3 s, request 5 s, body cap 2 MB, `Accept-Encoding: gzip`
  (decompress yourself), `User-Agent: gxp-backend/<version> (<contact>)`. All values URL-encoded.
- `/api/v6/stoptimes?stopId=&center=lat,lon&radius=50&n=30&fetchStops=true&withAlerts=false`
  (center is the fallback if the id changes; then `place.name` is "center", so use the stored name).
- Fields: `stopTimes[]`: `headsign` (else `tripTo.name`), `displayName`, `mode`, `cancelled ||
  tripCancelled`, `pickupDropoffType` (drop `NOT_ALLOWED` unless cancelled), `tripId`, `place.{scheduledDeparture,
  departure,scheduledTrack,track,tz}`, `nextStops[].{name,arrival}` (experimental: optional).
- Search: `/api/v1/geocode?text=&type=STOP&numResults=10&language=de`, with a region add
  `place=lat,lon&placeBias=10` (region: same endpoint, `type=PLACE`, first hit). Result `id,name,
  lat,lon,modes,areas[]` (area = admin levels 8 and 6). Unknown stop: 404 `{"error":…}`.
- Test case: "Pentling Ortsmitte", `de-DELFI_de:09375:20005:0:1` (48.983227, 12.058329).

## Cache
In memory, keyed by stop. Fetch on demand if the last attempt is older than 120 s, single flight
(others get the held state). Failure keeps the old result; 429 waits `Retry-After`, else 10 min.
Result older than 12 h is dropped. Drop past departures (`expected` < now - 30 s) on every answer.

## Steps
### 1 Backend module
- [x] Contract fragment (tag `manager-module-transit`), root paths, `./mvnw verify`, client
- [x] `V12__transit_menu_entry.sql` like V8: `transit`, `phosphorBus`, `/transit`, sort 6,
      Abfahrten/Departures, disabled at property scope
- [x] Client, cache, control, boundary; config; input bounds (id/name/query length, lat/lon range)
- [x] Tests against a fake server (`com.sun.net.httpserver`), never the real API: search, save,
      parsing (delay, cancel, no route), cache/TTL, failure/stale/429, no contact, no token
### 2 Backend live path
- [x] SPI interface, host `liveData(key)`, guest endpoint in contract, `GuestControl`
- [x] Tests: 404 for disabled/unconfigured/unknown with zero outbound calls; admin token refused;
      a throwing module does not leak content into logs
### 3 Frontend host support
- [x] `module-api`: optional `live.parse`; component input `live = {data, receivedAt, failed}`
- [x] `core/guest` service: fetch on open, then every 30 s while shown, last result in memory;
      404 clears it; 401 clears it and calls `handleUnauthorized()`
- [x] `section-host` passes `live` only to live modules, stops polling on leave; tests
### 4 Screen
- [x] `modules/transit` (definition, parser, texts, component), add to `MODULES`, register
      `phosphorBus`. Under the h1: stop name, stale line; a one-row chip filter (swipes sideways);
      two glass panels: departures (about 6 rows visible, line badge, destination + mode, time)
      and route of the selected row (hidden without stops). Attribution line below.
- [x] Targets >= `--size-touch-min`; own 10 s tick; time = `now + (serverTime - receivedAt)`;
      stale if `failed` or `asOf` > 5 min; selection/filter fall back when their target is gone
- [x] Tests: countdown/day labels, pass-through filter, past removal, cancel, states
### 5 Verify and finish
- [x] Real browser 1024x768, light/dark, de/en, long names, no page scroll (`tools/measure.mjs`)
- [ ] With a contact set: end to end for the test case in daytime (realtime delays visible?);
      end to end checked at night, delays still unverified
- [x] `backend/README.md` + `compose.yaml`: the two env vars; in `module-content.md` update the
      list of existing modules; dev seed with the test case stop
- [ ] After review: delete this plan

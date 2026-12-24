# Plan: Wetter (temporary, delete with the last block)

Behaviour: `weather.md` · Design: `docs/design/screens-inhouse/weather.md` + mock-up. Precedent: `transit`.
Module key `weather`. No new dependency (icon libraries were looked at, see the design), no infrastructure change: JDK `HttpClient`,
`java.util.zip`, StAX.

## Source (checked live on 2026-12-24)
- Forecast: `https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/single_stations/<ID>/kml/MOSMIX_L_LATEST_<ID>.kmz`:
  zip (18 KB) with one KML (350 KB, ISO-8859-1), new every 6 h, 247 hourly steps (UTC), `-` = missing. `If-None-Match` → 304, unknown station → 404.
- Read `IssueTime`, `TimeStep`, and per `dwd:Forecast elementName`: `TTT` (K), `ww`, `Neff` (%), `R101` (%), `FF`, `FX1` (m/s).
- **Hour slot H = temperature and wind of step H, but `ww`, `Neff`, `R101`, `FX1` of step H+1** (they describe the hour that ends there).
- `ww` 0–3 says nothing about clouds: then `Neff` (< 12.5 clear, < 56.25 partly, < 87.5 cloudy, else overcast). Codes → condition: design doc.
- Stations: `https://www.dwd.de/DE/leistungen/met_verfahren_mosmix/mosmix_stationskatalog.cfg?view=nasPublication`: fixed width, ISO-8859-1,
  300 KB, 5649 rows. ID = columns 1–5, right-aligned, 3–5 of `[A-Z0-9]`. **LAT/LON are degrees.minutes** (49.02 = 49°02′; `-0.31` is negative, `.60` occurs). Names are mostly upper case with `ae` for `ä`, some with real umlauts (Latin-1, though the header says UTF-8), cut at 20.

## Block 1: menu entry, content, station search (backend)
- [x] `V17`: catalogue row `weather`, `phosphorCloudSun`, `/weather`, sort 7, labels, disabled at property scope (as `V12`)
- [x] `api/modules/weather.yaml`: GET/PUT content (`station` {id, name, lat, lon, elevation}, `place` 1–60 characters; both or neither),
      GET `stations?query=` or `?lat=&lon=` (max. 10 of {`station`, `distance` in km with coordinates}; only `station` is stored); tag, root paths; `./mvnw verify`, commit the client
- [x] Catalogue in memory for 7 days, loaded on search, size and time limits; not loadable → 503 `weather-stations-unavailable`
- [x] Station id validated by pattern: it becomes part of an address. Coordinates searched for are neither stored, sent nor logged
- [x] `gxp.weather.stations-url` with the default in code; `%test` and the pom point at a closed port
- Tests: degrees.minutes incl. `-0.31` and `.60`, right-aligned id, umlaut query finds `MUENCHEN`, nearest first; one of query/coordinates required;
  source down → 503; id with `/` or `..` refused; half content refused; no coordinates in the log. Extend the tests that list modules
  (`FirstRunSeedTest`, `CatalogueExpansionTest`, `MenuFixtures`, the `security` package)

## Block 2: forecast (backend)
- [x] `V18` `weather_forecast`, one row: station, etag, issued_at, checked_at (last attempt, failed or not), error, hours `jsonb`
- [x] `gxp.weather.forecast-url` as `stations-url` in block 1 (properties, pom, `DevDataSeederTest`)
- [x] Loader: own daemon thread, one run at a time, 60 min / 10 min after an error, conditional GET, 2 MB packed / 10 MB unpacked, no DTD or external entities; logs name the class of an error only
- [x] A new run keeps the stored hours since local midnight that it no longer has (unless they are from a forecast older than 48 h); a changed station drops everything and loads at once
- [x] SPI: a small interface for the property's time zone, implemented by the host (`PropertyControl` has it; `liveData` has no `ModuleContext`)
- [x] `WeatherLiveDto`, registered at the root as `TransitWidgetDto` is: serverTime, loading, issuedAt, timeZone, `hours` {time, temperature, condition, precipitation, wind, gust}, sun {date, sunrise, sunset}; after 48 h without hours.
      `hours`: every hour as an instant, without gaps, from local midnight today to the end of the run; an unknown value is null, not a missing hour
- [x] Sunrise and sunset from the station's coordinates (none in polar regions); `LiveDataModule` and `WidgetModule` (`forecast`, „Wetter heute“ / "Weather today", no settings) give the same answer:
      the kiosk cuts the widget's steps out of `hours` itself, because they move on with the clock offline; no request waits for a load; GET `forecast` status
- [x] `DevDataSeeder`: `10776 REGENSBURG` (49.0333, 12.1, 365 m), place Pentling, entry enabled, widget first; backend README
- Tests: slot shift, missing values, unknown `ww`, broken zip/XML, entity in XML, oversized, 304, 404, error keeps the old one, 48 h, merge over a run change and midnight, both DST days, sun times against published ones, one load for many callers, restart, station change during a load

## Block 3: pictures and kiosk logic
- [x] `phosphorCloudSun` in `registered-icons.ts`; roles of the design in `tokens.css` (raw values as primitives) and `tokens.md`
- [x] `modules/weather/`: one component for picture and symbol, parts and shapes from the mock-up ("Bilder"), gradient ids unique per instance
- [x] Definition (`parse` never throws, `pending`, `ready` = has an hour from now on), texts, one pure file for now, hint, steps, days, night, age
      (`WEATHER_MODULE` is complete but for `component` and stays out of `modules/index.ts` until block 4)
- [x] Widget steps: next full hour + 0, 3, 6, 9 h as **instants**, labelled in the property's time; condition = heaviest of the three hours
      from there, night by the step's own hour; an hour the run does not have counts as unknown
- Tests: every condition has a picture by day and night; the hint's four cases and midnight; steps across midnight, both DST nights, at
  :00 sharp, with nulls and at the end of `hours`; day symbol, today's remaining hours, missing high/low, −0 → 0°, 12 h and 48 h by
  the clock while offline, malformed answers, both languages

## Block 4: widget
- [ ] Core: optional `icon` in `WidgetDefinition`, drawn by the widget frame before the title; nothing changes for widgets without one
- [ ] List `WEATHER_MODULE` in `modules/index.ts`; it needs a `component`, so add the section's in an empty first form, block 5 fills it
- [ ] Widget `forecast`, height 21, after the design; symbols of the steps named for screen readers
- [ ] Browser: 1024 × 768 and 1280 × 832, light/dark, de/en, with Departures, with the offline pill; beside `weather-card-*` and the AI image
- Tests: hint only when precipitation begins or ends, "–" for an unknown step, source in every state with data, expired state

## Block 5: section
- [ ] Screen after the design: now, days, course, sources; day choice kept over refreshes, moves on at midnight
- [ ] Browser: `/weather` in `tools/measure.mjs`, as block 4 and against the real source; contrast; a rebranded secondary colour
- [ ] Delete this plan
- Tests: choosing a day, back to today after leaving, expired state, accessible names, nothing locked offline

## Overlap with `feature/transit-stop-no-data`
Only generated files: `packages/api-client/.openapi-generator/*.sha256` (it deletes `openapi.yaml-null.sha256`). Resolve by `./mvnw verify`, not by hand.

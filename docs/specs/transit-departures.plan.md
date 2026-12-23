# Plan: several stops (delete when done)

Behaviour: `transit-departures.md`. Look: variant A of `/tmp/gxp-mockups/transit-stops.html`
(PNGs beside it), but without next departures in the stop list.

## Approach
- Content `stops` (ordered, max 8) replaces `stop`. V12 is not on `main`: edit it, no data
  migration; a database that ran the old V12 must be recreated.
- Guest stop key: short hash of the stored name, lat, lon. Never a GTFS id. Two entries with the
  same name within 500 m are rejected; a platform claimed twice belongs to the earlier stop.
- One timetable, each trip once, platform ids per stop (resolved at load, as today). Persist the
  stop keys the trips were filtered for: a new stop can already be found on the way of old trips
  and would otherwise show only part of its departures.
- "Two platforms in a row: only the leaving one" applies per stop, not to the union.
- A departure id includes its stop: neighbouring stops can share trip and minute.
- One board over all stops; a request filters it by `stops`, then `from`/`to`. Destinations and
  lines are held per stop. Realtime: one fetch for all trips.
- Guest filter `stops:<key>,<key>`: absent = first; unknown, repeated or more than 8 keys = 400
  without quoting them. The kiosk omits it for the default and sends keys in list order.

## Block 1: backend, list and import
- [x] Contract: content `stops`; status gains the names of stops without data.
- [x] PUT validation; one reload when the set changes, none on reorder; empty list removes all.
- [x] One download, import filtered to all stops; removed stops' trips go with the reload. Some
      stops unknown: switch over with the rest; none known: keep the old timetable.
- [x] V12, store and state for several stops. Guest view and live data still serve the first.
- [x] Dev seed: Pentling Ortsmitte plus two neighbours, taken unchanged from the stop search;
      seeder test; setup steps in `backend/README.md`.
- [x] Check an 8-stop load incl. busy ones against the trip and stop-time limits (totals) and
      memory on the Pi; raise only as measured.
- [x] Tests: add, remove, reorder, partly and wholly unknown, failed load keeps the old stops.

## Block 2: backend, guest data (with the minimal frontend parse)
- [x] Guest view `stops: [{key, name}]`; live answer `stops: [{key, lines}]` (all stops, sorted
      naturally), departures carry `stop`; preview merges all stops.
- [x] `stops` filter; destinations of the selected stops; no `asOf` when none of them has data.
- [x] Frontend parses the new view and answer and shows the first stop as today.
- [x] Tests: filter rejects, merge order, same trip twice, adjacent configured stops, one missing.

## Block 3: kiosk, choosing
- [x] Heading switch (two or more stops) with overlay as in the filters; also while loading or
      unavailable. Rows: checkbox (touch size, stays open) and name with lines (only it, closes);
      "Alle Haltestellen" and "Fertig"; unchecking the last one nudges. List scrolls in itself.
- [x] Label: name; several selected "A, B, C", cut off with "…" when too long; all selected
      "Alle Haltestellen". The stale warning keeps its width beside it, so the heading shortens
      first; one stop: as today.
- [x] Selection lives in the component (leaving resets it); a content change drops removed keys,
      none left = first. A change clears the tapped trip and keeps the start time.
- [x] Keep the direction across the change; clear it once an answer with `asOf` lacks it. Keep
      the last lines while an answer has none. Spinner and animations unchanged.
- [x] Tests: the queries sent, last checkbox, "Alle" back to first, direction kept or cleared.

## Block 4: kiosk, rows and route panel
- [x] More than one selected: row meta "ab <stop> · Steig n" (Gleis on rails) instead of the
      mode; "endet früher" and arrival stay.
- [x] Route panel: mode beside line and destination and "ab <stop> · Steig n, time" (or
      "fällt aus"), both always, also with one stop. Texts de/en.
- [x] Update `docs/design/screens-inhouse/transit.md` and screenshots; check in a real browser at
      1024 × 768, light and dark: 1 and 8 stops, long names, with the stale warning.

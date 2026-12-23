# Screen: Departures (`transit` module) — in-repo design

**Tokens:** [../tokens.md](../tokens.md) · **Behaviour:** [../../specs/transit-departures.md](../../specs/transit-departures.md)
**Source:** designed in-repo, no Figma counterpart. The owner waived the mockup approval.
**Screenshots:** [../assets/transit/](../assets/transit/), 1024 × 768 (one at 1280 × 832),
`transit-<state>-<light|dark>.png`, taken from the built screen. `real` is a live answer at night;
the other states reshape such an answer. The CSS of the module is the reference for values.

## Layout

The section host renders the frame and the `<h1>` as for [info.md](info.md). The module fills the
rest of the content area, blocks `--space-4` apart:

1. **Head:** stop name (`--text-board`); beside it, only when stale, `phosphorWifiSlash` and the
   warning in `--color-status-warning`.
2. **Filter** (only with two or more destination stations): "Wohin?", the chip "Alle" (fixed),
   then one chip per station, under the longest of its destination names, in one row that swipes
   sideways, alphabetical. Chips are pills at least
   `--size-touch-min + --space-3` high, labels at most two lines. The chosen one is solid
   (`--color-badge-*`).
3. **Board:** two glass panels side by side, `--space-4` apart, filling the height; each scrolls in
   itself.
   - **List** (`flex: 1`): one button per departure, at least `5.25rem` high, `--color-divider`
     between them. Line badge (`5.5rem`, solid) · destination (`--text-board`, two lines) over mode,
     platform, „endet früher“ and, under a filter, arrival at the destination (`--text-body-lg`, secondary) · time,
     right-aligned (`--text-h1`) over day, „früher“, struck-through timetable time and departure time. The
     chosen row has a 2px `--color-text-primary` border on `--fill-row-selected`.
   - **Route** (`21rem`): "Weiterer Weg", line and destination, then time and stop name per call;
     a changed time has the struck timetable time below it, an early one „früher“ below the name.
     The sought destination is a solid bar.
4. **Sources** line, `--text-label` secondary: data basis, source, licence, "filtered".

## Time column

| Case | Large | Small |
|---|---|---|
| under 60 min | `in 4 min`, `jetzt` | departure time |
| later | `14:35` | `morgen` / weekday, if not today |
| realtime, as planned | as above, in success colour | plus `pünktlich`, success colour |
| delayed | as above, in warning colour | plus timetable time struck through |
| early | as above, in early colour | plus `früher` and timetable time struck through |
| early and left | reported time of day | as early; the whole row secondary colour, badge outlined; never preselected |
| cancelled | `Fällt aus`, danger colour | timetable time struck through; destination struck, badge faded |

Without realtime for the departure the time stays in the text colour. The colour is on the large
time and the departure time beside it; "pünktlich", "früher", "Fällt aus" and the struck time say
the same without it. An old answer (warning in the head) shows no `pünktlich`.

Arrival (under a filter) and route calls follow the same rule for delayed and early, never green:
arrival in the line under the destination (colour, struck time, „früher“). On the solid bar of the
sought destination no status colour holds: badge text, struck time and word remain.

Minutes are whole minutes left, rounded down. "Gleis" for rail modes and trams, "Steig" otherwise.

## States

| State | Screen |
|---|---|
| departures | filter, list, route |
| no trip with a known way | list alone, full width |
| chosen trip without a known way | route panel says so (no layout jump) |
| no departures | one panel: "Zurzeit keine Abfahrten." |
| older than 5 min or request failed | warning in the head, list stays |
| before the first answer | "Abfahrten werden geladen …" |
| no data, older than 12 h, or stale with nothing left | "Abfahrten gerade nicht verfügbar" |
| no stop stored | the existing section placeholder |

Texts (de/en) are in `frontend/src/app/modules/transit/transit.texts.ts`. No motion.

# Screen: Departures (`transit` module) — in-repo design

**Tokens:** [../tokens.md](../tokens.md) · **Behaviour:** [../../specs/transit-departures.md](../../specs/transit-departures.md)
**Source:** designed in-repo, no Figma counterpart. The owner approved mockups of the filters and of
the stop choice.
**Screenshots:** [../assets/transit/](../assets/transit/), 1024 × 768 (one at 1280 × 832),
`transit-<state>-<light|dark>.png`, taken from the built screen against a made-up timetable,
some states by reshaping its answers. The CSS of the module is the reference for values.

## Layout

The section host renders the frame and the `<h1>` as for [info.md](info.md). The module fills the
rest of the content area, blocks `--space-4` apart:

1. **Head:** stop name (`--text-board`). With two or more stored stops the name is a button
   (`--size-touch-board`, reaching into the space around it) with a round `phosphorCaretDown`,
   turned while open: the chosen names as „A, B, C“ or „Alle Haltestellen“, on one line, cut with
   „…“. It stays in every state. Beside the name "In der Umgebung zeigen" (the pill of
   `module-link.component.ts`); names give way to it.
   - **Stop choice** (`30rem`, as the filters' popovers): „Alle Haltestellen“ with a box (dash when
     several but not all), then per stop in stored order a box (`--size-touch-board` wide) and a
     button with the name over its line numbers as small badges (cut at `6rem`), or „Keine Daten“ (`--text-body`,
     `--color-text-secondary`) without data; chosen rows on `--fill-row-selected`. The list scrolls in itself. Below it „Mindestens eine Haltestelle bleibt
     gewählt.“, which turns `--color-status-warning` and shakes when the last box is tapped, and
     „Fertig“. The name shows only that stop and closes; boxes and „Alle“ leave it open.
2. **Filters:** three pills, `--size-touch-board` high: "Linie" (`phosphorBus`, only with two or
   more lines), "Richtung" (`phosphorMapPin`, only with two or more destination stations; both
   counted before the other narrows them) and "Ab jetzt" (`phosphorClock`), each with a caret. A set
   one is solid (`--color-badge-*`), says its choice ("Linie" or "Richtung" small above the name; "Ab heute, 14:30", "Ab Fr., 25.12., 08:00")
   and has a `phosphorX` behind a hairline that removes it. They always stay in one row: a line's
   name is cut with "…" at `14rem`, the station's at `22rem` or earlier when the row is full; the
   start time never is.
   Their popovers open below, on `--color-surface-popover`; a tap outside or Escape closes.
   - **Linked:** with a line set, "Richtung" lists only its directions, and the other way round. A
     hint under the popover's heading says so ("Nur Richtungen der Linie 19", "Nur Linien Richtung
     Hauptbahnhof"; `--text-body`, `--color-text-secondary`, long names wrap). It stays put while the
     list scrolls, is no option, and describes the dialog to a screen reader. Where the answer does
     not say what goes together, the list is whole and has no hint.
   - **Line** (`26rem`): the lines of the chosen stops in natural order (2 before 10), otherwise as
     the direction; long names wrap.
   - **Direction** (`26rem`): the stations alphabetically, one row each, under the longest of
     their names; the chosen one solid with `phosphorCheck`. The list scrolls in itself.
   - **Start time** (`36rem`): "Heute", "Morgen", "Anderer Tag" (unfolds the six further days; a
     chosen one names it), then all 48 half hours in eight columns, past ones faded and disabled,
     as is the hour the clocks skip. One tap applies.
3. **Board:** two glass panels side by side, `--space-4` apart, filling the height; each scrolls in
   itself.
   - **List** (`flex: 1`): one button per departure, at least `5.25rem` high, `--color-divider`
     between them. Line badge (`7rem`, solid; a long name is cut with "…") · destination (`--text-board`, two lines) over mode
     (with several stops chosen „ab <Haltestelle>“ instead), platform, „endet früher“ and, under a direction, arrival at the destination (`--text-body-lg`, secondary) · time,
     right-aligned (`--text-h1`) over day, „früher“, struck-through timetable time and departure time. The
     chosen row has a 2px `--color-text-primary` border on `--fill-row-selected`.
   - **Route** (`21rem`): "Weiterer Weg", line badge with the whole name beside, or if that is long above, destination over mode; „ab
     <Haltestelle> · Steig n, 14:02“ (`--text-body`, stop and time bold; the time coloured, struck
     and „früher“ as in the list, or „fällt aus“), also with one stored stop; a divider; then time
     and stop name per call; a changed time has the struck timetable time below it, an early one „früher“ below the name.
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
the same without it. An answer older than 5 minutes shows the timetable's times like a departure
without realtime; „Fällt aus“ stays.

Arrival (under a direction) and route calls follow the same rule for delayed and early, never green:
arrival in the line under the destination (colour, struck time, „früher“). On the solid bar of the
sought destination no status colour holds: badge text, struck time and word remain.

Minutes are whole minutes left, rounded down. "Gleis" for rail modes and trams, "Steig" otherwise.

## States

| State | Screen |
|---|---|
| departures | filters, list, route |
| no trip with a known way | list alone, full width |
| chosen trip without a known way | route panel says so (no layout jump) |
| no departures | one panel, filling the height: "Zurzeit keine Abfahrten.", under a filter "Keine Abfahrten für diese Auswahl." |
| filter or stops just changed | filters; both panels stay at full size, each with the spinner, the list's saying "Abfahrten werden geladen …"; the list stands alone if it did before |
| filter set, loading or not available | the filters stay above the panel |
| line set, no departures, and a chosen stop without data yet whose timetable the box loads | as "filter or stops just changed" |
| before the first usable answer: loading, not available | the app's own, for every module ([module-system.md](module-system.md) → *States*) |
| the chosen stop has no data, another one has: the box loads the timetable | as "filter or stops just changed", for as long as the load runs |
| the same without a load; or an old or unrepeated answer with nothing left | "Abfahrten gerade nicht verfügbar" |
| the box cannot be reached | list and route stay without a notice of their own, controls locked ([module-system.md](module-system.md) → *Without the box*) |
| no stop stored | the existing section placeholder |

Texts (de/en) are in `frontend/src/app/modules/transit/transit.texts.ts`.

## Motion

Durations and easings: the `--motion-*` tokens. The panels stand still; what was in them slides
down and fades, then the new content settles in from above. The spinner
(`core/modules/loading-spinner.component.ts`) shows only after `LOADING_DELAY_MS`, so a
fast answer has none; once shown it stays at least `LOADING_MIN_MS`, and the new content waits for it. A filter pill eases to its new width and colours, its label fading in.
Under reduced motion everything changes at once and the spinner stands still.

# Screen: Module system (cards, widget column, loading, back) — in-repo design

**Tokens:** [../tokens.md](../tokens.md) · **Behaviour:** [../../specs/module-system.md](../../specs/module-system.md),
[../../specs/offline-and-staleness.md](../../specs/offline-and-staleness.md)
**Source:** designed in-repo, no Figma counterpart. The owner approved the mock-up.
**Mock-up:** [../assets/module-system/module-system-mockup.html](../assets/module-system/module-system-mockup.html),
interactive, runs offline from the checkout; its CSS is the reference for values not listed here.
**Screenshots:** same folder, taken from the mock-up: `module-system-<state>[-1280]-<light|dark>.webp`,
1024 × 768 or, with `-1280`, 1280 × 832. "Abfahrten" is a real widget; Wetter, Musik, Ausflüge, Müll
and Licht are only examples of heights and fields.

## Home layout

Heading, artwork and vertical positions as in [../screens/home.md](../screens/home.md). Between the
card row and the column lies `--space-5`; four cards always fit beside it, so the widths do not
depend on how many there are.

| Element | Value | 1280 × 832 | 1024 × 768 |
|---|---|---|---|
| card | `--size-home-card` × `--size-panel` | 180 × 196 | 144 × 157 |
| card row, four cards | `--space-4` between them | x176…932 | x141…746 |
| widget column | `--size-widget-col` | x948…1248 (300) | x758…998 (240) |
| column top | `--space-3` below status bar, pill or banner | y76 / 108 / 154 | y61 / 87 / 124 |
| column bottom | the sidebar's bottom edge | y808 | y749 |

A card title has one line, a description two of about 16 characters beside the arrow. The house
artwork stays in its place and runs behind the column.

## Widget frame

- Surface `--color-surface-widget`, `--border-glass`, `--blur-glass`, `--radius-lg`,
  `--shadow-widget`; `--space-4` between widgets. The surface is more opaque than the cards' glass, in
  dark far more, because the artwork lies behind it.
- Header `max(3rem, 44px)` high: title (`--text-status`, 800, one line, `--space-5` from the left), before it
  a glyph if the module names one (`1.375rem`, `--color-icon-active-end`, so far only weather), then
  `phosphorGearSix` (settings) and `phosphorArrowRight` (into the section), `--size-icon-xs` each.
- Body: `--space-5` at the sides, `--space-4` below. It is no touch target.
- Heights are the module's, in `rem`, at most the column's.

**Departures** (`21.75rem`): the stop's name (`1rem`, 700, one line, cut with "…"), "Linie, Ziel"
and "Planzeit" as column heads (`--text-label`, secondary), then three rows of equal height with
`--color-divider` between them: line badge (`--color-badge-*`) left, time (`1.25rem`, 800) right,
destination (`1rem`, 700, two lines) below over the full width.
Without a departure a sentence stands under the stop's name: "Keine Abfahrten für diese Auswahl.", or
"Gerade nicht verfügbar" when this stop has no data or, offline, all stored departures have left.
The jump opens the section with the widget's stop, offline with the stored basic view (first stop).

## Column

- Scrolls and snaps with a widget at the top edge. After the last widget there is as much empty
  space as the first widget from which the rest fits needs to snap to the top; the owner accepted
  how empty the column can look there.
- **More below:** only when not everything fits, a strip of `1.75rem` lies under the column with
  `phosphorCaretDown` and "3 weitere" (`--text-status`), the number of widgets not fully visible. It
  tells even when the heights work out exactly; at the end its text disappears, the strip stays.
  It is not a button. The cut widget also fades out over `3rem`.
- The fade is a mask on the widget itself. On the column it would switch off the blur of the glass.
- A widget's own list scrolls only while the widget is fully visible; before that a swipe on it
  moves the column. Lists that go on fade out at the bottom (`2.5rem`).
- The column's scroll box is `--space-7` wider on both sides, so that shadows are not cut off; that
  margin takes no touches.

## Settings side

The same for every widget: `--color-surface-popover`, the widget's title, the fields, "Fertig". No other
button, no icons.

- **While the settings load:** title and "Fertig" are there already, between them the loading state of
  a widget (*States*). "Fertig" then only turns back. A widget too low for that grows for it. The
  settings fade in (`--motion-duration-medium`) and the widget grows to fit them.
- Fields `--space-6` apart, label `--text-body` 800. "Fertig": full width, solid (`--color-badge-*`),
  `--radius-md`; while saving it shows a spinner instead of its text.
- **Toggle:** label left, switch right; the whole row is the target. On is solid.
- **One of several:** rows with `phosphorRadioButton` / `phosphorCircle`; **several:** rows with
  `phosphorCheckSquare` / `phosphorSquare`. The chosen row is solid (`--color-badge-*`).
- Options of at most four characters (lines) stand as tiles, four in a row, without a glyph.
- **Several:** below the label "3 gewählt". With nothing chosen the field's own hint stands there
  ("Keine gewählt: alle" for the lines). The module supplies it, because empty does not mean "all"
  everywhere; without a hint it says "0 gewählt".
- **Growth:** free space below is used first; otherwise the widget grows by half upwards and half
  downwards, shifted so that it stays fully visible. If the column is not high enough, the fields
  scroll between title and "Fertig" (8 stops with many lines).
- **Dependent field** (departures: "Haltestelle", one of several with names over up to three lines,
  above "Linien"): a tap changes the other field's options, its hint and the widget's height at once.
  The top edge stays, so that the tapped row does not move away; only when there is no room left
  below does the widget move up. Choices the new stop does not have are not shown or counted and
  return with the earlier stop. A choice with one option and a field without any are absent.
- The other widgets are inert, their content at 45 % opacity.
- **Notice** after an error: a strip at the bottom of the front, `--color-surface-popover`,
  `--radius-md`, `phosphorWarning` in `--color-status-warning`. It covers what lies there for 6 s.

## States

| State | Widget | Section |
|---|---|---|
| loading | spinner (`1.75rem`) over "Wird geladen …" | one glass panel over the whole content area, spinner (`--size-spinner`) and text (`--text-board`) |
| not available | `phosphorCloudSlash`, "Gerade nicht verfügbar" (700) | the same panel, plus the sentence that it returns by itself |
| reloading (after a changed choice) | the module's: header, stop name and column heads stay, a smaller spinner (`1.375rem`) **without text** stands in place of the departures | the module's |
| no content | `phosphorCircleDashed`, "Noch nichts eingerichtet" (400, secondary), **no settings icon** | the existing section placeholder |

Every spinner that waits for content appears after 400 ms and then stays at least 400 ms
(`LOADING_DELAY_MS`, `LOADING_MIN_MS`); until then its place is empty. The section keeps its title.
A widget keeps its height and header in every state; below `11rem` glyph and text stand side by
side.

## Without the box

The pill or banner says why ([connection.md](connection.md)); widgets and sections show their stored
data and add no notice of their own. What needs the box is locked, everywhere in the same way:

| Part of the control | Locked |
|---|---|
| text and symbol | `--color-text-secondary`, no opacity |
| symbol that names the function (gear, pin, clock) | struck through from top left to bottom right, as `phosphorWifiSlash` in the pill: line `1.3em` × `.08em`, the glyph cut away `.11em` on both sides |
| surface or outline (pill, row, tile, switch, checkbox, the circle around a caret or "×") | dashed outline `--border-disabled`, no solid colour, no shadow. Directly on the page background the glass stays, else the text is not readable in light |
| chosen row, tile, switch or box | additionally `--color-disabled-fill`; radio and check glyphs stay |

- It is an `outline`, so no size changes and nothing moves when the lock comes or goes. The controls
  have `disabled`; a tap does nothing.
- It differs from the widgets beside an open settings side: those are dimmed as a whole (45 %), here
  only the control changes and the content keeps its full strength.
- **Widgets:** only the settings icon is locked, the jump beside it is not.
- **Departures section:** the circle around the stop name's caret and the filters are locked, the name
  itself is not dimmed. Free is what leads to the basic view: the "×" of the only filter (then a solid
  circle, `--color-badge-*`, in the locked pill), and the first stop in the list of stops, which
  therefore still opens when another stop is chosen. Departures can be tapped.
- **Settings side open when the connection breaks:** all fields are locked and keep what was chosen;
  "Fertig" turns back and, if something was changed, shows "Nicht gespeichert".
- **Recovery:** the locks disappear at once, without a tap. In the section nothing moves; on Home the
  column glides to its new top (`--motion-duration-medium`, `--motion-ease-out`), as when the pill
  comes. Scroll position, chosen row and open settings stay.

**Back** (`section-back`): a glass pill with `phosphorArrowLeft` and "Zurück" at the left edge of the
content, level with the status bar. It lies in the free band above the title, so nothing moves.

**Jump to another section** (`module-link.component.ts`): a glass pill, `--size-touch-min` high, with the label and
`phosphorArrowRight`.

## Touch targets

At least 44 × 44 px in both sizes, also where the glyph is small: `max(--size-touch-min, 44px)` for
header icons, options, toggles, "Fertig" and "Zurück" (`--size-touch-min` alone is 35px at 1024).

## Motion

| What | Duration | Course |
|---|---|---|
| open settings | `--motion-flip` (450 ms) | `--ease-flip`; turns by 180° around the vertical axis (perspective `75rem`), **at once on the tap**, without waiting for the settings. The widget grows and the others move as soon as the settings are there: during the turn in the same time and course, after it as below |
| close settings | the same | **the exact reverse: turns back from 180° to 0° while it shrinks** and the others return |
| other options in an open settings side | `--motion-duration-medium` | `--motion-ease-out`; height, and the shift upwards if there is one |
| new departures after reloading | the same | fade in |
| column when the pill or banner comes or goes | the same | `--motion-ease-out`, the whole column shifts |
| return to the top | 250 ms, whatever the distance | ease-in-out; snapping off, the column takes no touches |

- **Closing is animated in every case:** after "Fertig", after an error while loading or saving and
  after 3 minutes without a touch. If the settings turn out to be unavailable during the turn, the
  widget turns back from where it is. In the last case the return to the top starts when the widget has
  turned back.
- At rest neither side is transformed, so text stays sharp and the blur works. Closing therefore
  has to be put at 180° without a transition first; otherwise it turns from 0° to 0° and only the
  height moves.
- With `prefers-reduced-motion` all of these happen at once.

## Texts

| de | en |
|---|---|
| Wird geladen … | Loading … |
| Gerade nicht verfügbar | Not available right now |
| Sobald es wieder geht, erscheint der Inhalt von selbst. | The content appears by itself as soon as it is available again. |
| Noch nichts eingerichtet | Nothing set up yet |
| {n} weitere (1: „1 weiteres“) | {n} more |
| {n} gewählt | {n} selected |
| Fertig | Done |
| Nicht gespeichert | Not saved |
| Einstellungen gerade nicht verfügbar | Settings are not available right now |
| Zurück | Back |

The header icons are named "{title}: Einstellungen" and "{title} öffnen" for screen readers.

## Contrast

Measured in the mock-up over the artwork, worst text in the column: light **4.75 : 1**, dark
**4.87 : 1**; settings side 6.52 and 6.89. Locked controls: light **4.91 : 1**, dark **5.11 : 1**.

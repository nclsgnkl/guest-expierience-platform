# Screen: Module system (cards, widget column, loading, back) — in-repo design

**Tokens:** [../tokens.md](../tokens.md) · **Behaviour:** [../../specs/module-system.md](../../specs/module-system.md)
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
  `--shadow-widget`; `--space-4` between widgets. In dark the surface is far more opaque than the
  cards' glass, because the bright artwork lies behind it.
- Header `max(3rem, 44px)` high: title (`--text-status`, 800, one line, `--space-5` from the left), then
  `phosphorGearSix` (settings) and `phosphorArrowRight` (into the section), `--size-icon-xs` each.
- Body: `--space-5` at the sides, `--space-4` below. It is no touch target.
- Heights are the module's, in `rem`, at most the column's.

**Departures** (`21.75rem`): the stop's name (`1rem`, 700, one line, cut with "…"), "Linie, Ziel"
and "Planzeit" as column heads (`--text-label`, secondary), then three rows of equal height with
`--color-divider` between them: line badge (`--color-badge-*`) left, time (`1.25rem`, 800) right,
destination (`1rem`, 700, two lines) below over the full width.
Without a departure a sentence stands under the stop's name: "Keine Abfahrten für diese Auswahl.", or
"Gerade nicht verfügbar" when this stop has no data.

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
  scroll between title and "Fertig" (40 lines under the banner).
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

**Back** (`section-back`): a glass pill with `phosphorArrowLeft` and "Zurück" at the left edge of the
content, level with the status bar. It lies in the free band above the title, so nothing moves.

## Touch targets

At least 44 × 44 px in both sizes, also where the glyph is small: `max(--size-touch-min, 44px)` for
header icons, options, toggles, "Fertig" and "Zurück" (`--size-touch-min` alone is 35px at 1024).

## Motion

| What | Duration | Course |
|---|---|---|
| open settings | `--motion-flip` (450 ms) | `--ease-flip`; turns by 180° around the vertical axis (perspective `75rem`) while the widget grows and the others move |
| close settings | the same | **the exact reverse: turns back from 180° to 0° while it shrinks** and the others return |
| other options in an open settings side | `--motion-duration-medium` | `--motion-ease-out`; height, and the shift upwards if there is one |
| new departures after reloading | the same | fade in |
| return to the top | 250 ms, whatever the distance | ease-in-out; snapping off, the column takes no touches |

- **Closing is animated in every case:** after "Fertig", after an error while saving and after
  3 minutes without a touch. In the last case the return to the top starts when the widget has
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

Measured in the mock-up over the artwork, worst text in the column: light **4.74 : 1**, dark
**4.87 : 1** (the departures' column heads); settings side 6.52 and 6.89.

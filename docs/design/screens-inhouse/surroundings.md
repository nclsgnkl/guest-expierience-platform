# Screen: Surroundings (`umgebung` module) — in-repo design

**Tokens:** [../tokens.md](../tokens.md) · **Behaviour:** [../../specs/surroundings.md](../../specs/surroundings.md)
**Source:** designed in-repo, no Figma counterpart. The owner approved the mock-ups and their icons.
**Mock-ups:** [../assets/surroundings/](../assets/surroundings/), light, 1024 × 768, built by `build.mjs`: `overview`,
`place-detail`, `map-focus` (enlarged map). `route` is for later. The CSS of the module is the reference for values.

Frame, title, "loading" and "not available" are the core's ([module-system.md](module-system.md)).

## Different from the mock-ups, on purpose

| Mock-up | Built |
|---|---|
| "nächste zuerst" | recommended first; the line above the list says "Empfehlungen zuerst, dann nächste" where it holds both |
| "Wandern" | "Natur & Aussicht", with the same glyph |
| contour lines on the map | none: the map data have no heights |
| today's hours, "Montag Ruhetag" | today's in the list; in the place also the whole week, date and holiday note |
| no partner | badge "Partner der Unterkunft", only in the place |
| a chosen row in the list | none: a tap opens the place instead of the list |
| QR code `7.75rem`, "mit der eigenen Karten-App" | larger, and the caption names where it leads |

## Icons

Phosphor, regular, as in the mock-ups; those marked * had none there and come from the same set.

| Category | Glyph | Category | Glyph |
|---|---|---|---|
| Restaurants | `ForkKnife` | Familie | `Balloon` |
| Cafés | `Coffee` | Bars * | `Martini` |
| Sehenswürdigkeiten | `CastleTurret` | Kultur * | `MaskHappy` |
| Natur & Aussicht | `PersonSimpleHike` | Baden * | `PersonSimpleSwim` |
| Einkaufen | `Basket` | Wintersport * | `PersonSimpleSki` |
| | | Gesundheit * | `FirstAid` |

Filters "Alle" `SquaresFour`, "Empfehlungen" `Heart`.

| Badge | Glyph | Look |
|---|---|---|
| Empfehlung | `HeartFill` | pill, `--color-recommendation-*` |
| Gästevorteil | `Percent` | ticket with an outline, `--color-benefit-*` |
| Partner der Unterkunft | `Handshake` | pill with an outline only: it is a relation, no advice |

## Layout

Blocks `--space-4` apart, filling what the frame leaves:

1. **Filters**, one row, `4.75rem` high, glyph over name, the chosen one solid (`--color-badge-*`). They share the width, at
   most `13rem` each; the six longest names fit at 1024 × 768. Missing when "Alle" would stand alone.
2. **Board:** the places (`41.5rem` beside a map, else the full width), the map the rest. The open place lies over the list.
   - **List:** number and order, then rows of at least `5.6rem`: tile with the category's glyph, or picture with the glyph in
     its corner, both in the recommendation's colour for a recommended place · name with badges · distance, category, today's
     hours · note, one line, cut with "…". A name takes two lines at most, badges that do not fit go below it. Without a map
     the panel is no higher than its rows.
   - **Place beside a map:** picture (`15rem`, several are swiped, dots below), text, QR code, one below the other, scrolling
     together under "Zur Liste".
   - **Place without a map:** text at the left, scrolling if need be; at the right (`27rem`) the picture over the code, or the
     code alone, larger. Without a picture the panel is no higher than its content.
3. **Source** with the date of the data (`--text-label`, primary as in [weather.md](weather.md)); missing without map data.

A dot of the QR code is a whole number of pixels, at least `0.17rem`. With uneven dots phones have trouble reading it.

## Dark

From the roles of [dark-theme.md](../dark-theme.md). Badges, benefit and QR code keep their colours: solid fills with text of
their own. Only the quotation marks, a glyph on glass, are lighter (`--color-recommendation-glyph`).

## States

| State | Screen |
|---|---|
| own places there, those of the map data loading | below the last row a small spinner, "Weitere Orte werden geladen …" |
| a picture not there | list: the glyph's tile; place: the glyph, faint, in the picture's place |
| all places gone while open | one panel, "Wird geladen …" or "Umgebung gerade nicht verfügbar" |
| the box cannot be reached | unchanged, nothing is locked |

Texts (de/en) are in `frontend/src/app/modules/umgebung/umgebung.texts.ts`. Nothing moves by itself.

## Contrast

Measured in the app, worst point: light 4.9 : 1 for text, 3.6 : 1 for the quotation marks, dark 5.1 : 1; on the badges
5.5 : 1 (recommendation) and 10.4 : 1 (benefit).

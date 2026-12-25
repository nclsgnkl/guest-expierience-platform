# Screen: Surroundings (`umgebung` module) — in-repo design

**Tokens:** [../tokens.md](../tokens.md) · **Behaviour:** [../../specs/surroundings.md](../../specs/surroundings.md)
**Source:** designed in-repo, no Figma counterpart. The owner approved the mock-ups and their icons.
**Mock-ups:** [../assets/surroundings/](../assets/surroundings/), light, 1024 × 768, built by `build.mjs`: `overview`,
`place-detail`, `map-focus` (enlarged map). `route` is for later. The CSS of the module is the reference for values.

Frame, title, "loading" and "not available" are the core's ([module-system.md](module-system.md)).

## Different from the mock-ups, on purpose

| Mock-up | Built |
|---|---|
| opens with "Alle" | opens with "Empfehlungen", which stands before "Alle"; without any, with "Alle" |
| "nächste zuerst" | recommended first; the line above the list says "Empfehlungen zuerst, dann nächste" where it holds both |
| "Wandern" | "Natur & Aussicht", with the same glyph |
| contour lines on the map | none: the map data have no heights |
| "© OpenStreetMap-Mitwirkende" on the map only | there too, and below the board licence, address and date |
| pins always upright | turned around their tip, or on a longer line, where they would hide the property, each other or the number of a cluster |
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

Filters "Empfehlungen" `Heart`, "Alle" `SquaresFour`, in this order before the categories; "Bus & Bahn" `Bus` after them.

A stop has the glyph of what serves it: `Bus`, `Tram`, `Subway`, `Train`, `Boat`, `CableCar`, or `MapPin` while that is not
known.

| Badge | Glyph | Look |
|---|---|---|
| Empfehlung | `HeartFill` | pill, `--color-recommendation-*` |
| Gästevorteil | `Percent` | ticket with an outline, `--color-benefit-*` |
| Partner der Unterkunft | `Handshake` | pill with an outline only: it is a relation, no advice |

## Layout

Blocks `--space-4` apart, filling what the frame leaves:

1. **Filters**, one row, `4.75rem` high, glyph over name, the chosen one solid (`--color-badge-*`). They share the width, at
   most `13rem` each, and never get narrower than their name: where they do not fit the row is swiped, and the tiles fade out
   over `2.5rem` towards an edge beyond which there are more. Each fades by a mask of its own; one on the row would switch
   off the blur of their glass. A tile that gets chosen glides fully into view. Missing when it would hold only one.
2. **Board:** the places (`41.5rem` beside a map, else the full width), the map the rest. The open place lies over the list.
   - **List:** number and order, then rows of at least `5.6rem`: tile with the category's glyph, or picture with the glyph in
     its corner, both in the recommendation's colour for a recommended place · name with badges · distance, category, today's
     hours · note, one line, cut with "…". A name takes two lines at most, badges that do not fit go below it. Without a map
     the panel is no higher than its rows.
   - **Place:** name with badges · category, distance, today's hours in one line · benefit · note · address, phone, the week.
   - **Stop:** name · "Haltestelle", distance · "Abfahrten ansehen" (the pill of `module-link.component.ts`) · its lines as
     solid badges (`--color-badge-*`). In the list the lines stand where a place has its note.
   - **Beside a map:** picture (`15rem`, several are swiped, dots below) and text, scrolling together; below them, always in
     view, the QR code. With much to say the picture gets lower first, down to `7rem`, then the code smaller, and only then the
     text scrolls. It fades out above the code over `3rem`, but not at its end. At the top the last `5rem` of the picture stay
     behind "Zur Liste" and the text ends at them; without a picture it ends below the button, fading likewise.
   - **Without a map:** text at the left, scrolling and fading likewise; at the right (`27rem`) the picture over the code, or the
     code alone, larger. Without a picture the panel is no higher than its content.
3. **Source** with the date of the data (`--text-label`, primary as in [weather.md](weather.md)); missing without map data.
   Beside the map, which names OpenStreetMap itself, it only adds the licence. With stops in the list it goes on with
   theirs.

A dot of the QR code is a whole number of pixels: `0.17rem` rounded up, in the smaller code rounded to the nearest, at least
2. With uneven dots phones have trouble reading it.

## Map

In the colours `--color-map-*`, names in Plus Jakarta Sans. No attribution but OpenStreetMap's is needed: Protomaps asks for
none with a style of one's own, and its one layer from elsewhere (`landcover`) is not drawn.

| On the map | Look |
|---|---|
| Property | solid square with `HouseFill` and halo, "Eure Unterkunft" below; over all pins |
| Place | disc, `2.75rem`, with the category's glyph; with a benefit the yellow `Percent` at its top left |
| Recommended | drop, `3.5rem`, in the recommendation's colour, `HeartFill` at its top right; enlarged with its name, if there is room |
| Stop | as a place |
| Chosen | drop, solid, over the other pins; its name below, or on the other side of or beside the drop where it would hide the property or its name; enlarged the info card beside it |
| Close together | double ring with the number; a tap zooms in, or spreads them out where no zoom would part them |

- **Small:** one wide button "Karte vergrößern". **Enlarged:** "Zur Liste" at the top left; at the bottom right plus, minus,
  "Zur Unterkunft". The board keeps its place, the list its position beneath.
- **View:** the property with the near places of the filter, as in the spec, or with the stops chosen in "Abfahrten" until
  another filter or "Zur Unterkunft"; never closer than some 600 m across. A place from the list comes with the
  property, if that is near. Back in the list the map returns to the first view, unless the guest has moved it meanwhile.
  A tapped pin moves the map only as far as it takes to see pin and card.

## Dark

From the roles of [dark-theme.md](../dark-theme.md). Badges, benefit and QR code keep their colours: solid fills with text of
their own. Only the quotation marks, a glyph on glass, are lighter (`--color-recommendation-glyph`).

## States

| State | Screen |
|---|---|
| own places there, those of the map data loading | below the last row a small spinner, "Weitere Orte werden geladen …" |
| no map, or none can be drawn | list or place over the full width, nothing to enlarge |
| parts of the map not there | coarser or the ground's colour, until the box answers again |
| a picture not there | list: the glyph's tile; place: the glyph, faint, in the picture's place |
| the lines of a stop not known yet, or none | neither lines nor their heading |
| opened for a stop the stored data do not have | "Wird geladen …" until the box answers |
| all places gone while open | one panel, "Wird geladen …" or "Umgebung gerade nicht verfügbar" |
| the box cannot be reached | unchanged, nothing is locked |

Texts (de/en) are in `frontend/src/app/modules/umgebung/umgebung.texts.ts`. Nothing moves by itself.

## Contrast

Measured in the app, worst point: light 4.9 : 1 for text, 3.6 : 1 for the quotation marks, dark 5.1 : 1; on the badges
5.5 : 1 (recommendation) and 10.4 : 1 (benefit). On the map: see [tokens.md](../tokens.md).

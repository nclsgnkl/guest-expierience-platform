# Screen: Weather (`weather` module): widget and section — in-repo design

**Tokens:** [../tokens.md](../tokens.md) · **Behaviour:** [../../specs/weather.md](../../specs/weather.md)
**Source:** designed in-repo, no Figma counterpart. The owner delegated the design and has not seen the mock-up yet.
**Mock-up:** [../assets/weather/weather-mockup.html](../assets/weather/weather-mockup.html), interactive, runs offline
from the checkout; its CSS from "Ab hier das Modul" on is the reference for values not listed here.
**Screenshots:** same folder, `weather-<view>-<state>[-1280]-<light|dark>.webp`, taken from the mock-up. Data are made up,
except `real`: Regensburg on 2026-12-24.

Frame, title, header with the jump, "loading", "not available" and "nothing set up" are the core's
([module-system.md](module-system.md)).

## New role

`--color-weather-accent`, the weather accent [design-sheet.md](../design-sheet.md) assigns to the secondary brand
colour: curve, bars and the filled part of the symbols. It follows the property's branding.

| Theme | Value |
|---|---|
| light | `color-mix(in oklab, var(--brand-secondary) 80%, black)` (pure it has only 2.8 : 1 on the glass) |
| dark | `color-mix(in oklab, var(--brand-secondary) 65%, white)`, as the active menu glyph |

It is never a text colour, and nothing is told by colour alone.

## Symbols

Phosphor **duotone**, from the package that is already there: lines in the text colour, the glyph's `[opacity]` part in
the accent at `opacity: .45`. That rule goes into `global.css` behind `.weather-icon`. The menu entry uses the regular
`phosphorCloudSun`. Symbols are decorative (`aria-hidden`); beside "now" the condition stands as text, days and steps carry it
in their accessible name.

Severity rises from top to bottom; "heaviest" in the spec means the lowest row.

| Condition | `ww` | Glyph (`phosphor…Duotone`), night | de | en |
|---|---|---|---|---|
| clear | cloud cover | `Sun`, `MoonStars` | Sonnig, night: Klar | Sunny, night: Clear |
| partly cloudy | cloud cover | `CloudSun`, `CloudMoon` | Leicht bewölkt | Partly cloudy |
| cloudy | cloud cover | `Cloud` | Stark bewölkt | Mostly cloudy |
| overcast | cloud cover | `Cloud` | Bedeckt | Overcast |
| fog | 45, 49 | `CloudFog` | Nebel | Fog |
| drizzle | 51, 53, 55 | `CloudRain` | Nieselregen | Drizzle |
| rain | 61, 63 | `CloudRain` | Regen | Rain |
| showers | 80, 81 | `CloudRain` | Schauer | Showers |
| heavy rain | 65, 82 | `CloudRain` | Starker Regen | Heavy rain |
| sleet | 68, 69, 83, 84 | `CloudSnow` | Schneeregen | Sleet |
| snow | 71, 73, 75, 85, 86 | `CloudSnow` | Schnee | Snow |
| freezing rain | 56, 57, 66, 67 | `CloudRain` | Gefrierender Regen | Freezing rain |
| thunderstorm | 95 | `CloudLightning` | Gewitter | Thunderstorm |

A day's symbol is always the daytime one.

## Widget (`19.75rem`)

With Departures below it both fit into the column at 1280 × 832. Top to bottom:

1. **Place** (`1rem`, 700, one line, cut with "…"). From 12 hours of age on, "Stand Di., 22:00" stands right of it
   (`--text-label`), never cut.
2. **Now:** temperature (`--text-display`), beside it "H 14°" (700) over "T 5°" (`--text-body`), the symbol (`3.75rem`) at the
   right edge.
3. **Condition** (`1rem`, 700), below it the **hint** (`--text-body`), one line each.
4. `--color-divider`, then the **next three days** in equal columns: short weekday (700), symbol (`2rem`), high (800) and low.
5. **Source** (`--text-label`).

All text is `--color-text-primary`: the house artwork behind the widget takes the secondary colour below 4.5 : 1 in dark.

## Section

Blocks `--space-4` apart, glass panels as in [transit.md](transit.md); nothing scrolls.

1. **Now**, full width: symbol (`7rem`) · temperature (`5rem`, 800) · place (`--text-body-lg`, secondary) over condition (`--text-h1`)
   over hint (`--text-title`, 700) · behind a hairline four facts in two columns, label (`--text-body`, secondary) over value
   (`--text-title`, 800): high / low, wind with gusts, precipitation today, next sunset or sunrise.
2. **Days** (`27rem`) and **course** (the rest) side by side, filling the height.
   - **Days:** seven equal rows, the whole row a button (at least 44px): weekday ("Heute" first) · symbol (`2.25rem`) · risk · low ·
     bar · high. The bar shows the day's range within that of all seven. The chosen row as in the departures list.
   - **Course:** "Nächste 24 Stunden" or "Freitag, 22. Januar" (`--text-board`), below it "Regen · Wind bis 19 km/h · Sonne
     06:19 – 19:58" (`--text-body-lg`, secondary; with "Heute: " for today). Then twelve columns of two hours: temperature
     (`--text-title`) on a smooth curve through every hour, symbol (`2rem`), risk as a bar (`3.5rem` = 100 %) and number
     (from 10 %), time. The first column says "Jetzt", the one after midnight the short weekday, both 800.
     The curve fills its height from the lowest to the highest value, but a range under 4 K is drawn as 4 K. A number stands
     above the highest part of the curve below it, so that it does not touch it on a slope.
3. **Sources** (`--text-label`, **primary**: the secondary colour has only 2.5 : 1 on the background here).

## States

| State | Widget | Section |
|---|---|---|
| loading, not available, nothing set up | the core's | the core's |
| new data | replaced in place, no motion | the same; the chosen day stays |
| older than 12 hours | "Stand …" beside the place | the sources line says so |
| the box cannot be reached | unchanged, moves on with the clock | the same; nothing is locked |
| older than 48 hours while open | place, "Gerade nicht verfügbar" (700) in the middle | one panel, "Wetter gerade nicht verfügbar" (`--text-board`) |
| a value of today is not known | its line is missing | "–" for it, no bar |

Motion: only the course fades in after a tap on a day (`--motion-duration-medium`, `--motion-ease-out`).

## Texts

| de | en |
|---|---|
| Wetter | Weather |
| {Regen} ab {16 Uhr} | {Rain} from {16:00} |
| Trocken ab {18 Uhr} | Dry from {18:00} |
| Weiter {Regen} | {Rain} continuing |
| Bleibt trocken | Staying dry |
| H / T | H / L |
| Höchst / Tiefst | High / low |
| Wind · {n} km/h, Böen {n} | Wind · {n} km/h, gusts {n} |
| Niederschlag heute | Precipitation today |
| Sonnenuntergang · Sonnenaufgang · {19:58} Uhr | Sunset · Sunrise · {19:58} |
| Jetzt · Heute · Nächste 24 Stunden | Now · Today · Next 24 hours |
| Wind bis {n} km/h · Sonne {a} – {b} | Wind up to {n} km/h · Sun {a} – {b} |
| Stand {Di.}, {22:00} | As of {Tue}, {22:00} |
| Quelle: Deutscher Wetterdienst | Source: Deutscher Wetterdienst |
| Quelle: Deutscher Wetterdienst (CC BY 4.0), Werte zusammengefasst · Vorhersage von {heute, 10:00} Uhr | Source: Deutscher Wetterdienst (CC BY 4.0), values summarised · Forecast from {today, 10:00} |
| Gerade nicht verfügbar · Wetter gerade nicht verfügbar | Not available right now · Weather is not available right now |

Minus is "−" (U+2212), zero never has one. Percent: "75 %" with a narrow no-break space in German, "75%" in English.

## Contrast and fit

Measured in the mock-up at 1024 × 768, lowest value: text in the section light **4.92 : 1**, dark **4.82 : 1**, in the widget 9.85 and
7.08; accent (needs 3 : 1) light 3.92, dark 3.13. Nothing overflows at both sizes with −25°, gusts of 98 km/h and a 36-character
place in both languages.

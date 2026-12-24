# Screen: Weather (`weather` module): widget and section — in-repo design

**Tokens:** [../tokens.md](../tokens.md) · **Behaviour:** [../../specs/weather.md](../../specs/weather.md)
**Source:** the widget is modelled on the card "Wetter heute" of [home-concept-ai.png](../assets/home-concept-ai.png), which
the owner asked for; the section was designed in-repo to match. The owner delegated the design and has not seen the mock-up yet.
**Mock-up:** [../assets/weather/weather-mockup.html](../assets/weather/weather-mockup.html), interactive, runs offline
from the checkout; its CSS and pictures from "Ab hier das Modul" and "Bilder" on are the reference for values not listed here.
**Screenshots:** same folder, `weather-<view>-<state>[-1280]-<light|dark>.webp`, taken from the mock-up; `weather-card-*` is the
widget alone, enlarged. Data are made up, except `real`: Regensburg on 2026-12-24.

Frame, title, header with the jump, "loading", "not available" and "nothing set up" are the core's
([module-system.md](module-system.md)).

## New roles

`--color-weather-*`, see [../tokens.md](../tokens.md): the accent of curve and bars follows the branding, the colours of the
pictures do not.

## Pictures

Own inline SVGs with gradients, no library. **Picture** (large, for "now"): spheres and clouds with soft edges, built from
overlapping circles that fade out; no filter, no animation. **Symbol** (small, for steps, days and course): the same shapes and
colours with firm edges. Both are drawn from a few shared parts, so every condition looks like the same family.

| Library looked at | Why not |
|---|---|
| Meteocons `@meteocons/svg-static` 3.0.0-next.10, MIT | complete, but flat; its pale clouds vanish on the light glass; only a pre-release |
| Fluent Emoji 3D (`microsoft/fluentui-emoji`), MIT | dimensional, but toy-like, bitmaps, and without sleet, freezing rain or a cloudy night |
| Phosphor duotone, MIT, already there | line drawings, nothing of the soft look; it stays for the menu entry and the widget's title (`phosphorCloudSun`) |

Pictures are decorative (`aria-hidden`): beside "now" the condition stands as text; steps, days and course carry it in their
accessible name; a day's button names risk, lowest and highest too. Each instance needs its own gradient ids.

Severity rises from top to bottom; "heaviest" in the spec means the lowest row. By night a moon stands for the sun.

| Condition | `ww` | Shows | de | en |
|---|---|---|---|---|
| clear | cloud cover | sun; crescent with stars | Sonnig, night: Klar | Sunny, night: Clear |
| partly cloudy | cloud cover | sun behind a low bank of cloud, in the symbol at its left | Leicht bewölkt | Partly cloudy |
| cloudy | cloud cover | large cloud, sun behind it at the right | Stark bewölkt | Mostly cloudy |
| overcast | cloud cover | a dark cloud behind a light one | Bedeckt | Overcast |
| fog | 45, 49 | cloud over bands | Nebel | Fog |
| drizzle | 51, 53, 55 | small drops | Nieselregen | Drizzle |
| rain | 61, 63 | drops | Regen | Rain |
| showers | 80, 81 | drops, sun behind the cloud | Schauer | Showers |
| heavy rain | 65, 82 | dark cloud, many drops | Starker Regen | Heavy rain |
| sleet | 68, 69, 83, 84 | drops and flakes | Schneeregen | Sleet |
| snow | 71, 73, 75, 85, 86 | flakes | Schnee | Snow |
| freezing rain | 56, 57, 66, 67 | dark cloud, drops on a sheet of ice | Gefrierender Regen | Freezing rain |
| thunderstorm | 95 | dark cloud, bolt, drops | Gewitter | Thunderstorm |

A day's symbol is always the daytime one.

## Widget (`21rem`)

Title "Wetter heute" with the glyph before it. With Departures below it both fit into the column at 1280 × 832, also under the
offline pill. Top to bottom:

1. **Now**, centred in the space above the panel: temperature (`4.25rem`, **400** as in the image; from four characters on, as
   "−15°", `3.5rem` in the same line height) · condition (`--text-body-lg`) · hint (`--text-body`, 700), only when precipitation
   begins or ends · "Max. 25°  Min. 15°" (`--text-body`). At the right, beside the temperature and up into the header's height,
   the picture (`9.25rem`).
2. **Steps:** an inset panel (`--color-surface-glass`, `--border-glass`, `--radius-md`), a little wider than the text, with four
   equal columns and hairlines between them: time, symbol (`2.125rem`), temperature (700), all `--text-body`.
3. **Source** (`--text-label`), always in the wording the weather service prescribes.

Differences from the image, on purpose: "Max. / Min." instead of "H / L", because "T" for the low reads as "Temperatur" in
German; the last step is three hours on like the others, not the next morning; no symbol for the sunset; the source; one more line
when rain is coming. The place is missing as in the image: guests know where they are.

All text is `--color-text-primary`: the house artwork behind the widget takes the secondary colour below 4.5 : 1 in dark.

## Section

Blocks `--space-4` apart, glass panels as in [transit.md](transit.md); nothing scrolls.

1. **Now**, full width: picture (`9rem`) · temperature (`5rem`, 800) · place (`--text-body-lg`, secondary) over condition (`--text-h1`)
   over hint (`--text-title`, 700) · behind a hairline four facts in two columns, label (`--text-body`, secondary) over value
   (`--text-title`, 800): high / low, wind with gusts, precipitation today, next sunset or sunrise.
2. **Days** (`27rem`) and **course** (the rest) side by side, filling the height.
   - **Days:** seven equal rows, the whole row a button (at least 44px): weekday ("Heute" first) · symbol (`2.5rem`) · risk · low ·
     bar · high. The bar shows the day's range within that of all seven. The chosen row as in the departures list.
     Without highest and lowest one "–" stands in place of low, bar and high.
   - **Course:** "Nächste 24 Stunden" or "Freitag, 22. Januar" (`--text-board`), below it "Regen · Wind bis 19 km/h · Sonne
     06:19 – 19:58" (`--text-body-lg`, secondary; with "Heute: " for today). Then twelve columns of two hours: temperature
     (`--text-title`) on a smooth curve through every hour, symbol (`2.25rem`), risk as a bar (`3.5rem` = 100 %) and number
     (from 10 %), time. The first column says "Jetzt", the one after midnight the short weekday, both 800. On a day of 23 or
     25 hours the column in which the clocks change has one or three.
     The curve fills its height from the lowest to the highest value, but a range under 4 K is drawn as 4 K. A number stands
     above the highest part of the curve below it, so that it does not touch it on a slope. Where a temperature is not known the
     curve has a gap; "–" stands at the height of the last known one.
3. **Sources** (`--text-label`, **primary**: the secondary colour has only 2.5 : 1 on the background here).

## States

| State | Widget | Section |
|---|---|---|
| loading, not available, nothing set up | the core's | the core's |
| a new station loads while open | spinner and text in place, as the core's | the core's look, in place |
| new data | replaced in place, no motion | the same; the chosen day stays |
| older than 12 hours | day and time after the source | the sources line says so |
| the box cannot be reached | unchanged, moves on with the clock | the same; nothing is locked |
| older than 48 hours while open | "Gerade nicht verfügbar" (700) in the middle | one panel, "Wetter gerade nicht verfügbar" (`--text-board`) |
| a value is not known | highest and lowest: missing; hint: missing, unless precipitation is known to begin or end; temperature of a step: "–"; condition of a step: from the hours known, else no symbol | "–" for it, no bar and no curve; condition, hint and a part of the line below the course's title: missing |

Motion: only the course moves, and only after a tap on a day, all of it together (`--motion-duration-long`,
`--motion-ease-move`): the curve bends into its new shape, the temperatures go with it and count through the whole degrees, the
bars grow or shrink and their percentages count along. Title, line, times and symbols that change fade out in the first half and
in from the first quarter on; the others stand still. Another tap goes on from what is on screen. If the points of the two curves
differ (a gap, a day of 23 or 25 hours), everything changes at once.

## Texts

| de | en |
|---|---|
| Wetter · Wetter heute | Weather · Weather today |
| {Regen} ab {16 Uhr} | {Rain} from {16:00} |
| Trocken ab {18 Uhr} | Dry from {18:00} |
| Weiter {Regen}, {gefrierender Regen} | {Rain} continuing |
| Bleibt trocken | Staying dry |
| Max. {n}° · Min. {n}° | Max {n}° · Min {n}° |
| Höchst / Tiefst | High / low |
| Wind · {n} km/h, Böen {n} | Wind · {n} km/h, gusts {n} |
| Niederschlag heute | Precipitation today |
| Sonnenuntergang · Sonnenaufgang · {19:58} Uhr | Sunset · Sunrise · {19:58} |
| Jetzt · Heute · Nächste 24 Stunden | Now · Today · Next 24 hours |
| Wind bis {n} km/h · Sonne {a} – {b} | Wind up to {n} km/h · Sun {a} – {b} |
| Quelle: Deutscher Wetterdienst{, Di., 22:00} | Source: Deutscher Wetterdienst{, Tue, 22:00} |
| Quelle: Deutscher Wetterdienst (CC BY 4.0), Werte zusammengefasst · Vorhersage von {heute, 10:00} Uhr | Source: Deutscher Wetterdienst (CC BY 4.0), values summarised · Forecast from {today, 10:00} |
| Gerade nicht verfügbar · Wetter gerade nicht verfügbar | Not available right now · Weather is not available right now |

Minus is "−" (U+2212), zero never has one. Percent: "75 %" with a narrow no-break space in German, "75%" in English.

## Contrast and fit

Measured in the app with made-up data, both sizes, themes and languages, worst pixel behind each text: widget light **9.61 : 1**,
dark **4.85 : 1**; section light **4.88 : 1**, dark **4.82 : 1**, whatever the secondary brand colour. Curve and bars reach
**4.6 : 1** in light and **4.1 : 1** in dark, and at least **3.2 : 1** with any other brand colour tried, from white to black. In
every symbol the parts that tell it from the others have a colour of at least 3 : 1; the rest of its gradient may be paler.
Nothing overflows with −25°, gusts of 118 km/h and a 39-character place, which is cut with "…". A long condition beside a
temperature like "−15°" takes two lines: "now" grows and the panels below give way.

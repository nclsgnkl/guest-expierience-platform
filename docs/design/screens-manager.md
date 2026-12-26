# Screens: manager

The approved mockups are the images in [assets/manager/](assets/manager/): 1280 px wide for the PC, 390 px (`Mobil*`)
for the phone. Below is only what they don't say. Behaviour: [../specs/manager-frontend.md](../specs/manager-frontend.md).

| Role | Value |
|---|---|
| Accent: primary button, links, current entry | `#33287a` |
| Accent tint: current entry, hints | `#e9e6f7` |
| Ink / muted text | `#1d1b26` / `#5d5a69` |
| Warning, on its background | `#8a4100` on `#fff0dc` |
| OK | `#1f6b4a` |
| Side bar | `#f4f3f6` |
| Lines | `#dcdae2` |

- Every touch target is at least 44 px high, also where an image draws it lower (side bar entries, insert buttons).
- The font is Inter; its files ship with the build.
- Light theme only.
- The images say "Wohnung" in places; the app says "Zimmer" everywhere, in English "room". For a screen "trennen" is
  "sperren".
- Buttons and links are missing until the page they lead to exists.
- The overview says beside its title when it was read, with a button to read it again: it doesn't refresh by itself.
- Dates, names and rooms in the images are samples.
- The side bar becomes the bottom bar on the phone. It holds the first three entries; the others and the account menu are
  under "Mehr".

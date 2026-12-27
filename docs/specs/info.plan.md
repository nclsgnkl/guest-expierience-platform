# Plan: Infos with topics (temporary)

Behaviour: [info.md](info.md).
The `info` module grows: same key and menu entry, `rows` becomes `topics`. No new dependency.
Nothing is deployed: schema version 2, no data migration (reset the dev database). No "Aufenthalt".

## Design (from the owner's canvas, 1280 x 832; px at the 16px root, write rem and existing tokens)
- Kiosk only; glass, text, shadow and dark colours are the existing tokens. No web fonts.
- Title is the section host's. 24 below it: split with 24 gap, fills the rest of the height and the
  content width (canvas: 1076 x 596). Must also work at 1024 x 768; the page never scrolls.
- Index: 280 wide, padding 12, radius 32, one flat scrolling list, gap 2. Row: min-height 44,
  padding 8 12, radius 16, gap 12, a 4 x 18 pill then the title 14px/1.3. Selected: pill gradient
  139deg accent to brand secondary, light gradient row background, 800. Else: transparent pill,
  700, secondary colour.
- Detail: rest of the width, padding 24, same surface. Heading 18/800, lede 14/400 secondary (60ch),
  rows in a 2-column grid (24 above, gap 24 32). Label 14/400 secondary; value "fact" 18/800/1.3 or
  "text" 14/400/1.5, both wrapping anywhere. Body scrolls; another topic starts at its top.
- Footer, only with links: divider, 20 margin and padding, "Passt dazu", pills 44 high, radius 22,
  target's menu icon 20, label 14/700, arrow. Scrollbars 6, thumb 18% ink.

## Steps
Before code
- [x] Owner answers the open questions; adjust `info.md` and this plan.
- [x] Manager page needs no mock-up (waived by the owner).

Contract and backend
- [x] `api/modules/info.yaml`: `topics[]` = `id` (stable, no secrets), `title`, `lede?`,
      `rows[]` (`label`, `value`, `style` FACT|TEXT), `links[]` (section keys); limits as in the spec.
- [x] `InfoModuleControl`: schema version 2, validation, resolve all texts, no view without topics.
      The "Check-out" card stays. Regenerate the client with `./mvnw verify`.
- [x] Tests: limits, empty topic, unknown link key, main language; update the security tests' bodies.
- [x] Dev seed: a few topics, incl. Check-out with placeholders first and one with links.

Kiosk
- [x] `modules/info`: parse (reject, never truncate, never log), index and detail, selection by `id`
      that survives a content poll and a language change; UI word "Passt dazu" in module texts.
- [x] Links: `app-module-link` takes label and icon from the target's menu entry; `JumpParams` gets
      the targets and `info: { topic }` so that "Zurück" reopens it (`here`, `parseParams`).
- [x] Specs for parse, selection, hidden link, way back; check in a real browser at both sizes,
      light and dark, with 20 topics and a long unbroken value.

Manager
- [ ] `modules/info`: topics in `app-arrange-list` with an editor per topic; one Save.
      Link choices through `module-api.ts`; the "every guest sees this" hint; new intro and setup text.
- [ ] `info.editor.ts` `contents` (log label "Themen"), update the component spec.

Docs
- [ ] Rewrite `docs/design/screens-inhouse/info.md` from "Design" above (short; drop the old history),
      with PNGs of the canvas in `docs/design/assets/info/` if the owner exports them.
- [ ] `module-content.md`: replace the sentence on `info`'s 10 rows with a pointer to `info.md`.
- [ ] Delete this plan.

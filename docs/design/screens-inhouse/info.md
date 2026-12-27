# Screen: House info (`info` module) — in-repo design

**Tokens:** [../tokens.md](../tokens.md) · **Behaviour:** [../../specs/info.md](../../specs/info.md)
**Source:** the owner's canvas at 1280 × 832, no Figma counterpart. The CSS of the module is the reference for values
not listed here. Sizes are px at the 16px root; write rem and tokens. Kiosk only, no web fonts.

## Frame

The section host renders the frame and the `<h1>`: left-aligned column, `--space-9` top inset clearing the status bar,
`--space-6` from the title to the content. Other module screens use the same frame.

## Layout

A split with a 24 gap that fills the rest of the height and the content width (1076 × 596 on the canvas). It also works
at 1024 × 768; the page never scrolls. Both halves are glass panels (`--color-surface-glass`, `--border-glass`,
`--radius-2xl`, `--shadow-panel`, `--blur-glass`).

**Index**, 280 wide, padding 12: one flat scrolling list of all topics, gap 2.

- Row: min-height 44, padding 8 12, radius 16, gap 12; a 4 × 18 pill, then the title 14/1.3, wrapping anywhere.
- Selected: pill with the gradient 139deg accent to brand secondary, light gradient behind the row, weight 800.
- Else: transparent pill, weight 700, secondary colour.

**Detail**, the rest of the width, padding 24.

- Heading 18/800, lede 14/400 secondary (at most 60ch).
- Rows in a 2-column grid, 24 above, gap 24 32. Label 14/400 secondary; value "fact" 18/800/1.3 or "text" 14/400/1.5,
  both wrapping anywhere, with no text transform or letter spacing.
- The body scrolls; another topic starts at its top.
- Footer, only with links: divider, 20 margin and padding, "Passt dazu", pills 44 high (radius 22) with the target's
  menu icon at 20, its name 14/700 and an arrow.

Scrollbars are 6 wide, the thumb 18% ink.

# frontend/ — Angular conventions

## Structure
- Standalone components only.
- Components reference semantic tokens (`src/styles/tokens.css`) only, never a
  raw hex/px and never a primitive. The one writer of primitives is
  `applyBranding()` in `app.component.ts` (per-property branding).
- `core/guest/` owns content wire I/O; only it and `core/api/` import
  `@gxp/api-client` content models. Components read `PropertyContentService`.
  There is no static content fallback.
- Menu entries and cards navigate the server-delivered `route`. URL → item uses
  `routeMatches` / `itemForRoute` from `layout/sidebar/menu-split.ts`.
- In-app routes render inside `ShellComponent` (`SectionPlaceholderComponent`
  for undesigned sections). `/pairing`, `/standby`, `/connection` render
  outside it.
- Section modules live in `modules/<key>/`; only `modules/index.ts` names them.
  A module imports only its own folder, `core/modules/` and libraries.

## Layout
- The host element is the flex item, not the template root: use
  `:host { display: contents }` or `none` where needed.
- Nothing scrolls the page (1024×768 and up); never hide it with
  `overflow: hidden`. Bounded sub-components may scroll.
- Sizes in `rem` (root scales with viewport); no breakpoints.
- User-supplied strings need `overflow-wrap: anywhere`.
- Top-right of the content area is reserved for `StatusBarComponent`.

## Icons
`@ng-icons` SVGs get no `_ngcontent-*` attribute, so component CSS cannot style
them. Put such rules in `global.css` behind a named class.

## Appearance & language
- No user-visible string in components or templates (including `aria-label`,
  `alt`): use `TranslationService`; property text comes per language from
  `PropertyContentService`.
- Only `app.component.ts` touches `document.documentElement`.
- `[data-theme='dark']` overrides semantic roles only, never primitives (inline
  branding primitives would win). Dark raw values are new primitives.

## Tests
- Vitest + `TestBed`, `provideZonelessChangeDetection()`.
- Collaborators are DI doubles built from signals, defined in the spec file.
  `vi.mock` doesn't work for relative imports.
- `ng test` uses the development environment.
- jsdom has no layout: check UI changes in a real browser
  (`node tools/measure.mjs`, `tools/measure-states.mjs`).

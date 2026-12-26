# frontend/projects/manager — the manager app

Served by the box under `/manage/`. `frontend/CLAUDE.md` is written for the guest app; of it only
"Icons" and "Tests" apply here.

- **Boundaries:** nothing is imported from the guest app (`frontend/src`) and nothing there from here.
  Shared is only `@gxp/api-client`. What this app has to know about the guest app (its icons, where "Mehr" begins)
  stands in `core/guest-app/`; the spec there compares it with the real one and is the only file that imports it.
- **Modules** are named only in `modules/index.ts`: sections, cards, widgets and their settings come from the
  catalogues of the box. What a module has to edit is `modules/<key>/` with an `<key>.editor.ts` (name, icon, page);
  its route, its entry under "Bereiche" and the links to it follow from that. An editor imports only its folder,
  `core/modules/module-api.ts`, its own part of the client and libraries (`module-boundary.spec.ts`). Its `contents`
  name the fields of its content for the log.
- **Module pages** are an `app-module-page` with a `ModuleEdit`, which reads, checks and saves. Where much can collect
  before somebody saves, give it a `merge`, so that a 412 costs nothing. Searches on the box use
  `ModuleSearch`, what it loads from the internet `LoadProgress`; the texts stand in the module (`moduleTexts`).
- **Look:** `docs/design/screens-manager.md` and the mockups beside it. Colours are the variables in
  `src/styles.css`; `src/theme.scss` hands them to Angular Material and is the only Sass file.
- **Angular Material** for what needs behaviour (menus, dialogs, selects, dates). Import the module of the
  component, no icon font: icons are `@ng-icons`.
- **Session:** `core/session/` alone knows the token; requests go through the generated client. They wait by
  themselves when the session has ended and are sent again after the login, so a page only keeps its form. No
  polling: every request extends the session. Pairing asks for a minute at most, `LoadProgress` only while the
  box is loading and for a limited time.
- **Times** of stays and screens are written and read with `HouseStore.time()` (`core/time/house-time.ts`), in the
  time zone of the property; "now" is `SessionService.now()`, the clock of the box. A date without a time is a `Day`
  (text, `core/time/days.ts`), never a `Date`; date pickers need `HOUSE_DATES`.
- **Pages:** what a page shows is read with `Reading`. A page with a form saves with `If-Match`, tells `UnsavedChanges`
  when something is not saved and has `askBeforeLeaving` on its route (`core/page/`). An editor over a list is an
  `app-panel` with a `FormState`, which does that telling. Save with its `save()`, never `run()`: that keeps what is
  entered before the box has answered.
- **Lists for guests** that are switched on and off and sorted use `app-arrange-list` (`core/arrange/`); what the box
  stores only as a whole list is read and saved with `Stored` (`core/page/`).
- **Rooms** that differ: menu and home screen of a room are the pages of the house with `roomId` set. What is different
  comes from `RoomOverrides` (`core/rooms/`); a page of the house names the rooms with `app-deviating-rooms`.
- **Property:** several pages edit parts of the one record, each with a `PropertyEdit` (`core/house/`), which sends the
  rest back as it was read.
- **Texts for guests** are edited with `app-guest-text-field` and one `app-language-switch` for the page
  (`core/guest-texts/`), **images** with `app-image-field`, or `pickImage` where there are several (`core/images/`).
  `[appThumbnail]` shows an image; the box sends it for the token only, so never by a plain address.
- **Log** (`audit-log/`): `log.model.ts` has the words for every action, entity and field that the backend records;
  `log.model.spec.ts` reads its sources and fails for one without. Reuse the label that the page has for it.
- **Keyboard:** `KeptFocus` (`core/page/`) keeps the focus near a control that disappears, and the shell puts it on a new
  page. Focus something yourself only where another place is better, like the first field with a problem.
- **Texts:** every visible string, `aria-label` included, is a key in `core/i18n/texts.de.ts` and `texts.en.ts`, or in
  the texts of its module.
- **Navigation:** an entry in `shell/navigation.ts` comes with its page, never before it. Pages load lazily.
- **Sizes:** PC first, phone below 48rem; pages may scroll. Touch targets are at least `--size-target`.
- **Content security policy:** no inline scripts and nothing from another origin (`ContentSecurityPolicy.java`).
  `ng serve` doesn't send it: check with the packaged app.
- **Secrets and drafts** are never put into browser storage, addresses or logs.

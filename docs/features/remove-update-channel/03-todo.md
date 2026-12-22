# TODO: Remove the Update Channel (decommission to `attic/`)
**Feature:** [index.md](../index.md) | **PRD:** [01-prd.md](01-prd.md) | **Design:** [02-design.md](02-design.md)
**Status:** Not Started — *gate PASS, T-00 and T-19 already applied; `dev` starts at T-01*

> Branch: `refactor/remove-update-channel` (already checked out).
> Each task is independently reviewable and leaves the tree in a state a
> reviewer can reason about. **Tasks T-02…T-10 are one compile unit** — the
> build is red between them by construction (the contract, the code and the
> pinned literals cannot move in separate green steps), so **T-02…T-10 are
> committed together** and T-11 is the first point where green is asserted.
> Everything from T-12 onwards is independently green.
>
> **All five owner decisions are answered (2026-12-22) and the gate is
> [PASS](04-analyze.md).** `dev` may start at T-01. Two of the five were
> *written by `planner`* as part of closing the gate, so **T-00 and T-19 are
> already done** — do not redo them. D7(b), D10a and D10b changed T-09, T-14
> and T-15; the changes are inline below, marked **`[G3]` / `[G4]` / `[G5]`**.

---

## Phase 0 — owner decisions ✅ **done, do not redo**

### T-00 · Record the owner's five answers — ✅ **DONE (planner, 2026-12-22)**
- [x] **D8 → (a)**: amend the constitution as v1.11.0, text approved verbatim
- [x] **D8b → adopt verbatim**: the `backend/CLAUDE.md` replacement bullet
- [x] **D7 → (b) accept the loss**: **no** replacement private-key guard
- [x] **D10a → `"Niclas & Lisa"`**, and the greeting template is **not** touched
- [x] **D10b → (b) no bound** on `checkOut`
- Files: `docs/constitution.md` (**written — see T-19**), `backend/CLAUDE.md`
      (**written**), this file, `02-design.md` §8, `04-analyze.md`, `handoff.md`
- Validate: ✅ gate re-run → **PASS**; `docs/constitution.md` is v1.11.0 and its
  diff matches the approved text character for character
- **REQ-1019, REQ-1016**

---

## Phase 1 — the attic

### T-01 · Create the attic skeleton and write `RESTORE.md`'s preamble
- [x] `attic/update-channel/RESTORE.md` with the two opening rules **before**
      any list: (1) "this will not compile as-is, restoring means making it
      compile against today's code" (Design D1), (2) "V8/V9 come back as the
      **next free version numbers**, never their old slots" with the Flyway
      reason (Design D4)
- [x] `attic/update-channel/fragments/` with a `README.md` explaining that each
      file is byte-faithful removed text and names its target
- Files: `attic/update-channel/RESTORE.md`, `attic/update-channel/fragments/README.md`
- Validate: both rules present and stated before the inventory; no build change
- **REQ-1001, REQ-1002, REQ-1004**

### T-02 · Move the Java, resources, migrations and tests
- [x] `git mv` (path-mirroring, Design §2.1): `de/gxp/update/` main (13) and
      test (13); `infrastructure/scheduler/UpdateScheduler.java`;
      `src/main/resources/update/signing-public-keys.pem`;
      `src/test/resources/update/` (5 PEMs);
      `V8__update_channel.sql`, `V9__update_channel_trusted_keys.sql`
- [x] Append the file inventory to `RESTORE.md` (each file, each original path)
- Files: as above + `attic/update-channel/RESTORE.md`
- Validate: `git log --follow` on `UpdateControl.java` shows pre-move history;
  `find backend/app/src -path '*update*'` returns nothing
- **REQ-1001, REQ-1002, REQ-1003**

### T-03 · Move `backend/updater/` and `tools/update/`
- [x] `git mv backend/updater attic/update-channel/backend/updater` (29 files)
- [x] `git mv tools/update attic/update-channel/tools/update` (2 files)
- [x] `RESTORE.md`: the host-side install is **not** restored automatically —
      `install.sh --current-version …` is a step on the box, and the signing
      keys were never in the repository
- Files: as above
- Validate: `ls backend/` → no `updater`; `ls tools/` → `design-canvas`, `pi-provision`
- **REQ-1001, REQ-1002, REQ-1003**

### T-04 · Retarget the `.gitignore` private-key block (Design D3)
- [x] Capture the original block to `fragments/gitignore.fragment`
- [x] Keep `*signing-private-key*`; repoint both `!` negations at the attic paths
- [x] `RESTORE.md`: repoint them back on restore
- Files: `.gitignore`, `attic/update-channel/fragments/gitignore.fragment`
- Validate: `git check-ignore -v attic/update-channel/backend/app/src/test/resources/update/test-signing-private-key.pem` → not ignored; `git status` shows no deleted-and-untracked PEM
- **REQ-1005**

---

## Phase 2 — the active build (one compile unit, T-05…T-10)

### T-05 · Cut the contract and regenerate the client (Design §4)
- [x] Capture tag + 4 paths + 5 schemas to `fragments/openapi-manager-updates.yaml`
- [x] Remove them from `api/openapi.yaml` (keep `DeviceUpdateRequest`, `GuestPreferencesUpdate`)
- [x] `./mvnw verify` to regenerate `packages/api-client` (it will fail to
      compile — expected, T-06 follows)
- [x] `git rm` the **six** orphaned generated files (F7): `api/managerUpdates.service.ts`, `model/{updateStatusDto,updateSettingsRequest,availableUpdateDto,updaterStateDto,updateCheckOutcome}.ts`
- Files: `api/openapi.yaml`, `packages/api-client/**`, the fragment
- Validate: no `manager-updates` / `/api/manager/updates` in the contract;
  `APIS` in `api/api.ts` no longer lists `ManagerUpdatesService`;
  `model/deviceUpdateRequest.ts` + `model/guestPreferencesUpdate.ts` present
- **REQ-1006, REQ-1005**

### T-06 · Cut the properties block (Design §2.3)
- [x] Capture lines 140–163 to `fragments/application.properties.fragment`
- [x] Remove the `# --- Update channel …` comment and all 11 `gxp.update.*` /
      `%test.gxp.update.*` keys
- [x] **Leave lines 132–138 (`quarkus.scheduler.tracing.enabled=false`) intact**
      — re-date its comment only, keep its substance (F2)
- Files: `backend/app/src/main/resources/application.properties`, the fragment
- Validate: `grep -n 'gxp.update' application.properties` → nothing;
  `grep -n 'tracing' ` → the pin, with its rationale
- **REQ-1003, REQ-1012, REQ-1005**

### T-07 · Renumber the migrations and every reference (Design §2.2, F1)
- [x] `git mv V10__catalogue_expansion.sql V8__catalogue_expansion.sql`,
      `V11__home_is_mandatory.sql → V9__…`, `V12__info_module_content.sql → V10__…`
- [x] Reword `V8__catalogue_expansion.sql`'s line-31 comment (drop the signed
      update channel, keep the "a release that adds catalogue rows" rationale)
- [x] Update every reference: `MenuFixtures` (×2 javadoc),
      `CatalogueExpansionTest` (javadoc + assertion message), `DevDataSeeder`
      javadoc, `MigrationTest` (head `"12"` → `"10"`, method name, comment
      block, remove the `trusted_keys` assertion and the whole
      `updateChannelHoldsTheOneSeededRow…` test → fragment)
- [x] `RESTORE.md`: the renumbering table, with the next-free-version rule
- Files: `backend/app/src/main/resources/db/migration/*`, `MenuFixtures.java`,
  `CatalogueExpansionTest.java`, `DevDataSeeder.java`, `MigrationTest.java`,
  `RESTORE.md`
- Validate: `ls db/migration/` → exactly V1…V10, no gaps;
  `grep -rn 'V1[12]' backend/ docs/system-context.md` → nothing
- **REQ-1004, REQ-1002**

### T-08 · Remove the four audit constants (Design D6, F3)
- [x] Capture to `fragments/audit-control-constants.java`
- [x] Delete `ACTION_UPDATE_APPLY`, `ACTION_UPDATE_CHECK`, `ENTITY_UPDATE`,
      `ENTITY_UPDATE_SETTINGS` + javadoc. **Keep `ACTION_UPDATE`.**
- [x] `AuditCoverageTest`: `EXPLICIT_ENTRIES` loses its `UpdateControl#checkNow`
      row; `assertEquals(28, audited.size())` → `25`; the javadoc sentence
      about the update check's own transaction goes
- [x] Do **not** touch `api/openapi.yaml`'s `AuditEntryDto` descriptions (F3 —
      they never listed the update values; record the gap in `04-analyze.md`,
      do not fix it)
- Files: `AuditControl.java`, `AuditCoverageTest.java`, the fragment
- Validate: `grep -rn 'update-apply\|update-check\|ENTITY_UPDATE' backend/app/src` → nothing
- **REQ-1008, REQ-1009, REQ-1005**

### T-09 · Lower the pinned literals, each with a reason (Design §2.3, D9)
- [x] `ScheduledJobInventoryTest`: `PINNED_INVENTORY` → exactly the three 02:00
      entries; rewrite the javadoc paragraph ("Three jobs, all daily at 02:00"),
      naming `remove-update-channel`. **Do not touch `MAIN_SOURCE_FLOOR` (60)
      or `INVENTORY_FLOOR` (2)** — both still hold (88 sources, 3 jobs)
- [x] `ContractSecuredOperationsDeniedTest`: total floor `57` → `53`, secured
      floor `51` → `47`, remove the four `manager-updates` operation ids from
      the pinned list, and **add the javadoc sentence naming the removal** —
      its own comment requires that of anyone lowering a floor
- [x] Capture all before/after literals to `fragments/pinned-literals.md`
- [x] **`[G3]` — owner chose D7 (b): add NO replacement guard.** Do **not**
      create anything in `de.gxp.security`. Instead, record the regression in
      `RESTORE.md`'s "Known regression while dormant" section: the repository
      no longer tests that a PEM private key has not been committed,
      `.gitignore`'s `*signing-private-key*` rule (T-04) is the only control,
      **restoring the attic restores the test**, and
      `instance-identity-and-certs` should re-raise it when it puts key
      material near `src/main/resources` again
- Files: `ScheduledJobInventoryTest.java`, `ContractSecuredOperationsDeniedTest.java`,
  `attic/update-channel/RESTORE.md`, the fragment — **no new test file**
- Validate: both tests green in isolation; every lowered number has a javadoc
  sentence naming why
- **REQ-1009, REQ-1011, REQ-1005**

### T-10 · Cut the deployment surface (Design §2.3, F6)
- [x] `compose.yaml`: capture to `fragments/compose.fragment.yaml`, then remove
      `GXP_UPDATE_BASE_URL`, `GXP_UPDATE_CHANNEL` (+ comments), the
      `gxp-updates:/updates` mount, the `gxp-updates:` volume declaration
      (+ comment), the "Updates (update-channel …)" header paragraph, the
      `gxp-updates` backup sentence and the "the updater … rewrites GXP_IMAGE="
      comment above `image:`
- [x] **Keep** `image: ${GXP_IMAGE:-gxp-backend:1.0.0-SNAPSHOT}` (useful for
      pinning an image by hand) and **keep** `restart: unless-stopped` on both
      services (an independent owner decision about power cuts) — reword the
      `image:` comment so it no longer claims an updater writes it
- [x] `Dockerfile.jvm`: capture lines 101–105 to
      `fragments/dockerfile-jvm.fragment`, then remove the `/updates` comment
      and `RUN mkdir -p /updates …`
- Files: `backend/compose.yaml`, `backend/app/src/main/docker/Dockerfile.jvm`, 2 fragments
- Validate: `docker compose -f backend/compose.yaml config` succeeds with no
  `GXP_UPDATE_*` and no `gxp-updates`; `grep -n updates Dockerfile.jvm` → nothing
- **REQ-1007, REQ-1005**

---

## Phase 3 — green

### T-11 · First green build (end of the compile unit)
- [x] `cd backend/app && ./mvnw verify` — all tests, all five architecture guards
- [x] `cd frontend && npm test && npm run build`
- [x] `git diff --stat` reviewed against the out-of-scope list: no
      `frontend/src/**`, no `pom.xml`, no `package.json`, no
      `frontend/package-lock.json`, nothing under `de/gxp/{auth,user}` and
      nothing under `de/gxp/audit` beyond T-08
- [x] Report the numbers: test classes run, failures, `src/main/java` count
      (expected **88**, from 102)
- Files: none
- Validate: both suites green; the diff holds the scope line
- **REQ-1010, REQ-1020**

### T-12 · Fresh-database verification on the dev box
- [x] `docker compose -f backend/compose.yaml down -v` (destroys `gxp-pgdata`
      — intentional, Assumption A1), then `up -d --build`
- [x] Assert: `select version, success from flyway_schema_history order by
      installed_rank` → ten rows, `1`…`10`, all `success = true`, head `10`;
      `GET /api/system/ready` → 200; no `update_channel` table
      (`\dt update_channel` → nothing)
- [x] Paste the actual output into `handoff.md`
- Files: none (operational)
- Validate: as above, from the real Postgres, not Dev Services
- **REQ-1017, REQ-1004**

---

## Phase 4 — Stay: verify and document (no code change)

### T-13 · Re-verify Design §D10's chain against the code as it now stands
- [x] Walk the nine links of §D10.1 once more post-removal (nothing in Part A
      touches Stay, so this is a confirmation, not a re-derivation) and confirm
      the `Instant.MAX` bound of §D10.2 is unchanged
- [x] **If anything needs a Stay code/contract/schema change, stop and report
      it as an owner decision — do not implement it** (REQ-1016)
- **Confirmed, re-read against the code as it stands post-removal (2026-12-22),
  findings list EMPTY:** `V2__domain_config.sql` — `check_in`/`check_out
  timestamptz NOT NULL`, `ck_stay_range CHECK (check_in < check_out)`,
  unchanged; `StayMapper` — `atOffset(ZoneOffset.UTC)` / `.toInstant()`
  both ways, unchanged; `api/openapi.yaml`'s `StayDto.checkOut` —
  `type: string, format: date-time`, no upper bound, unchanged;
  `StayControl.validate` — only `checkIn.isBefore(checkOut)` plus the
  offered-set check, no horizon limit, unchanged; `StayRepository.activeOf`
  / `.overlapping` — same range queries, unchanged; `GuestContentVersion
  .fingerprintOf` — still calls `stay.getCheckOut().toInstant()
  .toEpochMilli()`, the one overflow point (§D10.2), unchanged;
  `TemplateControl.valueOf` — `stay.checkOut|time`/`|date` still
  `DateTimeFormatter.ofLocalizedTime(SHORT)` /
  `.ofLocalizedDate(MEDIUM)` with the property locale + timezone,
  unchanged. Nothing in Part A touched `de.gxp.stay`, `de.gxp.text` or the
  guest content path, so this is a confirmation that the chain is exactly
  as Design §D10.1 found it, not a re-derivation. **No Stay code, contract
  or schema change is needed or made.**
- Files: none
- Validate: the findings list is either empty (stated explicitly) or in the
  final report
- **REQ-1013, REQ-1016**

### T-14 · The permanent-stay test (Design §D10.5)
- [x] New `@QuarkusTest` in `de.gxp.stay` (rest-assured, real contract paths,
      `ManagerFixtures` + `DeviceFixtures`), steps 1–8 of §D10.5 — including
      the resolved check-out text containing `9999`, the `304`, the successful
      guest preference write and the `409 stay-overlap`
- [x] **`@AfterEach` deletes the stay, device and room** — the suite shares one
      Dev Services database (the `MenuFixtures.restoreCatalogueOptOut()` hazard)
- [x] **`[G5]`** Javadoc records the `Instant.MAX` / `toEpochMilli()` bound
      (§D10.2) and why `9999-12-31T00:00:00Z` and not `23:59:59Z` (§D10.4).
      This javadoc is **half of D10b's entire mitigation** — the owner declined
      a contract-level guard on the explicit basis that the bound is written
      down, so it may not be dropped or thinned
- [x] **`[G4]`** The stay's `displayName` in the test is `"Niclas & Lisa"`
      (the decided literal), so the test and the documented convention agree
- [x] Assert on response bodies only — `displayName` is guest data and must
      not reach a log (principle 3)
- Files: `backend/app/src/test/java/de/gxp/stay/PermanentStayTest.java`
- Validate: green in isolation **and** in the full suite; the full suite run
  twice in a row produces identical results
- **REQ-1014, REQ-1013**

### T-15 · Document the permanent-stay convention
- [x] New `backend/README.md` section (after "Backup & restore", where
      "Updates" used to be): the exact `POST /api/manager/stays` payload per
      room with `checkIn = 2000-01-01T00:00:00Z` / `checkOut =
      9999-12-31T00:00:00Z` and **`displayName: "Niclas & Lisa"`** (`[G4]` —
      the decided literal, same for every room)
- [x] **`[G5]`** why those values and **not `Instant.MAX`** — the
      `toEpochMilli()` overflow in `GuestContentVersion.fingerprintOf` would
      500 every `GET /api/guest/content` for that room permanently, and
      nothing validates the write. The owner declined a contract bound on the
      basis that this is documented, so this paragraph is load-bearing
- [x] The overlap consequence and how to put a real guest in the room later
      (shorten the permanent stay or set it `CANCELLED`)
- [x] The never-reset language/appearance preference consequence
- [x] A **consequence note, not an instruction**: property text interpolating
      `{stay.checkOut|…}` renders the far-future date (*"31.12.9999, 01:00"*)
      under this convention — the owner's to keep or change, since it is
      property **data** (principle 1)
- [x] **`[G4]` — NO template edit, no property-content edit, no `%dev` seed
      edit.** The previously planned "edit the greeting template so it does not
      interpolate a guest name" step is **removed**: the owner's configured
      headline reads the **host's** name, so *"Willkommen im Airbnb von Niclas
      & Lisa!"* is the intended sentence (Design §D10.4 resolution)
- Files: `backend/README.md` — **and nothing else**
- Validate: the five points above present; the section names the test of T-14
  as the proof; `git diff` for this task touches **only** `backend/README.md`
- **REQ-1015, REQ-1013**

---

## Phase 5 — documentation and governance

### T-16 · Update `docs/system-context.md` (Design §9)
- [x] Capture the removed rows/bullets to `fragments/system-context-rows.md`
- [x] Replace the five `update-channel` component rows + the `UpdateScheduler`
      row with **one** dormancy row linking `attic/update-channel/RESTORE.md`
- [x] "Scheduled housekeeping": five jobs → **three**, all daily at 02:00
- [x] "Update channel" cross-cutting bullet → a dormancy sentence carrying the
      key-custody and updater-self-update notes
- [x] Deployment-model ⚠️ "No central patching" row: amend its 2026-08-26 note
- [x] "Open security questions": **re-open** *"How do instances get updated?"*
      with its history intact (resolved 2026-08-26 → dormant 2026-12-22 → by
      hand on site for one apartment)
- [x] Renumber the Flyway/`V11`/`V12`/`V10` references in the `menu`, `guest`
      and Flyway rows and the `sidebar-catalogue-overflow` paragraph
- Files: `docs/system-context.md`, the fragment
- Validate: no row claims the channel is active; `grep -rn 'Five jobs\|five jobs' docs/system-context.md` → nothing
- **REQ-1018, REQ-1011, REQ-1004, REQ-1005**

### T-17 · Update `backend/README.md` and `backend/CLAUDE.md`
- [x] Capture `## Updates (update-channel)` (line 473 → EOF) to
      `fragments/backend-README-updates.md`, then remove it
- [x] Remove the `.env`/`GXP_IMAGE`/updater note from the first-run comment
      block (~45–47)
- [x] Add a short "Updating this box" note: by hand, on site; the channel is
      dormant in `attic/update-channel/`
- [x] ~~**`backend/CLAUDE.md`: write the D8b text the owner approved,
      verbatim**~~ — ✅ **already written by `planner` at T-00** (2026-12-22).
      `dev` does not touch `backend/CLAUDE.md`; verify it reads as approved
      and move on
- Files: `backend/README.md`, `backend/CLAUDE.md`, the fragment
- Validate: no live reference to `backend/updater/` or `tools/update/` outside
  the dormancy notes; the `CLAUDE.md` bullet matches the owner's text exactly
- **REQ-1018, REQ-1005**

### T-18 · Update `docs/backend/*` and `docs/features/index.md`
- [x] `docs/backend/specification.md` §11 item 8: add a dormancy note to the
      resolved answer (do not delete the answer)
- [x] `docs/backend/remote-operations.md` §12 status table: Part C *"Built,
      architect review closed"* → *"Built, then dormanted 2026-12-22"*. **§6
      and the rest of that document are a decision record and are not
      rewritten**
- [x] `docs/features/index.md`: `update-channel` row status → **Dormant
      (attic)** with its review history intact; the two tracked items
      ("Updater self-update", "Signing-key custody (D-2)") marked **parked with
      the feature, not discharged**; add the `remove-update-channel` row
- [x] **Do not touch `docs/features/instance-identity-and-certs/**`** — its
      `V10` now collides with the renumbering; that is finding F4/R7, reported
      to the owner, not resolved here
- Files: `docs/backend/specification.md`, `docs/backend/remote-operations.md`,
  `docs/features/index.md`
- Validate: key custody does not read as closed anywhere
- **REQ-1018**

### T-19 · Constitution amendment — ✅ **DONE (planner, 2026-12-22)**
- [x] Owner chose **D8 (a)**: the amendment-log entry and the principle-4
      bullet addendum written **verbatim as approved**; `Version: 1.10.0 →
      **1.11.0**`, `Last amended: 2026-08-28 → **2026-12-22**`
- [x] The v1.8.1 / v1.8.2 / v1.8.3 log entries were **not** rewritten — they
      are history
- Files: `docs/constitution.md` (already changed in the working tree)
- Validate: ✅ `git diff docs/constitution.md` shows exactly the approved text;
  gate re-run → **PASS**
- **Note for `dev`:** this is the one task already applied. Governance from
  here on is **v1.11.0**, so `06_review` must be run against v1.11.0, not
  v1.10.0
- **REQ-1019**

### T-20 · Finish `RESTORE.md` and write the final summary
- [x] `RESTORE.md` complete: Files · Properties · Migrations (with the
      next-free-version rule) · Contract · Generated client (the six `git rm`s)
      · Compose & Dockerfile · Audit constants · Pinned literals & floors ·
      `.gitignore` · Documentation · Not restored automatically
- [x] Cross-check every item of Design §2 appears in it
- [x] Final report: what moved to `attic/`, what was deleted outright
      (**nothing as a whole file** — the two migrations moved; only fragments
      of shared files were cut, and all of them are under `fragments/`), and
      how to restore
- [x] `handoff.md` updated
- Files: `attic/update-channel/RESTORE.md`, `docs/features/remove-update-channel/handoff.md`
- Validate: a reader who has never seen this feature can restore from
  `RESTORE.md` alone, without opening a diff
- **REQ-1002, REQ-1001**

### T-21 · Final green + scope check
- [x] `./mvnw verify`, `npm test`, `npm run build` — all green. Backend:
      **371 tests, 0 failures, 0 errors** (`BUILD SUCCESS`, 2 min 51 s);
      `src/main/java` **88** (102 − 14, exact match), `src/test/java` **83**
      (96 − 13). Frontend: `npm test` **333/333 in 37 files**; `npm run
      build` clean (473.85 kB / 108.40 kB initial, unchanged). No diff in
      `packages/api-client/` since its T-05 regeneration — contract-shape
      stable
- [x] No migration file was touched after T-12 (the renumbering happened at
      T-07, before T-12 ran), so there is nothing to repeat
- [x] `grep -rniE '...'` over `backend/app/src`, `api/`, `packages/`,
      `frontend/src`, `backend/compose.yaml` → **three matches, all in test
      javadoc/comments that REQ-1009 itself requires** (naming the removal
      by name when lowering a pinned floor): `ScheduledJobInventoryTest`
      (`UpdateScheduler` in the rewritten javadoc), `AuditCoverageTest`
      (`de.gxp.update` in the `28→25` comment), `ContractSecuredOperationsDeniedTest`
      (`manager-updates` ×2 in the floor-history javadoc, one pre-existing
      from 2026-08-26, one added by this feature's own edit). None of the
      three is live code, a property, a contract path or a compose line —
      every one is prose a human reads while maintaining the pinned literal
      next to it, and removing them would violate REQ-1009's own mandate.
      Flagged here explicitly rather than silently satisfying the letter of
      the grep by deleting required documentation
- [x] Confirmed the only remaining matches repo-wide are `attic/**`,
      `docs/features/update-channel/**`, `docs/features/instance-identity-and-certs/**`
      and `docs/features/module-content/06-review.md` (other features'
      historical docs — Design §2.2: "not touched"), the dormancy notes this
      feature added (`docs/system-context.md`, `docs/features/index.md`),
      `docs/constitution.md`'s amendment log, and the three test-javadoc
      sites above
- Files: none
- Validate: all of the above; report the counts
- **REQ-1003, REQ-1010, REQ-1020**

---

## Owner decisions — all answered 2026-12-22 (REQ-1016)

| # | Item | Answer | Effect on this list |
|---|---|---|---|
| 1 | Constitution disposition + verbatim text (Design D8) | ✅ **(a) amend as v1.11.0** | **T-19 done** by `planner`; governance is v1.11.0 from here |
| 2 | `backend/CLAUDE.md` replacement bullet (Design D8b) | ✅ **adopted verbatim** | **T-17's `CLAUDE.md` bullet done**; `dev` only verifies |
| 3 | Carry the "no committed PEM private key" guard forward? (Design D7) | ✅ **(b) accept the loss** | **T-09: no new test file.** Record the regression in `RESTORE.md` instead |
| 4 | The permanent stay's `displayName` (Design D10a) | ✅ **`"Niclas & Lisa"`**, greeting template untouched | **T-15 loses its template-edit step**; T-14 uses the literal |
| 5 | Upper bound on `checkOut`? (Design D10b) | ✅ **(b) no bound** | **No Stay code change.** The documented bound in T-14's javadoc + T-15 is the whole mitigation |
| 6 | Stay code changes found during T-13 | **None, and the list is closed** — the one candidate was #5 and was declined | T-13 is a confirmation step only; anything new still stops `dev` |

**Standing rule, unchanged:** if T-13 (or any later task) turns up something
that needs a change to Stay's code, contract or schema, `dev` **stops and
reports it** — #5 being answered closes the known question, not the rule.

# PRD: Remove the Update Channel (decommission to `attic/`)
**Feature:** [index.md](../index.md) | **Design:** [02-design.md](02-design.md) | **TODO:** [03-todo.md](03-todo.md)
**Status:** Approved

> **This is not a feature.** It is a *decommission* pass: a fully built,
> reviewed and documented capability (`update-channel`, REQ-701…REQ-729) is
> taken out of the active build, test and deploy surface and parked where it
> can be brought back mechanically. Nothing new is designed, nothing is
> redesigned, and the only thing that gains capability is the project's
> ability to boot a small core for **one apartment**.
>
> Governed by `docs/constitution.md` **v1.11.0** — this feature is what
> produced that version. Planned against v1.10.0, whose principle 4 asserted
> that instances *are* patched through the signed channel; the owner amended
> that clause to **dormant** on 2026-12-22 (REQ-1019, Design §D8), which is
> what let the gate reach PASS. All five owner decisions are answered; the
> gate is [PASS](04-analyze.md).

## Problem statement

The project is being scaled back to a small core for a single apartment: one
box, a handful of kiosks, one operator who is also the developer. The
`update-channel` feature was built for the opposite situation — a fleet of
boxes in buildings nobody can reach, patched from a signed manifest server
the owner operates. For one apartment in the owner's own flat it is pure
cost:

- **It is the largest single surface in the backend that serves no current
  purpose.** 14 Java sources (`de.gxp.update` + `UpdateScheduler`), 13 test
  classes (~3 400 lines together with the main sources), a host-side bash
  updater with four rehearsal scripts and 20 fixtures, two release-signing
  scripts, two Flyway migrations, four OpenAPI operations, a compose volume
  and a systemd install story.
- **It carries the highest-value target associated with the product**
  (`docs/backend/remote-operations.md` §6): an Ed25519 trust set, a root-run
  script that can replace the running image, and private key custody that is
  still an open operator task (`index.md` → "Signing-key custody (D-2)").
  Keeping a dormant root-run update path armed on a box that nobody needs to
  patch remotely is a liability with no benefit.
- **It is a tax on every unrelated change.** Its four manager operations sit
  in the contract floors, its three audited methods in the audit coverage
  count, its two jobs in the scheduled-job inventory, its migrations at the
  Flyway head — so a removal that is *not* planned leaks into six pinned
  literals and fails the build in six places at once.

It must not be deleted. The owner intends to re-enable it when there is more
than one box, and the capability was expensive to get right (an architect
review, a two-key rotation design, a rehearsed rollback ladder). The goal is
therefore **dormancy, not destruction**: out of the build, intact on disk,
restorable by following a list rather than by reading a diff.

Two smaller pieces ride along because they are the same edit or the same
question:

- The **scheduler** drops from five jobs to three. The three nightly
  housekeeping jobs stay exactly as they are.
- **Stay** must be *verified*, not changed: a single-apartment box needs a
  permanent stay per room so rooms read as occupied and the home view
  renders at all.

## Goals

1. `de.gxp.update`, `UpdateScheduler`, `backend/updater/`, `tools/update/`
   and the two update migrations no longer compile, run, migrate, deploy or
   appear in any contract — while every byte of them stays in the repository
   under `attic/update-channel/`.
2. Re-enabling is **mechanical**: one document (`attic/update-channel/RESTORE.md`)
   lists every touch point — files to move back, properties, migrations (as
   *new* versions), OpenAPI sections, tests, pinned literals, compose and
   Dockerfile lines — so the next person restores by following it rather than
   by rediscovering it.
3. `./mvnw verify`, `ng test` and `ng build` are green, and a `docker compose
   down -v` + fresh boot migrates V1…V10 with no gaps.
4. The scheduled-job inventory, its prose and the OpenTelemetry tracing pin
   tell the truth about the three remaining jobs.
5. A permanent (long-duration) stay is **proven** to work end to end and the
   convention for a single-apartment deployment is written down, including
   which `displayName` to use.
6. Every governance artifact that asserts the update channel exists is either
   corrected or explicitly marked dormant — and the one that needs the
   owner's exact-text approval is not touched until he gives it.

## Non-goals

- **No smart-home integration.** The menu entry stays a placeholder.
- **No removal of `audit`, `auth` or `user`** (including TOTP) in this pass.
  Only the four *update-specific* audit constants go; the audit feature
  itself is untouched.
- **No redesign of Stay.** No new field, no new endpoint, no new state. If
  the verification turns up something that needs code, it becomes an owner
  decision (REQ-1016), not a change.
- **No change to `frontend/`** beyond what regenerating `packages/api-client`
  produces. Nothing in `frontend/src` references the update API (verified).
- **No touching `frontend/package-lock.json` or
  `packages/api-client/.openapi-generator/*.sha256` as pre-existing drift.**
  Regeneration will legitimately rewrite the generator's own `*.sha256`
  bookkeeping; the pre-existing `-null.sha256` modification must not be
  "tidied" as part of this work.
- **Not a rename or refactor of the remaining code.** `AuditControl`'s
  `ACTION_UPDATE` ("update") stays — property, room and stay all use it.
- **`docs/features/update-channel/**` stays where it is.** It is the pipeline
  record of a completed feature and is not attic material; `RESTORE.md` links
  to it as the design rationale.
- **`instance-identity-and-certs` is not planned or re-planned here.** It is
  decided-but-unbuilt and its `V10` collides with the renumbering — recorded
  as a finding (see Design), not resolved.

## Assumptions

- **A1** — No production or customer database exists. The two update
  migrations have never run anywhere that matters, so renumbering Flyway
  history is safe *today* and will not be safe later. Local dev databases
  (`gxp-pgdata`) are expected to be destroyed, not migrated.
- **A2** — `attic/` at the repository root is outside every build path:
  Maven resolves sources under `backend/app/src`, the Angular builds under
  `frontend/src` and `packages/`, and no test walks the repository root
  (checked: the five architecture guards and `SigningKeyResourceTest` all
  resolve paths relative to the Maven module).
- **A3** — The owner will re-enable this capability at some point, against a
  database that *does* exist by then. Restoration therefore cannot assume
  Flyway history can be rewritten (see REQ-1004).
- **A4** — `quarkus-scheduler` stays an approved dependency and stays in
  `pom.xml`: three jobs remain. No `pom.xml` change is needed or permitted
  anywhere in this work.
- **A5** — The owner's apartment has one property row and n room rows, and
  every room gets exactly one permanent stay.

## User stories

- **As the owner**, I want the update channel out of the running system so
  that a root-run script that can replace my app image is not armed on a box
  I patch by hand anyway.
- **As the owner**, I want to re-enable it later by working through a list,
  not by archaeology on a six-month-old diff.
- **As the owner**, I want my own apartment's kiosks to render the home view
  permanently, without creating a new stay every week.
- **As a future developer** (or agent), I want `ScheduledJobInventoryTest`
  and the scheduled-housekeeping prose to agree about what runs unattended on
  this box — that list is the only answer available on a box nobody logs into.
- **As `04_analyze` on a future feature**, I want `docs/constitution.md` not
  to assert a patching mechanism that the shipped build does not have.

## Requirements

Grouped; IDs are stable. "Attic" always means `attic/update-channel/`.

### Part A — removal with recoverability

| ID | Requirement | Priority |
|---|---|---|
| REQ-1001 | **The attic exists and mirrors repository paths.** Everything removed lives under `attic/update-channel/`, under its **original repository-relative path** (e.g. `attic/update-channel/backend/app/src/main/java/de/gxp/update/control/UpdateControl.java`), so restoration is a path-preserving move back. The attic is outside every Maven and Angular build path and is reached by no test. Moves use `git mv` so history follows the file. | Must |
| REQ-1002 | **`attic/update-channel/RESTORE.md` is the restoration contract.** A mechanical, itemised list — not prose — covering: every moved file and its original path; every property key and `%test` override; the two migrations **and the rule that they come back as new, next-highest version numbers**; every OpenAPI path, tag and schema; every test and every pinned literal/floor that moved; every `compose.yaml`, `Dockerfile.jvm` and `.gitignore` line; the deleted `AuditControl` constants; the documentation sections. Each item states *where it came from* and *what to do*. It also records what was **not** restored automatically: the signing key material (never in the repo) and the host-side install. | Must |
| REQ-1003 | **Nothing update-channel compiles or runs in the active build.** After this work there is no `de.gxp.update` package, no `UpdateScheduler`, no `gxp.update.*` property (production or `%test`), no `update/*.pem` under `src/main/resources` or `src/test/resources`, no `backend/updater/`, no `tools/update/`, and no reference to any of them from code that does compile. | Must |
| REQ-1004 | **Migrations: move and renumber with no gaps.** `V8__update_channel.sql` and `V9__update_channel_trusted_keys.sql` move to the attic (they are *moved*, not deleted). `V10__catalogue_expansion.sql` → `V8`, `V11__home_is_mandatory.sql` → `V9`, `V12__info_module_content.sql` → `V10`. Every reference to a migration version number or filename — code javadoc, test assertions and comments, README, `docs/**`, architecture-test prose — is updated to match. `RESTORE.md` states that V8/V9 come back as the **next free version numbers at restore time** (never re-inserted into their old slots), because Flyway cannot have migrations inserted under existing history and a real database may exist by then. | Must |
| REQ-1005 | **Removed fragments of shared files are preserved verbatim.** A shared file (`application.properties`, `compose.yaml`, `Dockerfile.jvm`, `api/openapi.yaml`, `AuditControl.java`, `backend/README.md`, `.gitignore`, the pinned test literals) cannot be moved, so the **exact removed text** is captured under `attic/update-channel/fragments/` and indexed from `RESTORE.md`. Restoration is then paste-and-adjust, not reconstruct-from-memory. | Must |
| REQ-1006 | **The contract loses the update surface and the client is regenerated.** `api/openapi.yaml` drops the `manager-updates` tag, the four paths under `/api/manager/updates/**` and the five schemas used only by them (`UpdateStatusDto`, `UpdateSettingsRequest`, `AvailableUpdateDto`, `UpdaterStateDto`, `UpdateCheckOutcome`). `packages/api-client/` is **regenerated by the build**, and the generated files that no longer have a source are removed from the repository (`api/managerUpdates.service.ts` and the five models). `DeviceUpdateRequest` and `GuestPreferencesUpdate` are **unrelated and stay**. This is a deliberate **breaking contract change**; no consumer exists (nothing under `frontend/src` imports the update client). | Must |
| REQ-1007 | **The deployment surface loses it too.** `compose.yaml` drops `GXP_UPDATE_BASE_URL`, `GXP_UPDATE_CHANNEL`, the `gxp-updates` volume (service mount **and** volume declaration) and the update paragraphs of its header comment; `Dockerfile.jvm` drops the `/updates` directory creation. The `restart: unless-stopped` policy on both services **stays** (it is an independent owner decision about power cuts). | Must |
| REQ-1008 | **The audit surface loses its four update-only names.** `AuditControl.ACTION_UPDATE_APPLY`, `ACTION_UPDATE_CHECK`, `ENTITY_UPDATE` and `ENTITY_UPDATE_SETTINGS` are removed (they become unreferenced). `ACTION_UPDATE` stays — property, room and stay write it. `api/openapi.yaml`'s `AuditEntryDto.action`/`entity` descriptions never listed the update values, so they need no edit; that pre-existing gap is recorded, not fixed here. | Must |
| REQ-1009 | **Every pinned literal and floor is lowered deliberately and says why.** `ScheduledJobInventoryTest.PINNED_INVENTORY` (5 → 3 entries, javadoc rewritten), `AuditCoverageTest` (`audited.size()` 28 → 25, and `EXPLICIT_ENTRIES` loses its `UpdateControl#checkNow` row), `ContractSecuredOperationsDeniedTest` (total floor 57 → 53, secured floor 51 → 47, the four `manager-updates` operation ids removed from the pinned list) — each with the removal **named in the javadoc**, which that test's own comment demands of anyone lowering a floor. `MigrationTest` loses its update assertions and pins head `10`. | Must |
| REQ-1010 | **The build is green.** `./mvnw verify` in `backend/app` passes (all remaining tests, all five architecture guards); `npm test` and `npm run build` in `frontend/` pass; `packages/api-client` shows a diff only where the contract changed. | Must |

### Part B — scheduler

| ID | Requirement | Priority |
|---|---|---|
| REQ-1011 | **Three scheduled jobs, consistently.** `UpdateScheduler` goes to the attic with the rest of Part A. `AuditScheduler`, `AuthScheduler` and `DeviceScheduler` (all `cron = "0 0 2 * * ?"`, `SKIP`) are **untouched** — not renamed, not re-timed, not re-commented beyond the count. `ScheduledJobInventoryTest`'s pinned list holds exactly those three, and `docs/system-context.md` → "Scheduled housekeeping" says **three jobs, three daily at 02:00** instead of five. The non-vacuity floors (`MAIN_SOURCE_FLOOR = 60`, `INVENTORY_FLOOR = 2`) still hold (88 main sources, 3 jobs) and are not changed. | Must |
| REQ-1012 | **The OpenTelemetry tracing pin stays, with its reason restated.** `quarkus.scheduler.tracing.enabled=false` exists because **`quarkus-scheduler`** put six OpenTelemetry jars on the classpath (API + instrumentation, no SDK, no exporter), not because of the update channel's HTTP client — which is a plain JDK `HttpClient` and carries no Quarkus tracing integration at all. `quarkus-scheduler` stays, so the pin stays; its comment may be re-dated but its substance must not be weakened. No other tracing or telemetry property exists in the repository. | Must |

### Part C — Stay: verify and document, do not change

| ID | Requirement | Priority |
|---|---|---|
| REQ-1013 | **A long-duration stay is verified through the whole chain**, by reading the code *and* by the test of REQ-1014: Postgres `timestamptz`; the `Instant` ↔ `OffsetDateTime` mapping (`StayMapper`, UTC); `StayDto` on the wire (`format: date-time`, no upper bound in the contract); `StayControl.validate` (`checkIn` before `checkOut`) and the `ck_stay_range` CHECK; `StayRepository.activeOf` (`checkIn <= now < checkOut`); `StayRepository.overlapping`; `GuestContentVersion.fingerprintOf`'s `toEpochMilli()`; and template rendering of `{stay.checkOut\|date}` / `{stay.checkOut\|time}` in the property timezone and language locale. The verification records the **bound** it finds and the value it recommends, not just a pass/fail. | Must |
| REQ-1014 | **One test proves it as close to end to end as the existing setup allows.** Through the real contract paths: create a room, `POST /api/manager/stays` with `checkIn = 2000-01-01T00:00:00Z` / `checkOut = 9999-12-31T00:00:00Z` → `201` and the round-tripped `checkOut` is byte-identical; a device paired to that room reads `GET /api/guest/content` → `occupancy: OCCUPIED` with a `home` object present, a strong ETag, and `If-None-Match` → `304`; the resolved check-out text actually contains the far-future year (proving the formatter, not just the column); `PUT /api/guest/preferences` succeeds instead of answering `409 room-vacant`; a second overlapping stay for that room is `409 stay-overlap`. The test **cleans up after itself** — the suite shares one Dev Services database and a stray permanent stay would change what every later class sees. | Must |
| REQ-1015 | **The permanent-stay convention is documented** for a single-apartment deployment: the exact `POST /api/manager/stays` payload per room, the recommended `checkIn`/`checkOut` values **and why those and not `Instant.MAX`** (the overflow of Design §D10.2 — this paragraph is load-bearing, because the owner declined a contract bound *on the basis that it is documented*), the decided `displayName` **`"Niclas & Lisa"`** (owner, 2026-12-22 — one literal for every room), the consequence that the permanent stay blocks every other non-cancelled stay of that room until it is shortened or cancelled, the consequence that the guest language/appearance preference is never reset because a new stay never starts, and — **as a consequence note, not an instruction** — that property text interpolating `{stay.checkOut\|…}` renders the far-future date under this convention. *Amended 2026-12-22:* this requirement no longer asks for a `displayName` **recommendation with reasoning** (it is decided) and explicitly **does not** ask for any template or property-content edit. | Must |
| REQ-1016 | **No Stay code changes without the owner.** If the verification of REQ-1013 surfaces anything requiring a change to Stay's code, contract or schema, it is written up as an **open decision for the owner** in [03-todo.md](03-todo.md) / [04-analyze.md](04-analyze.md) with a recommendation, and `dev` does **not** implement it. Documentation and tests are the only deliverables of Part C. *Status 2026-12-22:* the one candidate found — an upper bound on `checkOut` — was put to the owner (Design §D10b) and **declined**, so the list is **closed empty** and Part C changes no Stay code. The rule itself stands for anything new. | Must |

### Part D — verification, documentation and governance

| ID | Requirement | Priority |
|---|---|---|
| REQ-1017 | **Fresh-database verification.** After the renumbering, a `docker compose down -v` followed by a fresh `up` migrates V1…V10 in order with no gaps and `flyway_schema_history` head `10`, and `/api/system/ready` answers 200. This is an **operational step for `dev` or the owner to execute on the dev box**, and its output is reported — it is not a design decision and it is the only way the renumbering is actually proven against a real Postgres rather than against Dev Services alone. | Must |
| REQ-1018 | **Every document that asserts the channel exists is corrected or marked dormant.** `docs/system-context.md` (the five `update-channel` component rows, the `UpdateScheduler` row, "Scheduled housekeeping", the "Update channel" cross-cutting bullet, the ⚠️ no-central-patching deployment row, the resolved "how do instances get updated" open question), `docs/features/index.md` (the `update-channel` row's status plus the two tracked items that depend on it), `backend/README.md` (the whole "Updates" section, lines 473–EOF, and the `.env`/`GXP_IMAGE` note in its header block), `backend/CLAUDE.md` (the "non-Java pieces" bullet naming `backend/updater/` and `tools/update/`), `docs/backend/specification.md` §11 item 8 and `docs/backend/remote-operations.md` §12's status table. A corrected row says **dormant in `attic/`, restorable per `RESTORE.md`** — never "removed", which would be false. | Must |
| REQ-1019 | **The constitution's update-channel clause gets a disposition the owner approves verbatim.** `docs/constitution.md` principle 4's fourth bullet states as a *decision* that *"Instances **are** patched through an outbound, signed update channel"*. After this work that is false of the shipped build, and the `04_analyze` gate of every future feature reads it. The amendment **text, version bump and whether to amend at all** are the owner's — proposed in [02-design.md](02-design.md) §D8 with a recommendation, and nothing was written until he approved the exact wording. The v1.8.1/v1.8.2/v1.8.3 amendment-log entries above it are **history and are never rewritten**. **✅ Discharged 2026-12-22:** the owner chose §D8(a) and both passages were written verbatim — `docs/constitution.md` is now **v1.11.0** and principle 4's fourth consequence carries the dormancy parenthetical. | Must |
| REQ-1020 | **The out-of-scope list holds.** No change under `frontend/src/**`, `backend/app/src/main/java/de/gxp/{audit,auth,user}/**` (beyond REQ-1008's four constants), `pom.xml`, `package.json`, `frontend/package-lock.json`, or `packages/api-client/.openapi-generator/openapi.yaml-null.sha256` as a drift fix. No smart-home work. A diff touching any of these outside what REQ-1006/REQ-1008 permit is a defect. | Must |

## Acceptance criteria

- **REQ-1001** — `attic/update-channel/` exists; `git log --follow` on a moved
  file (e.g. `.../de/gxp/update/control/UpdateControl.java`) still shows its
  pre-move history; `./mvnw verify` and `ng build` succeed with the directory
  present, and succeed identically if it is temporarily renamed (proving no
  build path reaches it).
- **REQ-1002** — Every item in the removal inventory of
  [02-design.md](02-design.md) §2 appears in `RESTORE.md`. A reader who has
  never seen this feature can name every file to move back and every literal
  to edit without opening a diff.
- **REQ-1003** — `grep -rniE 'de\.gxp\.update|gxp\.update\.|GXP_UPDATE|gxp-updates|manager-updates|UpdateScheduler|update_channel' ` over `backend/app/src`, `api/`, `packages/`, `frontend/src` and `backend/compose.yaml` returns **nothing**. Matches remaining anywhere else are only: `attic/**`, `docs/features/update-channel/**`, dormancy notes added by REQ-1018, and `docs/constitution.md`'s amendment log.
- **REQ-1004** — `ls backend/app/src/main/resources/db/migration/` lists exactly `V1`…`V10` with no gaps and no update migration; `grep -rn 'V1[12]' ` over code, tests and docs (excluding `attic/**`, `docs/features/update-channel/**` and the amendment logs) returns nothing; `RESTORE.md` contains the "new version numbers at restore time" rule with its reason.
- **REQ-1005** — Each file under `attic/update-channel/fragments/` is byte-faithful to what was removed, is referenced from `RESTORE.md`, and states its target file and location.
- **REQ-1006** — `api/openapi.yaml` contains no `manager-updates` tag and no `/api/manager/updates` path; `./mvnw verify` regenerates `packages/api-client` with no leftover update files; `packages/api-client/api/api.ts`'s `APIS` array no longer lists `ManagerUpdatesService`; `model/deviceUpdateRequest.ts` and `model/guestPreferencesUpdate.ts` are untouched.
- **REQ-1007** — `docker compose config` on `backend/compose.yaml` succeeds and shows no `GXP_UPDATE_*` and no `gxp-updates` volume; `docker compose build app` succeeds without the `/updates` RUN line.
- **REQ-1008** — `AuditControl` compiles with the four constants gone; `AuditCoverageTest` passes; `grep -rn 'update-apply\|update-check\|ENTITY_UPDATE' backend/app/src` returns nothing.
- **REQ-1009** — Each of the four tests passes, and each lowered literal is accompanied by a javadoc sentence naming `remove-update-channel` as the reason.
- **REQ-1010** — `./mvnw verify` green; `npm test` green; `npm run build` green. Expected source counts after the move: `src/main/java` falls from **102** to **88** (13 under `de/gxp/update/` plus `UpdateScheduler`), and 13 test classes under `de/gxp/update/` leave the suite.
- **REQ-1011** — `ScheduledJobInventoryTest.PINNED_INVENTORY` holds exactly the three `02:00` entries; the "Scheduled housekeeping" bullet says three; `grep -rn 'Five jobs\|five jobs' docs/` returns nothing outside the amendment log and `docs/features/update-channel/`.
- **REQ-1012** — `quarkus.scheduler.tracing.enabled=false` is still present with an intact rationale; `grep -rniE 'otel|opentelemetry|tracing' backend/app/src backend/*.yaml` finds only that one property and its comment.
- **REQ-1013** — The findings (including the recommended values and the one genuine overflow bound) are recorded in [02-design.md](02-design.md) §D10 and summarised in the documentation of REQ-1015.
- **REQ-1014** — The new test passes in isolation **and** inside the full suite, and running the full suite twice in a row produces identical results (proving the cleanup).
- **REQ-1015** — The documentation names the decided `displayName` value **`"Niclas & Lisa"`**, the exact timestamps, and all four consequences listed in the requirement. It contains **no instruction to edit a template or any property content** (owner decision, Design §D10.4 resolution) — the `{stay.checkOut|…}` rendering is stated as a consequence and left to the owner.
- **REQ-1016** — **The list is closed empty.** Its one candidate (an upper bound on `checkOut`) was put to the owner as Design §D10b and declined, so Part C ships no change to Stay's code, contract or schema — one test and one README section only. The standing rule survives: anything new that `dev` finds stops `dev`.
- **REQ-1017** — The `down -v` + fresh-boot output is reported: head `10`, ten rows in `flyway_schema_history`, ready 200.
- **REQ-1018** — Each of the listed documents is updated; no document still claims the channel is active; each corrected row names `attic/update-channel/RESTORE.md`.
- **REQ-1019** — ✅ **met 2026-12-22.** `docs/constitution.md` is **v1.11.0**, last amended 2026-12-22, carrying the owner-approved amendment-log entry at the head of the log and the owner-approved parenthetical appended to principle 4's fourth consequence — both character-for-character as approved, no agent-authored wording. The v1.8.1/v1.8.2/v1.8.3 entries are untouched. `06_review` runs against **v1.11.0**.
- **REQ-1020** — `git diff --stat` touches no path on the out-of-scope list beyond what REQ-1006/REQ-1008 permit.

## Technical constraints

Anchored to `docs/constitution.md` **v1.11.0** (planned against v1.10.0; the
difference is REQ-1019's own amendment) and `backend/CLAUDE.md`:

- **No dependency-manifest edits.** `pom.xml` and `package.json` are not
  touched. `quarkus-scheduler` stays approved and stays used (three jobs).
- **Contract-first.** `api/openapi.yaml` is the source of truth; the TS client
  is regenerated by the build and never hand-edited. Contract, backend code
  and regenerated client move in **one commit** (`backend/CLAUDE.md`).
- **Flyway only, versioned SQL, no Hibernate schema generation.** Migrations
  must leave a fresh instance usable; a fresh instance is the only kind this
  renumbering is valid for (A1).
- **The five architecture guards are part of the definition of done** and must
  stay green. `ScheduledJobInventoryTest`'s list is pinned **by hand on
  purpose** — lowering it is the conscious step, not a paste of the failure
  message.
- **Principle 3 (nothing guest-sensitive is logged)** binds the new Stay test:
  `displayName` is guest data and must not reach a log. The test asserts on
  response bodies, not log output.
- **Principle 4** is the clause this work contradicts — see REQ-1019. The
  other three consequences (no internet, untrusted LAN, survival invariant)
  are *strengthened* by removing the one outbound call the box made.
- **Principle 7 (traceability)** — every TODO task carries a `REQ-ID`.
- **Branch discipline** — `refactor/remove-update-channel`, already checked
  out. No write work on `main`.
- **Decisions Requiring Your Approval** — the constitution amendment wording
  (REQ-1019) is on that list by name ("Anything that would contradict or
  replace an existing … entry" and amendment governance). It is proposed, not
  written.

## Risks & open questions

| # | Risk | Mitigation |
|---|---|---|
| R1 | **Flyway renumbering breaks any existing database.** Every local `gxp-pgdata` volume and every Dev Services cache carrying V8…V12 becomes unmigratable (checksum/order mismatch). | A1 says no real database exists. `docker compose down -v` plus a fresh boot is a required, reported step (REQ-1017), and `RESTORE.md` makes the one-way nature explicit for restoration time. |
| R2 | **Restoration is attempted against a real database** and someone re-inserts V8/V9 into their old slots. | REQ-1004 makes "new, next-highest versions" a written rule in `RESTORE.md` with its reason, placed before the file list rather than after it. |
| R3 | **Stale generated client files.** The OpenAPI generator writes files; it does not delete files whose source disappeared. Six files would linger and keep `ManagerUpdatesService` exported. | REQ-1006 names the six removals explicitly and the acceptance criterion greps for them. |
| R4 | **A pinned floor gets lowered by pasting the failure message**, which is exactly what two of these tests warn against in their own javadoc. | REQ-1009 requires each lowering to be justified in javadoc by name. |
| R5 | **The `.gitignore` private-key negations are path-pinned** to `backend/app/src/test/resources/update/test-signing-private-key*.pem`. Moving those fixtures to the attic re-ignores them; a future clean checkout or `git add -A` could silently lose them. | Design §D3 handles it: `git mv` keeps them tracked, and the negation paths are updated to the attic paths in the same commit. |
| R6 | **A security guard is lost with the attic.** `SigningKeyResourceTest` holds the repository's only "no PEM private key is committed" check (it scans `src/main/resources`, `backend/updater/`, `tools/update/`). Two of those three roots disappear; the third keeps no guard. **Accepted by the owner 2026-12-22 (Design §D7(b)) — no replacement guard.** `.gitignore`'s `*signing-private-key*` rule (retargeted at the attic, D3) is the control; the regression is written into `RESTORE.md`'s "Known regression while dormant" section, **restoring the attic restores the test**, and `instance-identity-and-certs` is flagged to re-raise it when it puts key material near `src/main/resources` again. Recorded as a known, accepted regression rather than mitigated. |
| R7 | **`instance-identity-and-certs` is planned against `V10`** (`docs/handoff.md`: *"Migration `V10` is contested"*). The renumbering takes `V10` for `info_module_content`, so that unbuilt feature's migration number moves again. | Recorded as a finding (Design §Findings F4). Its documents are **not** edited here — doing so would be re-planning a deferred feature inside a decommission pass. |
| R8 | **The gate cannot pass while the constitution contradicts the plan.** | **Closed 2026-12-22.** The gate first returned **GAPS** with exactly one gap, owned by phase `00_constitution`; the owner chose Design §D8(a) and the dormancy clause was written verbatim as **v1.11.0**. The gate re-ran to **PASS** with no change to any other artifact — which is what the one-gap framing predicted. |

**Open questions — none left. All five were put to the owner and answered on
2026-12-22**, so no `[NEEDS CLARIFICATION]` marker remains in any artifact of
this feature. The answers and where each landed:

| Question | Answer | Landed in |
|---|---|---|
| Constitution disposition (R8 / REQ-1019) | **(a) amend as v1.11.0** with the dated dormancy clause, approved verbatim | **Written** — `docs/constitution.md` is v1.11.0; Design §D8; T-19 |
| `backend/CLAUDE.md` wording | **adopted verbatim** | **Written** — `backend/CLAUDE.md`; Design §D8b; T-17 |
| The lost private-key guard (R6) | **(b) accept the loss** — no replacement guard; `.gitignore` is the control, the regression is recorded | Design §D7; T-09; `RESTORE.md` |
| Stay upper bound on `checkOut` | **(b) no bound** — document the `Instant.MAX` cliff, cover `9999-12-31` by test | Design §D10b; T-14 javadoc; T-15 |
| The permanent stay's `displayName` | **`"Niclas & Lisa"`**, and the greeting template is **not** touched | Design §D10.4 / §D10a; T-14; T-15 |

Two of the five changed the plan rather than confirming it, and both belong in
one place rather than only in a design section:

- **The private-key guard is gone, not replaced.** REQ-1009's acceptance no
  longer includes a new test. `RESTORE.md` gains a "Known regression while
  dormant" section: the repository no longer tests that a PEM private key has
  not been committed, `.gitignore`'s `*signing-private-key*` rule is the only
  control, **restoring the attic restores the test**, and
  `instance-identity-and-certs` should re-raise it when it puts key material
  near `src/main/resources` again.
- **The `displayName` analysis was wrong, and is recorded as wrong rather than
  quietly corrected.** Design §D10.4 reasoned from the `%dev` seed's
  *"Willkommen im Airbnb von {stay.displayName}!"* that the name is read as the
  **guest's**; in the owner's configured property content it reads the
  **host's** name, so the possessive sentence is intended. The recommendation
  against `"Dauergast"` and in favour of "the room's own name" is withdrawn as
  advice. **No template edit, no property-content edit and no `%dev` seed edit
  is part of this feature.** What survives is the general point: `displayName`
  is guest-visible through whatever template the property configures, which is
  why the value was the owner's to pick.

<details><summary>The questions as originally posed (kept for the record)</summary>



The markers themselves are **struck, not quoted** — a literal
`[NEEDS·CLARIFICATION]` left in a shipped artifact is exactly what the
`04_analyze` gate scans for, so reproducing the originals verbatim here would
re-fail the gate on its own text. The four questions, in their original
framing:

1. **Constitution disposition** — amend principle 4's fourth bullet with a
   dated dormancy clause (recommended: Design §D8's exact text, a v1.11.0
   bump), leave it untouched, or revert it to the pre-v1.8.1 wording? Verbatim
   approval required before anything is written. → **(a)**, written.
2. **The lost private-key guard (R6)** — carry a reduced "no committed PEM
   private key" check forward into the active test tree (recommended, ~25 lines
   in `de.gxp.security` over `src/main/resources`), or accept the loss and
   record it in `RESTORE.md`? → **accept the loss**, recorded.
3. **Stay upper bound** — leave `StayControl.validate` with no upper bound on
   `checkOut` (recommended; an admin-only field, a speculative guard is a
   contract change), or add one? → **no bound**.
4. **The permanent stay's `displayName`** — the room's own display name was
   recommended (e.g. `"Wohnung"`), not `"Dauergast"`, on the reading that the
   greeting template renders the value possessively as the *guest's* name.
   → **`"Niclas & Lisa"`**, the premise corrected by the owner.

</details>

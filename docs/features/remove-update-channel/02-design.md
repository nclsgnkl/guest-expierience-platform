# Design: Remove the Update Channel (decommission to `attic/`)
**Feature:** [index.md](../index.md) | **PRD:** [01-prd.md](01-prd.md) | **TODO:** [03-todo.md](03-todo.md)
**Status:** Approved

> **All five owner decisions are answered (2026-12-22) — see §8.** Two of them
> (D8, D8b) were *written* as part of closing the gate, so
> `docs/constitution.md` (now **v1.11.0**) and `backend/CLAUDE.md` already
> carry the approved text. D7(b), D10a and D10b changed the plan; those
> changes are folded into §D7, §D10.4 and §D10a/b and into the TODO.
>
> HOW the removal is carried out. WHAT must be true is [01-prd.md](01-prd.md);
> the step order is [03-todo.md](03-todo.md). Design decisions are `D1`…`D10`;
> inventory findings — things discovered in the repository that the owner's
> brief did not list — are `F1`…`F8` and are what a reader should look at
> first.

## 1. Architecture decision — where the code goes

### D1 — `attic/update-channel/`, a path-mirroring parking lot (recommended)

**Decision:** move every removed file to `attic/update-channel/<original
repository-relative path>` with `git mv`, add `attic/update-channel/RESTORE.md`
and `attic/update-channel/fragments/`.

**Why this and not the alternatives.** Four options were weighed; the
discriminator is *what the build sees* versus *what restoration costs*.

| Option | Build/test/deploy surface | Restoration cost | Verdict |
|---|---|---|---|
| **`attic/` directory (chosen)** | **Zero.** Maven resolves `backend/app/src/**`, Angular `frontend/src/**` + `packages/**`; no test walks the repository root (verified against all five architecture guards and `SigningKeyResourceTest`, which all resolve from the Maven module root). The code is text on disk, nothing more. | A documented list of moves + fragment pastes. Visible in the working tree, so it cannot be forgotten. | **Chosen** |
| **Maven profile** (`-Pupdate-channel`, sources under a profile-activated source root) | Non-zero and sneaky: the sources stay on a *possible* compile path, the generated DTOs still come from one contract, the migrations still sit in `db/migration` (Flyway has no profile), and the four OpenAPI operations either stay in the contract — failing the goal — or the profile needs a second contract. The profile is also untested on every normal build, so it rots. | Low *in theory*, which is the trap: it rots silently and the first restore discovers it does not build. | Rejected |
| **Feature flag** (`gxp.update.enabled=false`) | The worst option for this goal: everything still compiles, migrates, appears in the contract, ships in the image, and the root-run updater story stays installable. It removes behaviour, not surface — and surface is exactly what the owner wants gone (the liability in the PRD's problem statement). | Trivial. | Rejected |
| **Delete, recover from a git tag/branch** | Zero — the cleanest build of all. | The highest, and the one that actually fails: restoring means cherry-picking a six-month-old deletion commit across a repository that has moved on, with every renumbered migration and every lowered floor to re-derive by hand. The owner explicitly asked for recoverable, and "it's in git" is the answer that makes people not come back. | Rejected |

A fifth, implicit option — **leave it alone** — is rejected by the PRD's
problem statement: the cost is not storage, it is the six pinned literals and
the armed root-run path.

**The cost of D1, stated:** `attic/` is dead code that no test compiles, so it
**will** drift out of compilability as the rest of the repository changes
(Quarkus upgrades, `ApiErrors` signature changes, the audit constants it
expects). `RESTORE.md` must say so in its first paragraph: restoring is "move
back, then make it compile against today's code", not "move back and it
works". That honesty is the difference between a useful attic and a trap.

### D2 — attic layout

```
attic/update-channel/
  RESTORE.md                      # the restoration contract (D4)
  backend/app/src/main/java/de/gxp/update/**            (13 files)
  backend/app/src/main/java/de/gxp/infrastructure/scheduler/UpdateScheduler.java
  backend/app/src/main/resources/update/signing-public-keys.pem
  backend/app/src/main/resources/db/migration/V8__update_channel.sql
  backend/app/src/main/resources/db/migration/V9__update_channel_trusted_keys.sql
  backend/app/src/test/java/de/gxp/update/**            (13 files)
  backend/app/src/test/resources/update/**              (5 PEM files)
  backend/updater/**                                    (29 files incl. test/fixtures)
  tools/update/**                                       (2 scripts)
  fragments/                      # removed text of files that stay (D5)
    openapi-manager-updates.yaml      # tag + 4 paths + 5 schemas
    application.properties.fragment   # the 11 gxp.update.* lines + header comment
    compose.fragment.yaml             # env vars, volume mount, volume decl, comments
    dockerfile-jvm.fragment           # the /updates RUN block
    audit-control-constants.java      # the 4 removed constants with javadoc
    pinned-literals.md                # the 4 tests' before/after literals
    gitignore.fragment                # the private-key block
    backend-README-updates.md         # the whole "## Updates" section
    system-context-rows.md            # the removed component rows + bullets
```

Paths mirror the repository exactly, so restoration is
`git mv attic/update-channel/<p> <p>` for every file — a loop, not a judgement
call.

### D3 — the `.gitignore` trap (F5)

`.gitignore` carries, from REQ-725:

```
*signing-private-key*
!/backend/app/src/test/resources/update/test-signing-private-key.pem
!/backend/app/src/test/resources/update/test-signing-private-key-2.pem
```

The negations are **path-pinned**. `git mv` keeps the two test private keys
tracked (ignore rules do not apply to tracked files), but the moment anyone
re-adds them from a clean checkout they vanish. **Decision:** move the whole
block to the fragment file *and* keep a live, retargeted version in
`.gitignore` pointing at the attic paths — the `*signing-private-key*` rule is
worth keeping regardless (it protects against a future release key landing in
the repo), and the two negations must name where the fixtures actually live.
Both the live block and the original are recorded in `RESTORE.md`.

### D4 — `RESTORE.md`: the migration rule comes first

`RESTORE.md` opens with two paragraphs before any file list:

1. **"This will not compile as-is."** See D1's cost.
2. **"V8 and V9 do not go back into V8 and V9."** They are re-added as the
   **next two free version numbers at restore time** (e.g. `V11`/`V12` if the
   head is then `V10`). Reason, written out: Flyway validates applied history
   by version *and* checksum; a real database by then holds V1…V10, and
   inserting a migration *under* existing history fails validation and is not
   fixable by `repair`. The SQL itself needs no change — `update_channel` has
   **no foreign key to anything** (F1), so it can be created at any point in
   the history. Only the filenames and the `MigrationTest` head pin change.

Then the mechanical sections: Files · Properties · Migrations · Contract ·
Generated client · Compose & Dockerfile · Audit constants · Pinned literals &
floors · `.gitignore` · Documentation · **Known regression while dormant**
(D7(b): the repository no longer tests that no PEM private key is committed —
restoring the attic restores that test) · Not restored automatically (the
release signing keys, which were never in the repository, and the host-side
`install.sh` run).

## 2. Removal inventory

The authoritative list. "Move" = `git mv` to the attic; "Edit" = a fragment is
cut out and preserved under `fragments/`.

### 2.1 Move

| Path | Count | Note |
|---|---|---|
| `backend/app/src/main/java/de/gxp/update/` | 13 | `boundary/UpdateResource`, `control/{UpdateControl, ManifestClient, ManifestParser, ManifestVerifier, Manifest, SemanticVersion, SigningKeyLoader, ExchangeFiles, UpdateStateStore, UpdateChannelRepository}`, `entity/{UpdateChannel, UpdateChannelMapper}` |
| `backend/app/src/main/java/de/gxp/infrastructure/scheduler/UpdateScheduler.java` | 1 | D9 |
| `backend/app/src/main/resources/update/signing-public-keys.pem` | 1 | the production trust set |
| `backend/app/src/main/resources/db/migration/V8__…`, `V9__…` | 2 | D4 |
| `backend/app/src/test/java/de/gxp/update/` | 13 | incl. `UpdateApiTest`, `SigningKeyResourceTest`, `ManifestServer`, `TestSigningKeys`, `control/{UpdateCheckTest, ExchangeFilesTest, ManifestParserTest, ManifestVerifierTest, ManifestClientTest, ReconcileTest, SemanticVersionTest, SigningKeyLoaderTest, UpdateTestSupport}` |
| `backend/app/src/test/resources/update/` | 5 | 2 private + 3 public test PEMs (D3) |
| `backend/updater/` | 29 | script, 2 units, `install.sh`, `updater.conf.example`, `test/*.sh` (6), `test/fixtures/*` (20) |
| `tools/update/` | 2 | `gen-signing-key.sh`, `sign-manifest.sh` |

`tools/` then holds only `design-canvas/` and `pi-provision/` and stays.

### 2.2 Rename (migrations, D4/F1)

`V10__catalogue_expansion.sql` → `V8__catalogue_expansion.sql`;
`V11__home_is_mandatory.sql` → `V9__home_is_mandatory.sql`;
`V12__info_module_content.sql` → `V10__info_module_content.sql`.

Version-number references to update, found by inventory:

| Site | Current text | Becomes |
|---|---|---|
| `MigrationTest#flywayHeadIsV12InfoModuleContent` | method name, `assertEquals("12", head, …)`, the whole explanatory comment block, the `trusted_keys` column assertion | head `"10"`, renamed method, comment rewritten, trusted-keys assertion removed |
| `MigrationTest#updateChannelHoldsTheOneSeededRowWithItsDefaults` | whole test | removed (fragment) |
| `MenuFixtures` javadoc + `KEYS` javadoc | `V10__catalogue_expansion` ×2 | `V8__catalogue_expansion` |
| `CatalogueExpansionTest` javadoc + assertion message | `V10__catalogue_expansion`, `"V2's five sections plus V10's eight placeholder fixtures"` | `V8` |
| `DevDataSeeder` javadoc | `V10__catalogue_expansion.sql` | `V8` |
| `V10__catalogue_expansion.sql` header comment, line 31 | *"signed update channel, so a release that adds catalogue rows would otherwise…"* | reworded — the rationale survives (a release still adds catalogue rows), the channel reference goes |
| `UpdateChannel.java` javadoc | `V8__update_channel.sql` | moves with the file, unchanged |
| `docs/system-context.md` Flyway row, `menu` row (`V12`), `guest` row (`V11`), sidebar-catalogue-overflow paragraph (`V10`) | version numbers | renumbered (REQ-1018) |
| `docs/features/update-channel/**`, amendment logs, other features' docs | historical | **not touched** — they are the record of what was true |

`ManagerUserCarryOverTest` reads `V5__manager_user.sql` by path — unaffected.

### 2.3 Edit (fragment preserved)

| File | What is cut |
|---|---|
| `application.properties` | the `# --- Update channel …` header comment block (lines 140–152) and the 11 `gxp.update.*` / `%test.gxp.update.*` keys (153–163). **Lines 132–138 — `quarkus.scheduler.tracing.enabled=false` and its comment — stay** (D9/F2) |
| `api/openapi.yaml` | `tags:` entry `manager-updates` (49–58); paths `/api/manager/updates`, `…/settings`, `…/apply`, `…/check` (632–730); schemas `UpdateCheckOutcome`, `AvailableUpdateDto`, `UpdaterStateDto`, `UpdateStatusDto`, `UpdateSettingsRequest` (2323–2420). **`DeviceUpdateRequest` and `GuestPreferencesUpdate` stay** — unrelated, named similarly only |
| `backend/compose.yaml` | header comment ¶ "Updates (update-channel …)" and the `gxp-updates` backup sentence; `GXP_UPDATE_BASE_URL`/`GXP_UPDATE_CHANNEL` env + comments; the `gxp-updates:/updates` mount; the `gxp-updates:` volume declaration + comment; the `# The updater … rewrites GXP_IMAGE=` comment above `image:` |
| `backend/app/src/main/docker/Dockerfile.jvm` | the `/updates` comment + `RUN mkdir -p /updates …` (101–105) — **F6, not in the brief's list** |
| `AuditControl.java` | `ACTION_UPDATE_APPLY`, `ACTION_UPDATE_CHECK`, `ENTITY_UPDATE`, `ENTITY_UPDATE_SETTINGS` + their javadoc (D6) |
| `ScheduledJobInventoryTest` | 2 of 5 `PINNED_INVENTORY` entries + the javadoc paragraph describing them |
| `AuditCoverageTest` | `EXPLICIT_ENTRIES`' `UpdateControl` row (making it a one-entry map), `assertEquals(28, …)` → `25`, the javadoc sentence about the update check's own transaction |
| `ContractSecuredOperationsDeniedTest` | total floor `57` → `53`, secured floor `51` → `47`, the four pinned operation ids, plus a new javadoc sentence naming the removal (the javadoc *requires* this of anyone lowering a floor) |
| `backend/README.md` | the whole `## Updates (update-channel)` section (473 → EOF — it is the last section, so the excision is clean) and the `.env`/updater note in the first-run comment block (~45–47) |
| `backend/CLAUDE.md` | the "non-Java pieces of the backend" bullet's examples (`backend/updater/`, `tools/<area>/` → `tools/update/`). **Proposing an edit to a nested `CLAUDE.md` is owner-gated** — see D8b |
| `.gitignore` | the REQ-725 block, retargeted (D3) |
| `docs/system-context.md`, `docs/features/index.md`, `docs/backend/specification.md` §11 item 8, `docs/backend/remote-operations.md` §12 | REQ-1018 |

### 2.4 Delete outright

**Nothing, as a whole file.** The owner asked for this to be confirmed, and
the honest answer has two halves:

- **No file is deleted.** The two migration files *move* (2.1), like
  everything else.
- **Fragments of shared files are removed from those files** — they cannot
  move, because the file stays. Their exact text is preserved under
  `fragments/` (2.3), which is what makes the claim "nothing is lost" true
  rather than approximate. The only text that exists *solely* in the attic
  after this pass is those fragments, which is why D5 makes them a
  first-class deliverable rather than a note in `RESTORE.md`.

### D5 — fragments are files, not quotations

Inlining a 100-line OpenAPI block and a 300-line README section into
`RESTORE.md` would make it unreadable and unverifiable. Each removed fragment
gets its own file, byte-faithful, with a one-line header stating its target
file and insertion point. `RESTORE.md` indexes them. This is what turns
"restore the contract" from an exercise in reconstruction into a paste.

### D6 — the audit constants are deleted, not moved

`AuditControl` stays in the active build, so its four update-only constants
cannot move with it. They are removed (they become unreferenced the moment
`UpdateControl` leaves) and preserved in
`fragments/audit-control-constants.java`. `ACTION_UPDATE` (`"update"`) stays —
property, room and stay write it, and `AuditCoverageTest` asserts on it.

**F3:** `api/openapi.yaml`'s `AuditEntryDto.action` and `.entity` descriptions
**never listed** the update values (`update-apply`, `update-check`,
`update`/`update-settings` as entities) — the contract documentation was never
updated when `update-channel` shipped. So removal needs no contract edit
there. The pre-existing gap is recorded here and **not fixed** in this pass:
fixing it would be an unrelated contract change.

## 3. Data model

No schema change to anything that stays. The entire delta is:

- `update_channel` (table, 16 columns incl. the V9 trust-set pair) ceases to
  exist on a fresh instance — it is created by no remaining migration.
- Flyway head moves from `12` to `10`, versions `1`…`10`, no gaps.
- **No table, column, FK, index or seed row of V1–V7 or of the renumbered
  V8–V10 references `update_channel`** (F1, below). Nothing else changes.

### F1 — V8/V9 are independent of V10–V12 (checked, not assumed)

`V8__update_channel.sql` creates one self-contained table (`id smallint
PRIMARY KEY CHECK (id = 1)`, a single `INSERT`) with **no `REFERENCES` clause
and no dependency on any other table**. `V9` only `ALTER TABLE
update_channel ADD COLUMN`. Conversely:

- `V10__catalogue_expansion.sql` inserts into `menu_item_definition` /
  `menu_item_config` only; its single mention of the update channel is a
  **prose comment** on line 31 (reworded, 2.2).
- `V11__home_is_mandatory.sql` has one `UPDATE menu_item_config` — the SQL
  keyword, not the feature.
- `V12__info_module_content.sql` creates `info_module_row` /
  `info_module_row_translation`, property-scoped, no seeds.

**Finding: no dependency exists in either direction.** V8/V9 can be removed
and the three later migrations renumbered with no SQL change beyond one
comment. Nothing is being silently resolved.

## 4. API contract

**A deliberate breaking change**, and the only one in this work.

Removed: tag `manager-updates`; `GET /api/manager/updates`,
`PUT /api/manager/updates/settings`, `POST /api/manager/updates/apply`,
`POST /api/manager/updates/check`; schemas `UpdateStatusDto`,
`UpdateSettingsRequest`, `AvailableUpdateDto`, `UpdaterStateDto`,
`UpdateCheckOutcome`. Operation count **57 → 53**, secured **51 → 47**.

Unchanged: every `guest`, `pairing`, `system` and other `manager-*` operation.
No guest or pairing path is touched — the kiosk is not affected at all.

### F7 — the generator does not delete orphaned output

`packages/api-client/` is generated **and committed**. The
`openapi-generator-maven-plugin` writes files; it does not remove files whose
schema disappeared. Six committed files have no source after this change and
must be removed by hand (`git rm`):

```
packages/api-client/api/managerUpdates.service.ts
packages/api-client/model/updateStatusDto.ts
packages/api-client/model/updateSettingsRequest.ts
packages/api-client/model/availableUpdateDto.ts
packages/api-client/model/updaterStateDto.ts
packages/api-client/model/updateCheckOutcome.ts
```

`api/api.ts`, `model/models.ts` and `.openapi-generator/FILES` **are**
regenerated and will drop their references on their own. Leaving the six in
place would keep `ManagerUpdatesService` exported and `ng build` green — a
silent failure of REQ-1003. **`model/deviceUpdateRequest.ts` and
`model/guestPreferencesUpdate.ts` must survive**; they match a naive
`*update*` glob and are unrelated.

**F8:** `.openapi-generator/openapi.yaml-generate-ts-client.sha256` is tracked
and *must* change (the contract changed). `openapi.yaml-null.sha256` is
`.gitignore`d but currently shows as modified in the working tree
(pre-existing drift) — `dev` reports what the build does to it and does not
"fix" it either way (REQ-1020).

### F6 — the Dockerfile creates `/updates`

Not in the brief's starting list: `Dockerfile.jvm` lines 101–105 create
`/updates` owned `185:root`, mode `0700`, for the exchange volume. It goes
(2.3). A leftover empty `/updates` in the image would be harmless but false.

## 5. Scheduler

### D9 — three jobs, and the tracing pin stays

`UpdateScheduler` moves with Part A. `AuditScheduler`, `AuthScheduler`,
`DeviceScheduler` are **untouched** — same classes, same
`cron = "0 0 2 * * ?"`, same `SKIP`, same class-name-only logging.

`PINNED_INVENTORY` becomes exactly:

```java
"de.gxp.infrastructure.scheduler.AuditScheduler#pruneExpiredEntries cron=\"0 0 2 * * ?\"",
"de.gxp.infrastructure.scheduler.AuthScheduler#purgeExpiredTokens cron=\"0 0 2 * * ?\"",
"de.gxp.infrastructure.scheduler.DeviceScheduler#sweepExpiredPairingRequests cron=\"0 0 2 * * ?\""
```

Its javadoc paragraph ("Five jobs: three daily at 02:00 and, since
update-channel T-12 …") is rewritten to "Three jobs, all daily at 02:00",
naming `remove-update-channel` as the reason the hourly check and the
15-minute reconcile left. The two non-vacuity floors are **not** touched:
`MAIN_SOURCE_FLOOR = 60` still holds (102 → 88 sources) and
`INVENTORY_FLOOR = 2` still holds (3 jobs) — lowering a floor that still
passes would be gratuitous.

`docs/system-context.md` → "Scheduled housekeeping" loses its
`UpdateScheduler` sentences and says **three jobs**.

### F2 — the OpenTelemetry finding (not ambiguous)

`application.properties` lines 132–138:

> *"Tracing pinned OFF, although `false` is already the extension's default:
> adding **quarkus-scheduler** brought six OpenTelemetry jars onto the
> classpath (API + instrumentation only — no SDK and no exporter, so nothing
> emits and no socket opens; verified 2026-08-25)."*

**The pin is attributable to `quarkus-scheduler`, not to the update channel.**
Evidence, three ways: the comment names the extension explicitly and is dated
2026-08-25, which is *before* `update-channel` (2026-08-26); the property is
`quarkus.scheduler.tracing.enabled`, which only the scheduler extension reads;
and the update channel's outbound HTTP used a plain JDK
`java.net.http.HttpClient` (`ManifestClient`), which has no Quarkus tracing
integration to pin in the first place. `quarkus-scheduler` stays (three jobs),
so **the pin stays, unweakened** — only its surrounding text may be re-dated.

Repository-wide check for any other tracing/telemetry surface:
`grep -rniE 'otel|opentelemetry|tracing|telemetry'` over `backend/`, `api/`
returns only this property, its comment, and one unrelated
`ManifestClient` javadoc phrase ("the box's software level is not telemetry")
which leaves with the file. **There is nothing else to remove and nothing
ambiguous to report.**

## 6. Stay — D10, verification findings

Part C is read-the-code plus one test plus documentation. Nothing here is a
change.

### D10.1 — the chain, link by link, for `checkOut = 9999-12-31T00:00:00Z`

| Link | Verdict |
|---|---|
| **Postgres `timestamptz`** (`V2`, `check_out timestamptz NOT NULL`) | ✅ range is 4713 BC → **294276 AD**. Year 9999 is unremarkable. |
| **`ck_stay_range CHECK (check_in < check_out)`** | ✅ `2000-01-01 < 9999-12-31`. |
| **`Stay.checkIn/checkOut : Instant`** | ✅ `Instant` is ±1 000 000 000 years. |
| **`StayMapper`** (`stay.checkOut.atOffset(ZoneOffset.UTC)` ↔ `dto.getCheckOut().toInstant()`) | ✅ lossless both ways, UTC fixed. |
| **`StayDto` on the wire** (`format: date-time`, `OffsetDateTime`, Quarkus Jackson ISO-8601 — no `write-dates-as-timestamps` override exists) | ✅ `"9999-12-31T00:00:00Z"` round-trips. Contract declares **no** upper bound. |
| **`StayControl.validate`** | ✅ only `checkIn.isBefore(checkOut)` + offered-set check. **No duration or horizon limit exists** anywhere. |
| **`StayRepository.activeOf`** (`checkIn <= ?2 and checkOut > ?2`) | ✅ permanently active. |
| **`StayRepository.overlapping`** (`checkIn < ?2 and checkOut > ?3`) | ✅ works — and see D10.3, it works *too well*. |
| **`GuestContentVersion.fingerprintOf`** — `stay.getCheckOut().toInstant().toEpochMilli()` | ✅ for 9999: `253402214400000` ms, ~2.5 × 10¹⁴, against `Long.MAX` ≈ 9.2 × 10¹⁸ — **four orders of magnitude of headroom.** ⚠️ but see D10.2. |
| **`TemplateControl` `{stay.checkOut\|date}` / `\|time`** — `ofLocalizedDate(MEDIUM)` / `ofLocalizedTime(SHORT)` with the property locale + timezone | ✅ formats (`31.12.9999` / `01:00`). ⚠️ semantically absurd — D10.4. |
| **Guest payload** (`GuestContent`) | ✅ carries **no raw `checkOut`** at all — only `occupancy` and resolved template strings. The far-future value never reaches the kiosk as a timestamp, so the generated TypeScript client and the mapper are not exposed to it. |
| **ETag / 304** | ✅ the fingerprint is constant for a permanent stay, so the stamp changes only on the other four terms + the 300 s bucket. No churn, no breakage. |
| **`writePreference`** | ✅ the active stay always exists, so the kiosk's preference write never answers `409 room-vacant`. |

**Conclusion: a stay running to year 9999 works through the whole chain with
no code change.** Four findings came out of the walk, three of them
documentation-only and one an owner decision.

### D10.2 — the one value that *would* break: `Instant.MAX`

`GuestContentVersion.fingerprintOf` calls `toEpochMilli()`, which throws
`ArithmeticException` on overflow. `Instant.MAX`
(`+1000000000-12-31T23:59:59.999999999Z`) overflows it — and Postgres would
accept anything up to 294276 AD, far beyond the `long` millisecond range
(≈ 292 278 994 AD). A stay written with such a `checkOut` would make **every**
`GET /api/guest/content` for that room throw a 500, permanently, with no
validation anywhere stopping the write.

This is **why the convention names a concrete `9999-12-31` value** rather than
"as far out as possible", and why REQ-1015 requires the reason to be written
down. It is reachable only by an authenticated admin typing a year beyond
292 million, which is why the recommendation is **not** to add a guard — see
"Open decisions".

### D10.3 — the permanent stay blocks every other stay of that room

`requireNoOverlap` + invariant 5 mean a stay spanning 2000→9999 overlaps
*every* future stay of that room. To put a real guest in that room later the
owner must first **shorten or cancel** the permanent stay (`CANCELLED`
conflicts with nothing). This is correct behaviour, not a defect — but it is
surprising enough that it belongs in the documentation, because the error it
produces (`409 stay-overlap`, listing the permanent stay by display name) is
otherwise a puzzle.

Second-order consequence: because a new stay never starts, the guest's
language/appearance override (anchored on the stay row) is **never reset**.
Under normal operation a new stay starts clean by construction; a permanent
stay removes that reset. Document, do not change.

### D10.4 — `displayName`, and the templates that render it

`displayName` is required (`minLength: 1`) and is **guest-visible**: the
property greeting that ships as the `%dev` example is

> `"Willkommen im Airbnb von {stay.displayName}!"` /
> `"Welcome to {stay.displayName}'s Airbnb!"`

— i.e. the name is read **possessively**. `"Dauergast"` therefore renders
*"Willkommen im Airbnb von Dauergast!"*, which is worse than wrong, it is
odd-sounding on a wall.

**Recommendation: use the room's own display name** (e.g. `"Wohnung"`, or the
room name the owner gives it), which reads acceptably in the possessive and is
self-documenting in the manager's stay list. The genuinely clean answer is
that the greeting template is **property data, not code** (constitution
principle 1) and a single-apartment owner should edit it to one that does not
interpolate a guest name at all — which the documentation says, with the
`displayName` recommendation as the fallback for whoever does not.

> **✅ Resolved 2026-12-22 — `displayName = "Niclas & Lisa"`, and the greeting
> template is NOT touched.** The owner corrected the premise of the two
> paragraphs above: in **his own configured property content** the headline
> reads the **host's** name, not the guest's — so *"Willkommen im Airbnb von
> Niclas & Lisa!"* is the intended sentence, and the possessive reading is the
> point rather than the problem this section took it for. The analysis holds
> only for the `%dev` example content it was derived from (`DevDataSeeder`'s
> `"Willkommen im Airbnb von {stay.displayName}!"`, where the placeholder was
> meant as a guest name) — and that is a development seed, not a property.
>
> Two consequences for the plan: **(1)** T-15 loses its template-edit
> instruction entirely — its deliverable is the literal value plus the
> convention documentation, nothing more; **(2)** the recommendation of "the
> room's own name" and the warning against `"Dauergast"` are **withdrawn as
> advice** and kept above only as the record of what was reasoned. What does
> generalise, and is worth keeping: `displayName` is **guest-visible through
> whatever template the property configures**, so the value is a content
> decision rather than an operational placeholder — which is exactly why it
> was the owner's to make and not mine to default.

Same class of finding, and the sharper one: the shipped example content
renders `{stay.checkOut|time}` in the Check-Out **action card** and
`{stay.checkOut|date}, {stay.checkOut|time}` in the **`info` module's first
row**. Under a permanent stay those read *"Bis 01:00 Uhr am Abreisetag"* and
*"31.12.9999, 01:00"*. Nothing breaks; it is simply nonsense on a screen.

**This is documented as a consequence, not actioned.** Consistent with D10a's
resolution, the documentation **states what a permanent stay does to text that
interpolates `{stay.checkOut|…}`** and leaves the choice with the owner — it
is property **data** (principle 1), his to keep or change, and this feature
edits no property content and no template. The `%dev` seed is likewise
untouched: it carries a normal week-long stay, so the far-future rendering
never appears there.

*(Note the hour: `9999-12-31T00:00:00Z` rendered in `Europe/Berlin` is 01:00
on 31.12.9999. Choosing `T00:00:00Z` rather than `T23:59:59Z` is deliberate —
`23:59:59Z` plus a positive offset rolls the local date into year **10000**,
which still formats but prints a five-digit year.)*

### D10.5 — the test (REQ-1014)

A new `@QuarkusTest` class in `de.gxp.stay`, rest-assured, through the real
contract paths — the existing `StayResourceTest` + `DeviceFixtures` +
`ManagerFixtures` pattern, no new fixture type:

1. `POST /api/manager/rooms` → a throwaway room.
2. `POST /api/manager/stays` with `2000-01-01T00:00:00Z` →
   `9999-12-31T00:00:00Z`, `status: BOOKED` → `201`; assert the response's
   `checkOut` string is exactly what was sent (mapper + Jackson round trip).
3. `GET /api/manager/stays/{id}` → same value after a DB round trip
   (`timestamptz` fidelity).
4. Seed a device for that room with `DeviceFixtures` (hash-only insert — the
   documented convention for suites outside `de.gxp.device`).
5. `GET /api/guest/content` as that device → `200`, `occupancy: OCCUPIED`,
   `home` present, `ETag` present; assert the resolved check-out text
   **contains `9999`** (this is the link that proves `TemplateControl`'s
   formatter, not just the column).
6. Re-`GET` with `If-None-Match: <etag>` → `304`.
7. `PUT /api/guest/preferences` → success, **not** `409 room-vacant`.
8. `POST /api/manager/stays` overlapping the permanent stay in the same room
   → `409 stay-overlap` (D10.3, pinned as behaviour rather than discovered
   later as a surprise).
9. **`@AfterEach`: delete the stay, the device and the room.** Non-negotiable
   — the suite shares one Dev Services database, and a stray permanent stay
   would flip occupancy for whatever class runs next. This is the same hazard
   `MenuFixtures.restoreCatalogueOptOut()` exists for.

Step 5 depends on the property/room having greeting text that interpolates
`{stay.checkOut|…}`; the test arranges that itself (a `PUT
/api/manager/property` with a template it then asserts on) rather than relying
on seed content, so it does not couple to `DevDataSeeder` (which is `%dev`, not
`%test`).

Nothing here needs a Stay code change. **REQ-1016's list is empty and now
final**: the one candidate (an upper bound on `checkOut`) was put to the owner
as D10b and declined on 2026-12-22, so **Part C ships zero changes to Stay's
code, contract or schema** — one test and one documentation section, nothing
else.

## 7. Risks & trade-offs

- **The attic rots** (D1's stated cost). Mitigated by saying so in
  `RESTORE.md`, not by pretending otherwise. The alternative — keeping it
  compiling — is the Maven profile, which was rejected for worse reasons.
- **Renumbering is one-way for existing databases** (PRD R1/R2). Mitigated by
  A1 (no real database), the required `down -v` verification (REQ-1017), and
  the restore-time rule being the first thing in `RESTORE.md`.
- **Six pinned literals change in one commit.** If any is pasted rather than
  reasoned, a future regression hides. Mitigated by REQ-1009 requiring each to
  be justified in javadoc, and by splitting the TODO so each pin is its own
  reviewable step.
- **Removing a security guard** — R6/D7 below. The only genuine *security*
  regression in this work, and it is small.
- **Nothing the guest or the kiosk touches changes.** No guest path, no
  pairing path, no auth path, no frontend source file. This is the main reason
  the work is low-risk despite its breadth.

## 8. Decisions — all five **resolved by the owner 2026-12-22**

Every item below is answered. The reasoning is kept as written (including
where the owner overruled it) so the next reader sees what was weighed, not
just what was chosen.

| # | Decision | Outcome |
|---|---|---|
| D8 | Constitution disposition | ✅ **(a) amend as v1.11.0** — written verbatim to `docs/constitution.md` |
| D8b | `backend/CLAUDE.md` bullet | ✅ **adopted verbatim** — written |
| D7 | Carry the private-key guard forward? | ✅ **(b) accept the loss** — no replacement guard |
| D10a | Permanent stay `displayName` | ✅ **`"Niclas & Lisa"`**, and **do not touch the greeting template** |
| D10b | Upper bound on `checkOut`? | ✅ **(b) no bound** — document it, cover `9999-12-31` by test |

### D7 — the lost "no committed private key" guard ✅ **(b), accept the loss**

`SigningKeyResourceTest.noPrivateKeyExistsUnderShippedResourcesTheUpdaterOrTheTools`
is the repository's **only** check that no PEM private key is committed. It
scans three roots: `src/main/resources`, `backend/updater/`,
`tools/update/`. Two of the three stop existing; the test itself goes to the
attic. The `.gitignore` rule survives (D3) but a `.gitignore` rule is not a
test — it is silent, and it was already overridden twice by name.

- **(a) Carry a reduced guard forward** — ~25 lines of plain JUnit in
  `de.gxp.security`, scanning `src/main/resources` for a `PRIVATE KEY` block.
  Not an architecture guard, needs no constitution amendment, costs one small
  file.
- **(b) Accept the loss**, record it in `RESTORE.md` and rely on `.gitignore`.

*Recommendation was (a).* **The owner chose (b) — 2026-12-22.** No replacement
guard is added; `.gitignore`'s `*signing-private-key*` rule (retargeted per D3)
is the control, and the regression is **recorded in `RESTORE.md`** rather than
absorbed. The counter-argument the owner acted on is the one that was already
on the table: scope creep in a decommission pass.

**What this obliges, since the guard is gone and not replaced:**

- `RESTORE.md` states plainly that *the repository no longer tests that a PEM
  private key has not been committed*, that `.gitignore` is the only control,
  and that **restoring the attic restores the test** — so the guard comes back
  with the feature rather than needing to be rewritten.
- Restoration is also the moment to re-widen it: the restored test scans
  `src/main/resources`, `backend/updater/` and `tools/update/`, which is
  correct again only once those two directories exist.
- When `instance-identity-and-certs` is picked up it puts Ed25519 key material
  near `src/main/resources` again. **That feature should re-raise this** — it
  is noted in `RESTORE.md` and in the handoff so it is not rediscovered.

### D8 — the constitution clause (REQ-1019) ✅ **(a), amended as v1.11.0**

Principle 4's fourth bullet was rewritten in **v1.8.1** from a statement of
helplessness into a *decision*:

> *"**Instances are patched through an outbound, signed update channel; the
> dependency-minimisation posture stays regardless**"* … *"the only way a fix
> reaches them is a channel the box itself polls …"*

After this work that is false of the shipped build. Three dispositions:

- **(a) Amend with a dated dormancy clause** — keep the decision and its
  rationale on the record, state that the implementation is parked. Proposed
  as **v1.11.0** (a minor: a previously approved sentence is qualified, the
  v1.4.0/v1.8.1 precedent for "major-feeling minor" applies), with this
  amendment-log entry and this inserted sentence. **✅ Chosen by the owner
  2026-12-22 and written verbatim** — `docs/constitution.md` is now v1.11.0,
  last amended 2026-12-22, with this entry at the head of the amendment log
  and the parenthetical appended to principle 4's fourth consequence:
  > **1.11.0** — owner decision 2026-12-22, wording approved verbatim before
  > it was written. The update channel is **dormant**, not withdrawn. The
  > project is scaled back to a small core for one apartment, and
  > `update-channel`'s code, updater, release tooling and two migrations are
  > parked in `attic/update-channel/` (`docs/features/remove-update-channel/`)
  > — out of the build, the test suite, the contract and the deployment unit,
  > restorable from `attic/update-channel/RESTORE.md`. Principle 4's fourth
  > consequence keeps its decision and its reasoning: when there is more than
  > one box, a signed outbound channel is still the answer, and the design
  > that was reviewed and shipped is still the design. What changes is only
  > the tense, and it is recorded rather than quietly left false, because the
  > `04_analyze` gate reads this sentence on every future feature. Until the
  > channel is restored, **this box is patched by hand on site** — which is
  > the pre-v1.8.1 situation, with the difference that it is now a choice
  > with a documented way back rather than a limitation.

  and, appended to that bullet in the Principles section:
  > *(**Dormant since 2026-12-22, v1.11.0.** The channel is built and
  > reviewed but parked in `attic/update-channel/`; no active build ships it,
  > and the single-apartment box is patched by hand on site. The decision
  > above stands for the moment there is more than one box — restore per
  > `attic/update-channel/RESTORE.md`.)*
- **(b) Leave it untouched.** Cheapest; leaves a ratified clause asserting a
  mechanism the build does not have, which the gate reads on every future
  feature.
- **(c) Revert to the pre-v1.8.1 wording** (*"It cannot be patched
  centrally"*). Destroys an approved decision and its rationale; would have to
  be re-approved from scratch on restore.

**Recommendation was (a), and the owner chose (a) — 2026-12-22**, approving
both passages verbatim before they were written, per the constitution's own
governance clause. It is the only option that is both true today and does not
throw away a reviewed decision.

*Not affected and not proposed:* the v1.8.1/v1.8.2/v1.8.3 amendment-log
entries (history, never rewritten), v1.7.0's `quarkus-scheduler` approval
(three jobs remain), the survival invariant and the optional-remote-access
bullet (both still true, and the first is *more* true with the one outbound
call gone), and the backend dependency allow-list (unchanged).

### D8b — the `backend/CLAUDE.md` edit ✅ **adopted verbatim**

`backend/CLAUDE.md`'s last "Dependencies, database, build" bullet names
`backend/updater/` and `tools/update/` as *the* examples of non-Java pieces.
Both leave. The convention it states (host scripts beside `app/`, release
tooling in `tools/<area>/`) is still correct and worth keeping; only its
examples go stale. **Any new or changed entry in a nested `CLAUDE.md` is on
the owner's approval list by name.** Proposed replacement text, for verbatim
approval:

> - **Non-Java pieces of the backend live beside `app/`, never inside it:**
>   host-side scripts and their systemd units in `backend/<area>/` (root-run,
>   bash, tested by shell scripts against shared fixtures the JVM tests read
>   too); release tooling that never ships in the image in the top-level
>   `tools/<area>/`. Both are `set -euo pipefail`, `LC_ALL=C`, no `eval`, and
>   every value that reaches a command line is regex-validated first. *(The
>   worked example of both halves — `backend/updater/` and `tools/update/` —
>   is dormant in `attic/update-channel/`; read it there before writing a new
>   one.)*

### D10a — `displayName` for the permanent stay ✅ **`"Niclas & Lisa"`**

**Decided by the owner 2026-12-22: `displayName = "Niclas & Lisa"`, every room,
and the greeting template is not touched.** My recommendation (the room's own
name, plus editing the template away from interpolating a guest name) was
**based on a wrong premise and is withdrawn** — see the resolution note in
D10.4: the owner's configured property content reads the **host's** name there,
so the possessive sentence is intended. `"Dauergast"` was never in play.

Mechanically, for T-15: one literal, `"Niclas & Lisa"`, used identically for
every room's permanent stay, documented as the convention. **No template edit,
no property-content edit, no `%dev` seed edit.** The `&` needs no escaping
anywhere on this path — it travels as JSON and renders as text, and the one
place it could matter (the generated TS client) never receives a raw
`displayName` for a guest, since the guest payload carries only resolved
template strings.

### D10b — an upper bound on `checkOut`? ✅ **no bound**

**Decided by the owner 2026-12-22: (b), no bound** — as recommended. The only
value that breaks is beyond year 292 million, only an authenticated admin can
write it, and a bound would be a contract change (`StayDto`) plus a new named
400 for a defect nobody has hit.

What this obliges instead, and it is the whole mitigation, so it may not be
dropped from T-14/T-15: the `Instant.MAX` / `toEpochMilli()` overflow of
**D10.2** is written down in two places — the new test's javadoc (where
someone changing the test will read it) and the `backend/README.md` convention
section (where someone writing the stay will read it). `9999-12-31T00:00:00Z`
is covered by the test; the unguarded cliff beyond it is covered by prose, and
that asymmetry is deliberate and now owner-approved rather than assumed.

**REQ-1016's list is therefore closed empty** — Part C changes no Stay code.

## 9. System-context updates (part of this phase's deliverable, REQ-1018)

Written by `dev` in the documentation step, listed here so nothing is
rediscovered:

- **Component tables** — the five `update-channel` rows (Update contract,
  `de.gxp.update`, `backend/updater/`, `tools/update/`, volume
  `gxp-updates`) and the `UpdateScheduler` row: replaced by **one** row
  stating the capability is dormant in `attic/update-channel/` with a link to
  `RESTORE.md`. Rows are not silently dropped — a reader who remembers the
  feature must find out where it went.
- **"Scheduled housekeeping"** — five jobs → three (D9).
- **"Update channel" cross-cutting bullet** — replaced by a dormancy
  sentence; the key-custody and updater-self-update notes move with it.
- **Deployment-model ⚠️ "No central patching" row** — its *Note 2026-08-26*
  (*"every box now pulls its own updates"*) is amended: the row returns to
  being the dominant long-term risk, with the dormancy and the way back named.
- **"Open security questions"** — the resolved *"How do instances get updated,
  and who is responsible?"* entry is **re-opened** with its history intact:
  resolved 2026-08-26, dormanted 2026-12-22, answer for a single apartment is
  "by hand, on site, by the owner".
- **Flyway/migration version references** in the `menu`, `guest` and Flyway
  rows and in the `sidebar-catalogue-overflow` paragraph — renumbered (2.2).
- **`docs/features/index.md`** — the `update-channel` row's status becomes
  *Dormant (attic)* with its review history intact; the two tracked items that
  depend on it ("Updater self-update", "Signing-key custody (D-2)") are marked
  **parked with the feature**, not closed — key custody specifically must not
  read as discharged; and a new row for this feature.
- **`docs/backend/specification.md` §11 item 8** — the resolved answer gains a
  dormancy note (the same treatment as the system-context open question).
- **`docs/backend/remote-operations.md` §12 status table** — Part C's *"Built,
  architect review closed"* becomes *"Built, then dormanted 2026-12-22"*. §6
  and the rest of that document are a **decision record and are not
  rewritten**.

# Restoring the update channel

This document is the restoration contract for `attic/update-channel/`, the
parked `update-channel` feature (REQ-701…REQ-729, `docs/features/update-channel/`).
It was decommissioned by `remove-update-channel`
(`docs/features/remove-update-channel/`) on 2026-12-22. Read this file in
full before moving anything back — the two rules below come before any list
on purpose.

## Rule 1 — this will not compile as-is

Nothing under this directory is built, tested or type-checked once it is
dormant. By the time anyone restores it, the rest of the repository will have
moved on — Quarkus versions, `ApiErrors` signatures, the audit constants the
code expects, the contract shape — and the attic will not have moved with it.
**Restoring means "move the files back, then make them compile against
today's code,"** not "move the files back and it works." Budget for that; it
is the accepted cost of keeping dead code out of the build rather than
reconstructing it from a six-month-old diff (see
`docs/features/remove-update-channel/02-design.md` §D1).

## Rule 2 — V8 and V9 come back as the next free version numbers, never their old slots

The two update-channel migrations (`V8__update_channel.sql`,
`V9__update_channel_trusted_keys.sql`) must **not** be re-added as `V8`/`V9`
at restore time. They are added as whatever the **next two free version
numbers** are then (for example `V11`/`V12`, if the head at restore time is
`V10`).

**Why:** Flyway validates applied migration history by version number *and*
checksum. By the time this is restored, a real database may already have run
`V1`…`V10` (or further, if other features have since added migrations).
Inserting a migration *underneath* already-applied history fails Flyway's
validation on the next boot, and `flyway repair` cannot fix an inserted gap —
only a destructive history rewrite can, which is not an option against a
database that matters. The SQL content itself needs **no change** to be
renumbered: `update_channel` has no foreign key to anything and nothing else
references it (verified at decommission time — see Design §3/F1), so it can
be created at any point in the migration history, at any version number.

Only the **filenames** (and anything that names them, such as
`MigrationTest`'s head-version assertion) need to change to the new numbers.
The table and column definitions inside the files are restored byte-for-byte.

---

## Restoration inventory

Each section below states *where it came from* and *what to do*. Follow them
in order; later sections depend on earlier ones (the code will not compile
until the properties, contract and audit constants are back too).

### Files moved (`git mv`, history preserved — `git log --follow`)

Every file below moved from its repository-relative path to the identical
path under `attic/update-channel/`. To restore: `git mv
attic/update-channel/<path> <path>` for each, in any order (there is no
dependency between them beyond "the package must exist").

**`de.gxp.update` — main sources (13 files)**

- `backend/app/src/main/java/de/gxp/update/boundary/UpdateResource.java`
- `backend/app/src/main/java/de/gxp/update/control/ExchangeFiles.java`
- `backend/app/src/main/java/de/gxp/update/control/Manifest.java`
- `backend/app/src/main/java/de/gxp/update/control/ManifestClient.java`
- `backend/app/src/main/java/de/gxp/update/control/ManifestParser.java`
- `backend/app/src/main/java/de/gxp/update/control/ManifestVerifier.java`
- `backend/app/src/main/java/de/gxp/update/control/SemanticVersion.java`
- `backend/app/src/main/java/de/gxp/update/control/SigningKeyLoader.java`
- `backend/app/src/main/java/de/gxp/update/control/UpdateChannelRepository.java`
- `backend/app/src/main/java/de/gxp/update/control/UpdateControl.java`
- `backend/app/src/main/java/de/gxp/update/control/UpdateStateStore.java`
- `backend/app/src/main/java/de/gxp/update/entity/UpdateChannel.java`
- `backend/app/src/main/java/de/gxp/update/entity/UpdateChannelMapper.java`

**Scheduler (1 file, Part B)**

- `backend/app/src/main/java/de/gxp/infrastructure/scheduler/UpdateScheduler.java`

**Production trust set (1 file)**

- `backend/app/src/main/resources/update/signing-public-keys.pem`

**Migrations (2 files — see Rule 2 above; renumbering of V10-V12 is a
separate section below, "Migrations")**

- `backend/app/src/main/resources/db/migration/V8__update_channel.sql`
- `backend/app/src/main/resources/db/migration/V9__update_channel_trusted_keys.sql`

**`de.gxp.update` — test sources (13 files)**

- `backend/app/src/test/java/de/gxp/update/ManifestServer.java`
- `backend/app/src/test/java/de/gxp/update/SigningKeyResourceTest.java` — see
  "Known regression while dormant" below before restoring this one in
  isolation; it is the repository's only "no committed PEM private key" guard
- `backend/app/src/test/java/de/gxp/update/TestSigningKeys.java`
- `backend/app/src/test/java/de/gxp/update/UpdateApiTest.java`
- `backend/app/src/test/java/de/gxp/update/control/ExchangeFilesTest.java`
- `backend/app/src/test/java/de/gxp/update/control/ManifestClientTest.java`
- `backend/app/src/test/java/de/gxp/update/control/ManifestParserTest.java`
- `backend/app/src/test/java/de/gxp/update/control/ManifestVerifierTest.java`
- `backend/app/src/test/java/de/gxp/update/control/ReconcileTest.java`
- `backend/app/src/test/java/de/gxp/update/control/SemanticVersionTest.java`
- `backend/app/src/test/java/de/gxp/update/control/SigningKeyLoaderTest.java`
- `backend/app/src/test/java/de/gxp/update/control/UpdateCheckTest.java`
- `backend/app/src/test/java/de/gxp/update/control/UpdateTestSupport.java`

**Test PEM fixtures (5 files — see ".gitignore" section below; these were
kept tracked by `git mv`, not re-ignored)**

- `backend/app/src/test/resources/update/test-signing-private-key.pem`
- `backend/app/src/test/resources/update/test-signing-private-key-2.pem`
- `backend/app/src/test/resources/update/test-signing-public-key.pem`
- `backend/app/src/test/resources/update/test-signing-public-key-2.pem`
- `backend/app/src/test/resources/update/test-signing-public-keys.pem`

**Host-side updater (`backend/updater/`, 29 files)** — moved whole:
`gxp-updater.sh`, `gxp-updater.service`, `gxp-updater.timer`, `install.sh`,
`updater.conf.example`, `test/parse.sh`, `test/rehearsal-lib.sh`,
`test/rehearse-registry.sh`, `test/rehearse-rollback.sh`,
`test/rehearse-systemd.sh`, `test/smoke-apply.sh`, and 20 files under
`test/fixtures/` (manifests, signatures and updater-state JSON fixtures). To
restore: `git mv attic/update-channel/backend/updater backend/updater`.

**Release signing tooling (`tools/update/`, 2 files)** — moved whole:
`gen-signing-key.sh`, `sign-manifest.sh`. To restore: `git mv
attic/update-channel/tools/update tools/update`. After this, `tools/`
again holds `design-canvas/`, `pi-provision/` and `update/`.

### What is deliberately NOT restored automatically

- **The release signing private key material.** It was never committed to
  this repository in the first place (only the *public* trust set and the
  *test* key pair were ever tracked) — there is nothing under the attic to
  move back for it. Re-enabling the channel means generating a fresh key pair
  with `tools/update/gen-signing-key.sh` (once restored) and handling custody
  as a new operator task — see `docs/features/index.md`'s "Signing-key
  custody (D-2)" tracked item, which stays **parked with this feature**, not
  closed.
- **The host-side install.** Running `backend/updater/install.sh
  --current-version …` on the box (registering the systemd unit/timer) is an
  operational step the operator performs after the code is restored and
  built; it is not a repository change and this document does not do it for
  you.

### `.gitignore`

The REQ-725 private-key block's two `!` negations were path-pinned to the
test PEM fixtures' pre-attic location. Retargeted at the attic path in the
same commit that moved the fixtures, so they stay tracked through any future
`git add -A` or clean checkout. Original text preserved verbatim in
`fragments/gitignore.fragment`. To restore: move the fixtures back first,
then restore the two negation lines to the non-attic path (the fragment has
the exact original text) — the `*signing-private-key*` rule itself never
changes.

### Contract (`api/openapi.yaml`)

Removed: the `manager-updates` tag; the four paths `/api/manager/updates`,
`/api/manager/updates/settings`, `/api/manager/updates/apply`,
`/api/manager/updates/check`; the five schemas `UpdateCheckOutcome`,
`AvailableUpdateDto`, `UpdaterStateDto`, `UpdateStatusDto`,
`UpdateSettingsRequest`. Byte-faithful original text is in
`fragments/openapi-manager-updates.yaml`, which also states the exact
re-insertion points. `DeviceUpdateRequest` and `GuestPreferencesUpdate` were
**never part of this feature** (similar name only) and were never touched.

To restore: paste the fragment's three pieces back into `tags:`, `paths:`
and `components.schemas:`, then `./mvnw verify` — the generator regenerates
`ManagerUpdatesService` and the five TypeScript models on its own.

### Generated client (`packages/api-client/`)

Six files were committed with no source once the contract lost the tag and
are `git rm`'d (the generator does not delete orphaned output):
`api/managerUpdates.service.ts`, `model/updateStatusDto.ts`,
`model/updateSettingsRequest.ts`, `model/availableUpdateDto.ts`,
`model/updaterStateDto.ts`, `model/updateCheckOutcome.ts`. `api/api.ts`'s
`APIS` array and `model/models.ts` dropped their references to these on
their own when the generator ran against the cut contract.

To restore: after the contract fragment is pasted back, `./mvnw verify`
regenerates all six files (and re-adds the `ManagerUpdatesService` entry to
`APIS`) without any hand-editing. `model/deviceUpdateRequest.ts` and
`model/guestPreferencesUpdate.ts` were never removed and need no action.

### Properties (`application.properties`)

Removed: the `# --- Update channel …` header comment and the 11
`gxp.update.*` / `%test.gxp.update.*` keys (original location: directly
after `quarkus.scheduler.tracing.enabled=false`, before the `# ---
Datasource` section). Byte-faithful text in
`fragments/application.properties.fragment`, which also states where it was
re-inserted.

**`quarkus.scheduler.tracing.enabled=false` and its comment were NOT
removed** — they belong to `quarkus-scheduler`, which stays in use for the
three remaining jobs, and that pin's rationale is restated (re-dated, not
weakened) rather than touched by this removal. Do not re-add a second copy of
this property when restoring the fragment above it.

### Migrations

`V10__catalogue_expansion.sql` → `V8__catalogue_expansion.sql`,
`V11__home_is_mandatory.sql` → `V9__home_is_mandatory.sql`,
`V12__info_module_content.sql` → `V10__info_module_content.sql` (`git mv`,
no SQL content change beyond the one reworded comment below). Flyway head is
now `10`, versions `V1`…`V10`, no gaps. **See Rule 2 at the top of this
document** for the restore-time rule — V8/V9 (`update_channel`) do not
reclaim these numbers; they become whatever the next two free numbers are
when restored.

`V8__catalogue_expansion.sql` (the renamed file)'s header comment, originally
line 31, read *"Since constitution v1.8.1 instances are patched automatically
through the signed update channel, so a release that adds catalogue rows
would otherwise put new sections on a running property's guest screens behind
the manager's back."* It now reads *"A release that adds catalogue rows would
otherwise put new sections on a running property's guest screens behind the
manager's back."* — the rationale (a release must not surprise a running
property) survives; only the now-false claim that this happens automatically
through the channel is gone. Same treatment applied to one comment and one
javadoc sentence in `CatalogueExpansionTest.java`.

Every other reference to the old numbers was updated to match (not moved —
these files stay in the active build): `MenuFixtures.java` (×2 javadoc),
`CatalogueExpansionTest.java` (javadoc + 4 assertion/comment sites),
`DevDataSeeder.java` (×3 javadoc), `MandatoryMenuItemTest.java` (×2 comments),
`MigrationTest.java` (head pin `"12"`→`"10"`, method renamed
`flywayHeadIsV12InfoModuleContent` → `flywayHeadIsV10InfoModuleContent`, the
explanatory comment block rewritten without naming the old numbers literally,
the `trusted_keys` column assertion removed, and the whole
`updateChannelHoldsTheOneSeededRowWithItsDefaults` test removed — both cut
pieces preserved in
`fragments/migrationtest-update-channel-assertions.java`), and three rows of
`docs/system-context.md` (the `menu` row, the `guest` row, the
`module-registry.ts` row, and the sidebar-catalogue-overflow paragraph's
Flyway reference). `ManagerUserCarryOverTest`'s `V5__manager_user.sql`
path-based reference needed no change — V5 did not move.

To restore: after `git mv`-ing V8/V9 back in as new, next-free version
numbers (never V8/V9 again — Rule 2), re-rename
`V8__catalogue_expansion.sql`/`V9__home_is_mandatory.sql`/
`V10__info_module_content.sql` up by however many new slots the restored
V8/V9 occupy, and revert every reference above to match the renumbering in
the other direction.

### Audit constants (`AuditControl.java`)

Removed: `ACTION_UPDATE_APPLY`, `ACTION_UPDATE_CHECK`, `ENTITY_UPDATE`,
`ENTITY_UPDATE_SETTINGS`, with their javadoc. Byte-faithful text in
`fragments/audit-control-constants.java`, which also states the exact
re-insertion points. **`ACTION_UPDATE` ("update") was NOT removed** —
property, room and stay all write it, and `AuditCoverageTest` still asserts
on it.

`api/openapi.yaml`'s `AuditEntryDto.action`/`.entity` descriptions never
listed the update-specific values in the first place (a pre-existing
documentation gap, not something this removal caused), so no contract edit
is needed there on restore either.

To restore: paste the fragment's constants back at their stated locations,
then reverse `AuditCoverageTest`'s half of `fragments/pinned-literals.md`
(`EXPLICIT_ENTRIES` gets the `UpdateControl#checkNow` row back,
`audited.size()` goes from `25` back to `28`).

### Pinned literals and floors

Four tests had a hand-pinned literal or floor lowered, each with a javadoc
sentence naming `remove-update-channel` as the reason (per the tests' own
javadoc, which demands that of anyone lowering a floor): `AuditCoverageTest`,
`ContractSecuredOperationsDeniedTest`, `ScheduledJobInventoryTest` (all three
detailed in their own sections above/below) and `MigrationTest` (its head pin
and the removed update-channel assertions, see "Migrations" above). Full
before/after text for all four is in `fragments/pinned-literals.md`.

### Known regression while dormant — the lost private-key guard

**Owner decision 2026-12-22 (Design §D7, decision (b)): accept the loss, no
replacement guard.** `SigningKeyResourceTest` — the repository's only test
that **no PEM private key is committed** — moved to the attic with the rest
of `de.gxp.update`'s test sources, and **no reduced version was written into
`de.gxp.security`** to replace it. This means:

- The repository currently has **no automated check** that a private key has
  not been accidentally committed anywhere under `src/main/resources`,
  `backend/<area>/` or `tools/<area>/`.
- The only control left is `.gitignore`'s `*signing-private-key*` rule
  (retargeted at the attic, see ".gitignore" above) — which is silent
  (nothing fails loudly if it is ever bypassed with `git add -f`) and was
  already overridden by name twice (the two test key negations).
- **Restoring the attic restores the test** — `SigningKeyResourceTest` comes
  back with the rest of `de.gxp.update`'s test sources and needs no
  rewriting to regain its coverage, only re-widening: it scans
  `src/main/resources`, `backend/updater/` and `tools/update/`, and all
  three must exist again for the scan to be meaningful.
- **`instance-identity-and-certs` should re-raise this** when it is picked
  up: that feature puts Ed25519 key material near `src/main/resources`
  again, which is exactly the situation this guard existed for. This note
  exists so that is not rediscovered from scratch.

### Compose & Dockerfile

`backend/compose.yaml` lost: the header's "Updates" paragraph and the
backup story's "gxp-updates is not part of the backup" sentence, the
`GXP_UPDATE_BASE_URL`/`GXP_UPDATE_CHANNEL` env vars + comments, the
`gxp-updates:/updates` volume mount, the `gxp-updates:` volume declaration +
comment, and the `image:` comment was reworded (no longer claims an updater
rewrites it). `restart: unless-stopped` on both services and the
`image: ${GXP_IMAGE:-gxp-backend:1.0.0-SNAPSHOT}` line itself were **not**
touched — both are independent of the update channel. Byte-faithful removed
text, with exact re-insertion points, in `fragments/compose.fragment.yaml`.

`backend/app/src/main/docker/Dockerfile.jvm` lost the `/updates` directory
creation (comment + `RUN mkdir -p /updates …`), originally between the
`/tls` directory creation and the entrypoint `COPY` line. Byte-faithful text
in `fragments/dockerfile-jvm.fragment`.

To restore: paste each fragment back at its stated location; `docker compose
-f backend/compose.yaml config` and `docker compose build app` should be run
afterward to confirm both files are valid again.

### Documentation

Every document that asserted the channel was active was corrected to say
**dormant, restorable per this file** rather than "removed" (which would be
false) or left silently stale:

- **`docs/system-context.md`** — the five component rows (Update contract,
  `de.gxp.update`, `backend/updater/`, `tools/update/`, volume
  `gxp-updates`) plus the `UpdateScheduler` row collapsed into one dormancy
  row; original text preserved in `fragments/system-context-rows.md`.
  "Scheduled housekeeping" now says three jobs. The "Update channel"
  cross-cutting bullet, the deployment-model "No central patching" row and
  the "Open security questions" → "How do instances get updated?" entry are
  all re-stated as dormant with their history intact (resolved 2026-08-26 →
  dormant 2026-12-22 → by hand on site for one apartment). The Flyway
  version references in the `menu`, `guest`, `module-registry.ts` rows and
  the `sidebar-catalogue-overflow` paragraph were renumbered (see
  "Migrations" above).
- **`backend/README.md`** — the whole `## Updates (update-channel)` section
  (the file's last section) was replaced by a short `## Updating this box`
  note (by hand, on site; names this file). Original text preserved in
  `fragments/backend-README-updates.md`. The `.env`/`GXP_IMAGE` note in the
  first-run comment block, which attributed `.env` rewriting to the host
  updater, was reworded to drop that claim (fragment not needed — the
  replacement sentence is self-contained).
- **`backend/CLAUDE.md`** — its "non-Java pieces of the backend" bullet was
  rewritten by `planner` before `dev` started (owner decision D8b, written
  verbatim) to redirect its `backend/updater/`/`tools/update/` worked
  example to this attic. Not touched again here.
- **`docs/backend/specification.md`** §11 item 8 — the resolved "How do
  instances get updated?" answer gained a dormancy note; the original
  resolved answer was not deleted.
- **`docs/backend/remote-operations.md`** — its Part C status row gained a
  "then dormanted 2026-12-22" clause; §6 and the rest of that document are
  the decision record for what was built and were not rewritten.
- **`docs/features/index.md`** — the `update-channel` row's status became
  *Dormant (attic)* with its review history intact; its two tracked items
  ("Updater self-update", "Signing-key custody (D-2)") are marked **parked
  with the feature, not discharged** — restoring the attic does not by
  itself discharge either; a `remove-update-channel` row was added.
- **Deliberately not touched:** `docs/features/update-channel/**` (the
  pipeline record of the completed feature — historical, not attic
  material) and `docs/features/instance-identity-and-certs/**` (its planned
  `V10` migration now collides with this renumbering — a recorded finding,
  not resolved here; re-plan its migration number when that feature is
  picked up).

To restore: reverse each bullet above — put the five-row breakdown and the
"Update channel" mechanism bullet back in `docs/system-context.md`
(fragment has the original text), restore `backend/README.md`'s "Updates"
section from its fragment, and remove the dormancy language from the three
`docs/backend/*` / `docs/features/index.md` edits (or update it to reflect
whatever the restored mechanism actually is, if it has changed).

---

## Cross-check against Design §2 (the removal inventory)

Every item in `docs/features/remove-update-channel/02-design.md` §2 is
accounted for above: §2.1 "Move" → "Files moved"; §2.2 "Rename (migrations)"
→ "Migrations"; §2.3 "Edit (fragment preserved)" → "Contract", "Generated
client", "Properties", "Audit constants", "Pinned literals and floors",
"Compose & Dockerfile", "Documentation", ".gitignore"; §2.4 "Delete
outright" → nothing was deleted as a whole file, which is why there is no
section by that name here. A reader who has never seen this feature should
be able to restore every touch point by following the sections above, in
order, without opening a diff.

---

## Closing note

This document, the files it moved and the fragments it indexes are the
whole restoration contract. Nothing about this capability was deleted —
the two migrations and everything else moved, intact, under their original
paths; the only text that exists solely here (not in the active build) is
the handful of fragments of shared files that could not move whole. Follow
Rule 1 and Rule 2 above, then the sections of "Restoration inventory" in
order, and the capability comes back the way it left: deliberately, not by
archaeology.

## Before reactivating

- Settle custody of the signing keys (passphrase on both private keys, offline backup of key 1, key 2 on a separate medium).
- The host updater does not update itself through the channel; decide whether it should.

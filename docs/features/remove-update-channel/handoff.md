# Handoff: `remove-update-channel`

**Branch:** `refactor/remove-update-channel` (checked out by `lead`)
**Last session:** 2026-12-22 — `reviewer` re-checked commit `a9ec053` and
confirmed **PASS ✅** (full re-check section in [06-review.md](06-review.md))
**Phase reached:** review complete, PASS ✅ — ready to merge from a review
standpoint. No open findings remain.

**Fix applied (commit `a9ec053235db5ab0ea3191e00a3db86bb9f7dcb2`):**
- `backend/app/src/main/java/de/gxp/guest/control/GuestContentVersion.java:24-27`
  — reworded `bootId`'s javadoc: "...and any release that used to be
  delivered by the signed update channel (dormant in
  `attic/update-channel/`)."
- `backend/app/src/test/java/de/gxp/menu/CatalogueExpansionTest.java:148-149`
  — reworded `partialConfigReplaceReEnablesTheFixtures()`'s comment: "The
  opt-out is durable against an automatic release — its purpose — but not
  against a careless API consumer."
- Comment-only; no behavior change. Re-ran `./mvnw verify` →
  **BUILD SUCCESS, Tests run: 371, Failures: 0, Errors: 0** — matches
  pre-fix numbers exactly.

**Re-check (2026-12-22, `reviewer`):** independently confirmed both lines
read accurately and are internally consistent with each file's own
precedent (the `GuestContentVersion.java` wording matches
`backend/CLAUDE.md`'s attic phrasing; the `CatalogueExpansionTest.java`
wording matches the earlier reworded class-level javadoc in the same file).
Re-ran `./mvnw verify` independently (exit 0; summed `target/surefire-reports`
to `Tests: 371, Failures: 0, Errors: 0`) — identical to `dev`'s numbers, no
behavior drift. No new issues introduced by the wording. Updated
[06-review.md](06-review.md) with a "Re-check" section recording this.

**Next:** none — review complete, PASS ✅. Branch is ready to merge from a
review standpoint; merge itself is `lead`'s/the owner's call.
**Governance:** `docs/constitution.md` **v1.11.0** (this feature produced it) —
`06_review` ran against v1.11.0

## Final state (2026-12-22) — T-01…T-21 all done

**Backend:** `./mvnw verify` → **BUILD SUCCESS, 371 tests, 0 failures, 0
errors** (2 min 51 s). `src/main/java` **88** (102 − 14, the exact predicted
delta); `src/test/java` **83** (96 − 13). All five architecture guards green.
**Frontend:** `npm test` **333/333 in 37 files**; `npm run build` clean
(473.85 kB / 108.40 kB initial, unchanged by this feature).
`packages/api-client/` regenerated once (T-05) and stable since — no further
drift from the T-16…T-18 doc-only commits.

**Fresh-database verification (T-12), against real Postgres:** ten
`flyway_schema_history` rows, `V1`…`V10`, all `success = true`, head `10`;
`/api/system/ready` → 200; no `update_channel` table; `docker volume ls`
shows exactly `gxp_gxp-pgdata` + `gxp_gxp-tls`, no `gxp-updates`. Full
transcript below.

**`PermanentStayTest` (T-14):** green in isolation and green in the full
suite, run twice in a row with **identical results** (371/371 both times) —
proving its `@AfterEach` cleanup actually works against the shared Dev
Services database.

**Repo-wide grep (T-21):** `grep -rniE 'de\.gxp\.update|gxp\.update\.|GXP_UPDATE|gxp-updates|manager-updates|UpdateScheduler|update_channel'`
over `backend/app/src`, `api/`, `packages/`, `frontend/src`,
`backend/compose.yaml` → **three matches, all test javadoc/comments that
REQ-1009 itself requires** (naming a removal by name when lowering a pinned
floor): `ScheduledJobInventoryTest`, `AuditCoverageTest`,
`ContractSecuredOperationsDeniedTest`. None is live code, a property, a
contract path or a compose line. Flagged explicitly rather than silently
satisfying the grep's letter by deleting documentation REQ-1009 mandates —
see T-21 in `03-todo.md` for the full breakdown. Everywhere else, zero
matches outside `attic/**`, `docs/features/update-channel/**`,
`docs/features/instance-identity-and-certs/**` /
`docs/features/module-content/06-review.md` (other features' historical
docs, untouched per design), this feature's own dormancy notes
(`docs/system-context.md`, `docs/features/index.md`,
`docs/backend/specification.md`, `docs/backend/remote-operations.md`), and
`docs/constitution.md`'s amendment log.

## Commits on `refactor/remove-update-channel`

1. **`41faf12`** — T-01…T-11: the attic skeleton, every `git mv`, the
   contract cut + client regen, the properties/audit/compose/Dockerfile
   cuts, the Flyway renumbering, the four lowered pinned literals, first
   green (`./mvnw verify` 370/370, `npm test` 333/333, `npm run build`
   clean).
2. **`30eca10`** — T-12: the fresh-database verification transcript,
   recorded here and in `handoff.md`.
3. **`2509600`** — T-13…T-18: the Stay chain re-verification (no code
   change), `PermanentStayTest`, the `backend/README.md` "Permanent stays"
   convention, and the `docs/system-context.md` / `backend/README.md`
   ("Updating this box") / `docs/backend/specification.md` /
   `docs/backend/remote-operations.md` / `docs/features/index.md` dormancy
   documentation.
4. **(this session, pending)** — T-20/T-21: `RESTORE.md`'s closing sections
   (Documentation, the Design §2 cross-check, the closing note) and the
   final green + scope check recorded above.

No decision was escalated back to the owner during implementation — the
one standing stop-condition (T-13: "if anything needs a Stay code change,
stop") was not triggered; the chain was exactly as Design §D10.1 found it.

## Open items for `06_review` to know about

- **The three grep hits in test javadoc** (above) — a defensible reading of
  REQ-1003 vs. REQ-1009's own mandate, not hidden, worth the reviewer's own
  judgement call.
- **`instance-identity-and-certs` still plans a colliding `V10`** (finding
  N2/F4) — deliberately not touched here; whoever picks that feature up
  must renumber its migration.
- **The lost `SigningKeyResourceTest` private-key guard** (owner-accepted
  regression, G3/D7(b)) — recorded in `RESTORE.md`'s "Known regression
  while dormant" section, not re-litigated.

## T-12 fresh-database transcript (referenced above)

Run against real Postgres (not Dev Services): no stale
`gxp-pgdata`/`gxp-updates` volume existed on this box (first-ever `docker
compose` run here), so `down -v` had nothing to remove; ran `up -d --build`
(image built clean from the renumbered migrations) and verified directly
against the container:

```
gxp=# select installed_rank, version, description, success from flyway_schema_history order by installed_rank;
 installed_rank | version |     description     | success
----------------+---------+---------------------+---------
              1 | 1       | foundation baseline | t
              2 | 2       | domain config       | t
              3 | 3       | admin credential    | t
              4 | 4       | device pairing      | t
              5 | 5       | manager user        | t
              6 | 6       | second factor       | t
              7 | 7       | audit entry         | t
              8 | 8       | catalogue expansion | t
              9 | 9       | home is mandatory   | t
             10 | 10      | info module content | t
(10 rows)

gxp=# \dt update_channel
Did not find any relation named "update_channel".
```

`curl -fsk https://localhost:443/api/system/ready` → `{"status":"READY"}`,
HTTP 200. `docker volume ls | grep gxp` → exactly `gxp_gxp-pgdata` and
`gxp_gxp-tls`, no `gxp-updates`. Torn down again afterward (`down -v`) to
leave the dev box clean. **Ten rows, head 10, no gaps, no update_channel
table, ready 200 — the renumbering is proven against a real database.**

## What exists

| Document | State |
|---|---|
| [01-prd.md](01-prd.md) | **Approved** — REQ-1001…REQ-1020 in four parts (A removal, B scheduler, C Stay, D governance) |
| [02-design.md](02-design.md) | **Approved** — decisions D1…D10, findings F1…F8, the removal inventory (§2), all five owner decisions resolved (§8) |
| [03-todo.md](03-todo.md) | **All 21 tasks (T-00…T-21) done.** T-05…T-10 landed as one compile unit, committed together at T-11 (first green) per the owner's instruction never to commit mid-implementation |
| [04-analyze.md](04-analyze.md) | **PASS** (round 2) — round 1's GAPS and its one blocking gap are recorded there, not erased |

`docs/features/index.md` carries the registry row.

## The five owner decisions — all answered 2026-12-22

| # | Decision | Answer | Effect |
|---|---|---|---|
| G1 | Constitution principle 4's fourth bullet asserted *"Instances **are** patched through an outbound, signed update channel"* | ✅ **(a) amend as v1.11.0**, text approved verbatim | **Written.** `docs/constitution.md` is v1.11.0 / 2026-12-22, amendment-log entry + dormancy parenthetical on principle 4. **T-19 done** |
| G2 | `backend/CLAUDE.md`'s "non-Java pieces" bullet named `backend/updater/` + `tools/update/`; both leave | ✅ **adopted verbatim** | **Written.** T-17 no longer edits `backend/CLAUDE.md` — `dev` verifies only |
| G3 | `SigningKeyResourceTest` holds the repo's only "no committed PEM private key" check and goes to the attic | ✅ **(b) accept the loss** *(against my recommendation of (a))* | **T-09 adds no test file.** Record the regression in `RESTORE.md` → "Known regression while dormant"; `.gitignore` is the control; restoring the attic restores the test; `instance-identity-and-certs` to re-raise |
| G4 | The permanent stay's `displayName` | ✅ **`"Niclas & Lisa"`**, greeting template **not** touched | **My D10.4 premise was wrong** — the owner's property headline reads the **host's** name, not the guest's; the `%dev` seed was the wrong corpus to reason from. T-15 loses its template-edit step and touches only `backend/README.md`; T-14 uses the literal |
| G5 | Upper bound on `checkOut`? | ✅ **(b) no bound** — as recommended | No Stay code change. **REQ-1016 closed empty.** The documented `Instant.MAX` bound (T-14 javadoc + T-15) is the whole mitigation and may not be thinned |

**Two mitigations are now load-bearing rather than optional**, because the
owner declined code-level fixes on the explicit basis that they are documented:
the `Instant.MAX` bound (G5) and the private-key regression note (G3). Treat a
missing one as a defect, not a doc nit.

## Findings worth not re-deriving

- **F1** — V8/V9 are fully independent of V10–V12 in both directions:
  `update_channel` has no FK and nothing references it; V10's only mention of
  the channel is a prose comment on line 31. Renumbering needs no SQL change
  beyond rewording that comment.
- **F2 — OpenTelemetry:** `quarkus.scheduler.tracing.enabled=false`
  (`application.properties` 132–138) is attributable to **`quarkus-scheduler`**,
  dated 2026-08-25 (before `update-channel`), and the update channel's HTTP was
  a plain JDK `HttpClient` with no Quarkus tracing integration. The scheduler
  stays → **the pin stays**. Nothing else tracing/telemetry exists anywhere.
- **F3** — `AuditEntryDto.action`/`.entity` descriptions in the contract never
  listed the update values; removal needs no edit there. Pre-existing gap, not
  fixed.
- **F6** — `Dockerfile.jvm` 101–105 creates `/updates` (not in the brief's list).
- **F7** — the OpenAPI generator does **not** delete orphaned output: six
  committed client files need `git rm`. `deviceUpdateRequest.ts` and
  `guestPreferencesUpdate.ts` are unrelated and must survive.
- **D3/R5** — `.gitignore`'s private-key negations are path-pinned to the test
  PEMs' current location; they must be retargeted at the attic in the same
  commit.
- **D10** — a stay to `9999-12-31T00:00:00Z` works through the entire chain
  with **no code change**. Four consequences to document (overlap blocks every
  later stay; the preference never resets; `{stay.checkOut|…}` and
  `{stay.displayName}` read oddly; `T00:00:00Z` not `T23:59:59Z`, to avoid a
  five-digit local year).
- **N2** — `instance-identity-and-certs` plans a `V10`; the renumbering takes
  it. Reported, not resolved.

## Counts — predicted vs. achieved

All predictions held exactly:

- `src/main/java`: predicted **102 → 88**, achieved **88**. 13 test classes
  left `src/test/java` (96 → 83, achieved 83).
- Contract operations: predicted **57 → 53**, secured **51 → 47** — pinned
  and asserted green in `ContractSecuredOperationsDeniedTest` (48 cases ran).
- Audited Control methods: predicted **28 → 25** — pinned and asserted green
  in `AuditCoverageTest`.
- Scheduled jobs: predicted **5 → 3** — pinned and asserted green in
  `ScheduledJobInventoryTest`.
- Flyway: predicted head **12 → 10**, versions 1…10, no gaps — achieved and
  verified against both Dev Services (`MigrationTest`) and real Postgres
  (T-12's transcript, above).
- Files moved to the attic: **67** (`attic/update-channel/backend` +
  `attic/update-channel/tools`, `git mv`, history preserved) plus **10**
  fragment files (9 predicted, 1 more added:
  `migrationtest-update-channel-assertions.java`, for the `MigrationTest`
  cuts) and `RESTORE.md` itself.
- Backend test total after the removal (T-11): **370**. After T-14 added
  `PermanentStayTest`: **371**. Both are post-removal counts (the 13
  `de.gxp.update` test classes and their methods had already left by T-11);
  the authoritative number for either checkpoint is the `BUILD SUCCESS`
  figure `./mvnw verify` reported, not a hand-derived arithmetic.

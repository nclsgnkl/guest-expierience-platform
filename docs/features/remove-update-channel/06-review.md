# Review: Remove the Update Channel (decommission to `attic/`)
**Feature:** [index.md](../index.md) | **PRD:** [01-prd.md](01-prd.md) | **Design:** [02-design.md](02-design.md) | **TODO:** [03-todo.md](03-todo.md) | **Analyze:** [04-analyze.md](04-analyze.md) | **Handoff:** [handoff.md](handoff.md)
**Result:** PASS ✅ (re-check round; both 🟡 Minor findings fixed in `a9ec053`)
**Governed by:** `docs/constitution.md` v1.11.0
**Commits reviewed:** `41faf12`, `30eca10`, `2509600`, `53fd6c1` (diff against `main`), re-checked against `a9ec053`, `aded3f4`

## Summary

This is an unusually well-executed decommission. Every REQ-ID I checked by
hand (not just by reading the coverage table) actually holds on disk:
migration renumbering is gap-free and reference-clean, the attic move used
`git mv` with history preserved, the OpenAPI/generated-client cut is exact
(the two innocently-similar files survived, the six orphans are gone), the
scheduler inventory is exactly three jobs with both non-vacuity floors
untouched, the audit constant/coverage/contract-floor edits all carry the
required javadoc naming the removal, `RESTORE.md` opens with both mandated
rules before any list and cross-references Design §2 completely, the
constitution and `backend/CLAUDE.md` edits are byte-for-byte the approved
text, `PermanentStayTest` proves the full D10.5 chain with the correct
`displayName` literal and no log-visible guest data, and the out-of-scope
guardrails (frontend/src, pom.xml, package.json, auth/user untouched,
smart-home placeholder, `instance-identity-and-certs` left alone) all hold.

I re-ran the build myself rather than trusting the handoff's numbers:

- `cd backend/app && ./mvnw verify` → **BUILD SUCCESS**, `Tests run: 371,
  Failures: 0, Errors: 0` — matches the handoff exactly.
- `cd frontend && npm test` → **333/333 passed (37 files)** — matches.
- `cd frontend && npm run build` → clean, **473.85 kB / 108.40 kB** initial —
  matches exactly (nothing drifted).
- `frontend/package-lock.json` is still the only uncommitted drift in the
  tree, and `git diff main..refactor/remove-update-channel --
  frontend/package-lock.json` is empty — confirms it is pre-existing
  working-tree drift, not something these four commits touched, consistent
  with the Non-goals list.
- `grep -rln "attic" **/pom.xml backend/app/pom.xml frontend/angular.json
  frontend/package.json` → nothing. The attic is reachable from no build
  path, confirming A2/REQ-1001's third criterion without needing to rename
  the directory and rebuild.

Two things below are real misses, both textual, both outside what REQ-1009
requires or REQ-1003's literal grep catches — which is exactly why they
slipped past `dev`'s own T-21 sweep. Neither is a functional defect.

## Findings

| # | Severity | Category | File | Finding | Fix |
|---|----------|----------|------|---------|-----|
| 1 | 🟡 Minor | Documentation accuracy | `backend/app/src/main/java/de/gxp/guest/control/GuestContentVersion.java:26-27` | **Main production source, not a test, states a currently-false claim.** The class javadoc says `bootId` "covers everything that changes content without writing a row: migrations, seeders, the server-side settings-chrome constants, **and any release delivered by the signed update channel**." After this feature nothing ships that way — the claim describes an active mechanism that is now dormant. This file is the exact one REQ-1013/1014 asked this review to scrutinize (the ETag fingerprint chain), and it is main source, so REQ-1003's spirit ("no reference to any of them from code that does compile") applies even though the literal grep pattern (`de\.gxp\.update\|...\|update_channel`) doesn't match the prose "signed update channel" (two words, no dot/underscore) and so didn't fire in `dev`'s T-21 sweep. | Reword to the past tense or name the dormancy, e.g. "...and any release that used to be delivered by the signed update channel (dormant in `attic/update-channel/`)" — one line, no behavior change. |
| 2 | 🟡 Minor | Documentation accuracy | `backend/app/src/test/java/de/gxp/menu/CatalogueExpansionTest.java:149` | **Same class of miss, and inconsistent with this very file's own precedent two edits earlier.** `dev` correctly reworded this file's *class-level* javadoc (lines 27-29) to drop "...and instances are patched automatically (constitution v1.8.1)" in favour of "a release must not put new sections on a running property's guest screens behind the manager's back" — but a structurally identical sentence 120 lines later in `partialConfigReplaceReEnablesTheFixtures()`'s javadoc was missed: "The opt-out is durable **against the update channel** — its purpose — but not against a careless API consumer." Same file, same rationale, same fix already applied once just not here too. | Apply the same rewording dev already used once in this file, e.g. "The opt-out is durable against **an automatic release** — its purpose — but not against a careless API consumer." |
| 3 | 🟢 Info | Process | `docs/features/remove-update-channel/handoff.md` / T-21 | The three grep hits `dev` did flag (`ScheduledJobInventoryTest`, `AuditCoverageTest`, `ContractSecuredOperationsDeniedTest` javadoc) are correctly judged acceptable — REQ-1009 *requires* naming the removal in the javadoc of a lowered pinned literal, and REQ-1003's acceptance criterion explicitly carves out exactly this category. No change needed there; I independently re-derived the same three matches with the same grep and agree with `dev`'s call. Findings 1-2 above are a different category (free-standing prose, not a pinned-literal javadoc REQ-1009 mandates) and that's why they weren't caught by the same reasoning. | None — recorded so a future reviewer doesn't re-litigate the three accepted hits. |

Counts: 🔴 0 · 🟠 0 · 🟡 2 · 🟢 1

## Verification detail (spot-checked independently, not just read)

- **Migration renumbering (point 1 of the brief):** `ls db/migration/` is
  exactly `V1`…`V10`, no gaps, no `update_channel` file in the active tree.
  `grep -rn 'V1[12]\b'` over `backend/app/src` and `docs/system-context.md`
  → nothing. Every renamed reference site the Design table promised
  (`MigrationTest`, `CatalogueExpansionTest`, `MenuFixtures`,
  `DevDataSeeder`, `MandatoryMenuItemTest`, `docs/system-context.md`'s
  `menu`/`guest`/Flyway rows) was actually edited, not just planned.
  `V8__catalogue_expansion.sql`'s line-31 comment is reworded correctly
  (rationale kept, channel claim dropped). Flyway history consistency for a
  fresh DB was independently re-confirmed via `./mvnw verify`'s
  `MigrationTest` pass (head `"10"`) and the handoff's T-12 real-Postgres
  transcript (ten rows, head 10, no gaps) — I did not re-run `docker compose
  down -v` myself (destructive against this box's one dev database) but the
  transcript is internally consistent with everything else I verified.
- **Attic move preserved history (point 2):** `git diff --stat -M` shows
  every moved file as a rename (`0` lines changed) rather than a
  delete+add; `.gitignore`'s two negations were retargeted at the attic
  path in the same commit the fixtures moved in, and `git check-ignore`
  confirms they are not re-ignored.
- **OpenAPI/client cut (point 3):** the tag, four paths and five schemas are
  gone from `api/openapi.yaml`; the six orphaned generated files are
  `git rm`'d; `model/deviceUpdateRequest.ts` and
  `model/guestPreferencesUpdate.ts` are present and untouched; `api/api.ts`
  no longer lists `ManagerUpdatesService`.
- **Scheduler (point 4):** `ScheduledJobInventoryTest.PINNED_INVENTORY` is
  exactly the three `02:00` entries; `MAIN_SOURCE_FLOOR`/`INVENTORY_FLOOR`
  untouched; `AuditScheduler`/`AuthScheduler`/`DeviceScheduler` byte-identical
  to `main`; the tracing pin and its (re-dated) rationale are intact and
  correctly attributed to `quarkus-scheduler`, not the removed HTTP client.
- **`PermanentStayTest` (point 5):** proves the full chain end-to-end
  (`201` round-trip, DB re-read, device-scoped `GET /api/guest/content` with
  `OCCUPIED`/`home`/strong ETag/`304`, successful preference write instead of
  `409 room-vacant`, `409 stay-overlap` on a second stay) with
  `displayName = "Niclas & Lisa"` and assertions on response bodies only
  (principle 3). `@AfterEach` cleans up stay, device, room and the property
  template it mutated.
- **`RESTORE.md` (point 6):** opens with Rule 1 ("will not compile as-is")
  and Rule 2 (next-free version numbers, with the Flyway reasoning) before
  any list; every section of Design §2 is cross-referenced; the "Known
  regression while dormant" section records the lost `SigningKeyResourceTest`
  guard exactly per owner decision D7(b) — no replacement test exists
  anywhere in the diff.
- **Constitution v1.11.0 and `backend/CLAUDE.md` (point 7):** both diffs are
  character-for-character the text in Design §D8/§D8b (confirmed by direct
  diff comparison against the design doc's quoted blocks).
- **Out-of-scope guardrails (point 8):** `git diff --stat` for
  `de/gxp/{audit,auth,user}/**` shows only the five-line `AuditControl.java`
  constant removal permitted by REQ-1008; `pom.xml`/`package.json` untouched
  anywhere; `frontend/src` has zero diff lines; smart-home still a
  placeholder; `frontend/package-lock.json` and the `*-null.sha256` drift are
  pre-existing, not touched by these four commits.
- **The flagged tension (point 9):** judged acceptable — see finding 3 above.
- **Build green (point 10):** re-run myself, see Summary. Nothing in the
  attic is reachable from any build config.

## Escalation

**No architect escalation needed.** Nothing here is architecturally risky —
this is a subtractive change with no new pattern, no new dependency, no
concurrency, no new external integration. The two findings are prose
accuracy, not design or security issues.

### Top 3 Recommendations

1. Fix finding 1 (`GuestContentVersion.java`) — one line, in main source,
   in the exact file this feature's own verification chapter centers on.
2. Fix finding 2 (`CatalogueExpansionTest.java:149`) — apply the rewording
   `dev` already used once in the same file.
3. No other change needed. Once 1-2 land, re-run `./mvnw verify` (trivial,
   javadoc/comment-only) and this is a straight PASS — no new `dev` task,
   no re-plan, no gate re-run.

## Re-check (commit `a9ec053`)

Targeted re-check only — nothing else in the branch changed since the round
above, so this does not repeat the full checklist.

- **Finding 1 — `GuestContentVersion.java:24-27`.** Now reads: `bootId`
  "...covers everything that changes content without writing a row:
  migrations, seeders, the server-side settings-chrome constants, and any
  release that used to be delivered by the signed update channel (dormant
  in `attic/update-channel/`)." Accurate (past tense, names the dormant
  location) and consistent with `backend/CLAUDE.md`'s own phrasing for the
  attic ("is dormant in `attic/update-channel/`"). No new issue introduced —
  the sentence still parses cleanly as one bullet in the five-term javadoc
  list.
- **Finding 2 — `CatalogueExpansionTest.java:148-149`.** Now reads: "The
  opt-out is durable against an automatic release — its purpose — but not
  against a careless API consumer." Consistent with the class-level javadoc
  two edits earlier in the same file (which already dropped the update-channel
  framing in favour of "a release must not put new sections on a running
  property's guest screens behind the manager's back") — both now describe
  the hazard as "a release," not a named mechanism. No new issue: the
  sentence still reads correctly as the rationale for
  `partialConfigReplaceReEnablesTheFixtures()`, and the surrounding PINNED-NOT-
  ENDORSED comment block is otherwise untouched.
- **No collateral drift.** `git show a9ec053 --stat` touches only these two
  files, 4 insertions / 3 deletions total — comment-only, confirmed by reading
  the full diff context (not just the changed lines) in both files.
- **Build, re-run independently (not trusting the handoff's numbers):**
  `cd backend/app && ./mvnw verify` → exit code 0; `target/surefire-reports`
  summed to `Tests: 371, Failures: 0, Errors: 0` — identical to the original
  review and to `dev`'s own re-run, confirming no behavior changed.

**Verdict: PASS ✅.** Both 🟡 Minor findings are resolved, worded accurately,
and consistent with the rest of the file/convention set; no new issues from
the wording; build is green with the same test count as before the fix.
Ready to merge from a review standpoint.

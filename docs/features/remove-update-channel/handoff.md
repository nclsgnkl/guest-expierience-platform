# Handoff: `remove-update-channel`

**Branch:** `refactor/remove-update-channel` (checked out by `lead`)
**Last session:** 2026-12-22 — `dev` (T-01…T-12 implemented, in progress)
**Phase reached:** `05_implement` — T-01…T-12 done, continuing at T-13
**Next:** `05_implement` (`dev`), continuing at **T-13**
**Governance:** `docs/constitution.md` **v1.11.0** (this feature produced it) —
`06_review` runs against v1.11.0, not v1.10.0

## `dev` session progress (2026-12-22)

**T-01…T-11 committed** at `41faf12` — "Decommission the update channel to
attic/update-channel/ (T-01..T-11)". Backend `./mvnw verify`: **370 tests, 0
failures, 0 errors**; `src/main/java` count **88** (102 − 14, matching the
expected delta exactly). Frontend: `npm test` **333/333 in 37 files**; `npm
run build` clean (473.85 kB / 108.40 kB initial). `packages/api-client`
regenerated; the six orphaned `manager-updates`-only files removed;
`deviceUpdateRequest.ts`/`guestPreferencesUpdate.ts` untouched.

**T-12 — fresh-database verification, run against real Postgres (not Dev
Services):** no stale `gxp-pgdata`/`gxp-updates` volume existed on this box
(first-ever `docker compose` run here), so `down -v` had nothing to remove;
ran `up -d --build` (image built clean from the renumbered migrations) and
verified directly against the container:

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

**Next for `dev`:** T-13 (Stay chain re-verification — confirmation only,
per Design §D10 and this file's earlier findings), T-14 (`PermanentStayTest`),
T-15 (`backend/README.md` convention section), then Phase 5 documentation
(T-16…T-18) and the closing T-19 (already done)/T-20/T-21.

## What exists

| Document | State |
|---|---|
| [01-prd.md](01-prd.md) | **Approved** — REQ-1001…REQ-1020 in four parts (A removal, B scheduler, C Stay, D governance) |
| [02-design.md](02-design.md) | **Approved** — decisions D1…D10, findings F1…F8, the removal inventory (§2), all five owner decisions resolved (§8) |
| [03-todo.md](03-todo.md) | Not Started — T-00 ✅ and T-19 ✅ already applied; `dev` starts at **T-01**. T-05…T-10 are one compile unit committed together |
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

## Counts to expect

- `src/main/java`: **102 → 88** (13 + `UpdateScheduler`); 13 test classes leave.
- Contract operations: **57 → 53**, secured **51 → 47**.
- Audited Control methods: **28 → 25**. Scheduled jobs: **5 → 3**.
- Flyway: head **12 → 10**, versions 1…10, no gaps.
- Files moved to the attic: **~66** (+ 9 fragment files).

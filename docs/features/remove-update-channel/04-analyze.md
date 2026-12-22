# Analyze: Remove the Update Channel (decommission to `attic/`)
**Feature:** [index.md](../index.md) | **PRD:** [01-prd.md](01-prd.md) | **Design:** [02-design.md](02-design.md) | **TODO:** [03-todo.md](03-todo.md)
**Result:** PASS

> **Round 2 — 2026-12-22.** Round 1 returned **GAPS** with exactly one
> blocking gap (G1: the plan contradicted a ratified constitution clause,
> owned by phase `00_constitution` and unfixable in PRD/Design/TODO) plus four
> owner decisions gating individual tasks (G2–G5). **All five are answered.**
> G1 was discharged exactly as round 1 predicted — the owner chose Design
> §D8(a), the dormancy clause was written verbatim, and **no other artifact
> needed to change to clear it**.
>
> Governed by `docs/constitution.md` **v1.11.0** — the version this feature's
> own REQ-1019 produced. Planned against v1.10.0; `06_review` must be run
> against **v1.11.0**.
>
> **Two of the five answers changed the plan**, and both are reflected in the
> artifacts rather than only noted here: D7(b) removed a planned test
> (no replacement private-key guard) and D10a removed a planned edit (no
> greeting-template change, and the `displayName` reasoning withdrawn as
> wrong). See "Decisions applied" below.

## Coverage

`Status` means *"a task covers this"*, nothing more. On 2026-08-18 three
shipped defects violated `REQ-ID`s marked ✅ in a matrix exactly like this
one — a ✅ below is evidence that work is planned, never that it works.

| REQ-ID | Design section | TODO task(s) | Status |
|---|---|---|---|
| REQ-1001 attic exists, mirrors paths | D1, D2 | T-01, T-02, T-03, T-20 | ✅ |
| REQ-1002 `RESTORE.md` is the contract | D4, D5 | T-01, T-02, T-03, T-07, T-20 | ✅ |
| REQ-1003 nothing compiles or runs | D1, §2.1 | T-02, T-03, T-06, T-21 | ✅ |
| REQ-1004 migrations move + renumber, no gaps | D4, §2.2, F1 | T-01, T-07, T-12, T-16 | ✅ |
| REQ-1005 fragments preserved verbatim | D5, §2.3 | T-04, T-05, T-06, T-08, T-09, T-10, T-16, T-17 | ✅ |
| REQ-1006 contract + client | §4, F7, F8 | T-05 | ✅ |
| REQ-1007 compose + Dockerfile | §2.3, F6 | T-10 | ✅ |
| REQ-1008 four audit constants | D6, F3 | T-08 | ✅ |
| REQ-1009 pinned literals lowered with reasons | §2.3, D9 | T-07, T-08, T-09 | ✅ |
| REQ-1010 green build | §7 | T-11, T-21 | ✅ |
| REQ-1011 three scheduled jobs | D9 | T-09, T-16 | ✅ |
| REQ-1012 tracing pin stays | F2 | T-06 | ✅ |
| REQ-1013 Stay chain verified | D10.1–D10.4 | T-13, T-14, T-15 | ✅ |
| REQ-1014 the end-to-end-ish test | D10.5 | T-14 | ✅ |
| REQ-1015 convention documented | D10.2–D10.4 | T-15 | ✅ |
| REQ-1016 no Stay code change without the owner | D10b, §8 | T-00, T-13, "Owner decisions" table | ✅ |
| REQ-1017 fresh-DB verification | §3, A1 | T-12, T-21 | ✅ |
| REQ-1018 documents corrected or marked dormant | §9 | T-16, T-17, T-18 | ✅ |
| REQ-1019 constitution disposition | D8 | T-00 ✅, T-19 ✅ | ✅ **done** |
| REQ-1020 out-of-scope list holds | PRD Non-goals, F8 | T-11, T-21 | ✅ |

**Orphan check:** every task T-01…T-21 carries at least one `REQ-ID`; T-00 is
the decision-recording step and traces to REQ-1019 + REQ-1016. **No orphans.**

**Design fidelity:** every requirement has a design section that decides *how*,
and no PRD statement is contradicted by the Design. Three places where the
Design is *more* specific than the PRD and the PRD was written to match rather
than to be overridden: the six orphaned generated client files (F7), the
Dockerfile `/updates` block (F6) and the `.gitignore` negation paths (D3) — all
three are repository findings the brief did not list, folded into REQ-1006,
REQ-1007 and REQ-1005 respectively.

## Constitution compliance

| Clause | Assessment |
|---|---|
| Principle 1 (content is data) | Unaffected, and *reinforced* by D10.4: the greeting/card/module text that reads badly under a permanent stay is property data the owner edits, not code this feature changes. |
| Principle 2, 5 (service/tokens) | No frontend change. Untouched. |
| Principle 3 (nothing guest-sensitive logged) | T-14 asserts on response bodies only; `displayName` never reaches a log. The removed code's class-name-only logging leaves with it. ✅ |
| Principle 4 — room scoping | Untouched. Guest and pairing paths are not modified at all. ✅ |
| Principle 4 — runs without internet | **Strengthened.** The hourly manifest `GET` was the one outbound call the box made on its own; after this it makes none. ✅ |
| Principle 4 — untrusted LAN | Unaffected on the network surface, **improved** on the host surface: a root-run script able to replace the running image is no longer installable from this repository. ✅ |
| Principle 4 — **"Instances are patched through an outbound, signed update channel"** (v1.8.1) | ✅ **Resolved at the source.** Round 1 found this contradicted. The owner amended it on 2026-12-22 (**v1.11.0**): the clause keeps its decision and reasoning and gains a dated *dormancy* parenthetical naming `attic/update-channel/RESTORE.md` and the hand-patching reality. The plan now complies with the clause as it reads. |
| Principle 4 — survival invariant | **Strengthened.** Nothing we operate (the manifest server) is referenced by the shipped build any more. ✅ |
| Principle 4 — remote access optional | Unaffected (Part C was deliberately not gated behind Part D). ✅ |
| Principle 6 (tests accompany code) | Part A removes behaviour and its tests together; Part C adds behaviour-proving tests for behaviour that already existed (T-14). The *net* test count falls by 13 classes, which is correct: the behaviour they covered is gone. ✅ |
| Principle 7 (traceability) | Every task carries a `REQ-ID`. ✅ |
| Backend constraints — five architecture guards green | T-09, T-11, T-21. `FeaturePackages.names()`'s `>= 10` floor still holds (13 feature packages → 12). `ScheduledJobInventoryTest`'s two non-vacuity floors still hold unchanged (102 → 88 sources vs. floor 60; 3 jobs vs. floor 2). ✅ |
| Backend constraints — BCE / boundary rules | A whole feature package leaves; no remaining package's layout changes. ✅ |
| Contract-first | T-05 changes the contract first, regenerates both sides, and the commit carries contract + code + client together (`backend/CLAUDE.md`). ✅ |
| Flyway only, no Hibernate schema generation | T-07/T-12. Renumbering is valid only against a fresh database — stated as Assumption A1, verified by T-12, and the one-way nature is written into `RESTORE.md` (D4). ✅ |
| Approved dependencies / no manifest edits | No `pom.xml` or `package.json` change. `quarkus-scheduler` stays approved **and still used** (three jobs), so v1.7.0 needs no revisit. ✅ |
| Threshold-in-`%dev` clause (v1.10.0, unchanged by v1.11.0) | No threshold is introduced or removed. The removed `gxp.update.check-jitter-seconds` had a `%test` override, which is the same pattern and leaves with the feature. ✅ |
| Kiosk cache clauses (v1.9.0) | Untouched — no guest payload field changes. ✅ |
| Nothing scrolls / viewport / styling | No UI change. ✅ |
| Security is a review category | Assessed: the LAN exposure model **shrinks** (four admin endpoints and one volume fewer, zero outbound calls). One regression was identified and raised rather than absorbed; the owner **accepted it knowingly** (G3 → D7(b)) and it is recorded in `RESTORE.md`. An accepted, documented regression is compliant; an unmentioned one would not have been. ✅ |
| Branch discipline | `refactor/remove-update-channel`. ✅ |
| Decisions Requiring Your Approval | Five items were held and **none was decided by an agent**. All five are now answered by the owner; the two that required *verbatim* text (the constitution amendment, the nested `CLAUDE.md` bullet) were written only after approval, character for character. ✅ |

## Decisions applied (round 1's G1–G5)

All five answered by the owner **2026-12-22**. Listed with what each one
actually did to the plan, because three confirmed it and two changed it.

### G1 — the constitution clause ✅ **resolved, was the blocking gap**

- **Was:** `docs/constitution.md` v1.10.0, principle 4's fourth consequence,
  rewritten in v1.8.1 *from a statement of fact into a decision*: *"**Instances
  are patched through an outbound, signed update channel**; the
  dependency-minimisation posture stays regardless"*. False of the shipped
  build after this work, and read by the `04_analyze` gate of every future
  feature.
- **Answer:** **Design §D8(a)** — amend with a dated dormancy clause.
- **Applied:** `docs/constitution.md` is **v1.11.0**, *Last amended
  2026-12-22*, with the approved amendment-log entry at the head of the log and
  the approved parenthetical appended to that bullet. Written **verbatim**; the
  v1.8.1/v1.8.2/v1.8.3 entries untouched (they are history).
- **Consequence for later phases:** `06_review` runs against **v1.11.0**, and
  future features planning against principle 4 will read "dormant … restore per
  `attic/update-channel/RESTORE.md`" instead of a mechanism that does not ship.

### G2 — `backend/CLAUDE.md` ✅ **resolved, adopted verbatim**

The "non-Java pieces" bullet's two examples (`backend/updater/`,
`tools/update/`) both leave. Design §D8b's replacement was **adopted verbatim**
and **is written**: the convention it states is unchanged (host scripts in
`backend/<area>/`, release tooling in `tools/<area>/`, `set -euo pipefail`,
`LC_ALL=C`, no `eval`, regex-validated arguments), with the worked example
redirected to the attic. **T-17 therefore no longer edits `backend/CLAUDE.md`**
— `dev` verifies and moves on.

### G3 — the lost private-key guard ✅ **resolved (b): accept the loss**

- **Answer:** **(b)** — against my recommendation of (a). No reduced guard is
  carried into `de.gxp.security`.
- **Changed the plan:** T-09 loses its conditional "add the guard" step and
  gains an explicit **"add no new test file"**; REQ-1009's acceptance no longer
  mentions one.
- **What carries the risk instead, and it must actually be written:**
  `RESTORE.md` gains a **"Known regression while dormant"** section stating
  that the repository no longer tests that a PEM private key has not been
  committed, that `.gitignore`'s `*signing-private-key*` rule (retargeted at
  the attic by T-04) is the only control, that **restoring the attic restores
  the test**, and that `instance-identity-and-certs` should re-raise it when it
  puts Ed25519 key material near `src/main/resources` again.
- **Gate position:** an *accepted and documented* regression is compliant with
  "security is a review category". What would not be compliant is losing the
  guard silently — which is why this stays visible in `RESTORE.md`, the PRD's
  risk table (R6) and the handoff rather than only in this gate.

### G4 — the permanent stay's `displayName` ✅ **resolved: `"Niclas & Lisa"`**

- **Answer:** the literal **`"Niclas & Lisa"`**, one value for every room, and
  **the greeting template is not touched**.
- **Changed the plan, and corrected a wrong premise.** Design §D10.4 reasoned
  from the `%dev` seed's *"Willkommen im Airbnb von {stay.displayName}!"* that
  the value is read as the **guest's** name, and therefore recommended the
  room's own name and warned against `"Dauergast"`. In the owner's configured
  property content that headline reads the **host's** name, so the possessive
  sentence is intended. The recommendation is **withdrawn as advice and kept as
  the record of what was reasoned** (Design §D10.4's resolution note) rather
  than deleted — the reasoning was sound from the evidence available and the
  evidence was the wrong corpus (`%dev` seed, not a property).
- **Removed from the plan:** T-15's template-edit step, and every instruction
  to change property content or the `%dev` seed. T-15 now delivers the literal
  plus the convention documentation and touches **only** `backend/README.md`.
  The `{stay.checkOut|…}` far-future rendering stays documented as a
  *consequence note*, explicitly not an instruction — it is property data
  (principle 1) and the owner's to keep or change.
- **Added to the plan:** T-14 uses the same literal, so the test and the
  documented convention cannot drift apart.

### G5 — an upper bound on `checkOut` ✅ **resolved (b): no bound**

- **Answer:** **(b) no bound** — as recommended. No `StayDto` change, no new
  named 400, no `StayControl.validate` change.
- **Confirms rather than changes the plan**, with one obligation made
  load-bearing: the `Instant.MAX` / `toEpochMilli()` cliff of Design §D10.2 —
  which would 500 every `GET /api/guest/content` for that room permanently,
  with nothing validating the write — is documented in **two** places, T-14's
  test javadoc and T-15's README section. The owner declined a code-level
  guard *on the basis that the bound is written down*, so neither may be
  dropped or thinned; the gate records that explicitly so a later reviewer sees
  the trade rather than an undefended gap.
- **Closes REQ-1016 empty:** this was its one candidate item, so **Part C
  ships no change to Stay's code, contract or schema.** The standing rule is
  unaffected — anything new `dev` finds still stops `dev`.

## Gaps

**None.** Round 1's single blocking gap (G1) is discharged at its source, and
G2–G5 are answered. Every check below holds:

- **Coverage** — all 20 `REQ-ID`s map to ≥ 1 task. ✅
- **No orphans** — T-01…T-21 all carry a `REQ-ID`; T-00 traces to REQ-1019 +
  REQ-1016. ✅
- **Design fidelity** — the Design decides *how* for every requirement, with no
  PRD contradiction. The three post-decision edits (T-09, T-14, T-15) were
  applied to PRD **and** Design **and** TODO together, so the three artifacts
  still agree. ✅
- **Constitution compliance** — against **v1.11.0**, every row above. ✅
- **No unresolved markers** — zero `[NEEDS CLARIFICATION]` markers remain in
  `01-prd.md`, `02-design.md` or `03-todo.md`. The PRD's record of the
  original four questions is deliberately **paraphrased, not quoted**: the
  literal marker string is what this gate scans for, so reproducing it would
  re-fail the gate on its own archive. ✅

## Notes recorded, not gaps

These were found during analysis, do **not** block, and are deliberately not
fixed here.

| # | Note |
|---|---|
| **N1** | **`api/openapi.yaml`'s `AuditEntryDto.action`/`.entity` descriptions never listed the update values** (`update-apply`, `update-check`, entity `update`/`update-settings`) — the contract documentation was never updated when `update-channel` shipped. Removal therefore needs no edit there. The pre-existing gap is recorded; fixing it would be an unrelated contract change (Design F3). |
| **N2** | **`instance-identity-and-certs` is planned against `V10`** (`docs/handoff.md`: *"Migration `V10` is contested"*). The renumbering gives `V10` to `info_module_content`, so that deferred feature's migration number must move again when it is built. Its documents are **not** edited here — doing so would be re-planning a deferred feature inside a decommission pass (Design R7). |
| **N3** | **The attic will not compile as-is after a few months** of unrelated change. Stated in `RESTORE.md`'s first paragraph rather than hidden (Design D1's cost). It is the accepted price of the only option that keeps the build clean *and* the code findable. |
| **N4** | **`packages/api-client/.openapi-generator/openapi.yaml-null.sha256`** is `.gitignore`d yet shows as modified in the working tree (pre-existing drift). The build may rewrite it; `dev` reports what happened and does not "fix" it in either direction (REQ-1020, Design F8). The tracked `openapi.yaml-generate-ts-client.sha256` **must** change — the contract changed. |
| **N5** | **No `pom.xml` change is needed.** `quarkus-scheduler` keeps three jobs, the OpenAPI generator configuration is unchanged, and the update channel never added a dependency (REQ-726's "no `pom.xml` change" posture is what makes the removal cheap). |
| **N6** | **Nothing under `frontend/src/**` references the update API** — verified by grep across `*.ts`, `*.html`, `*.mjs`, `*.json`. The frontend is affected only by regeneration, so `ng build` green is a formality rather than a risk. |

## Result

**PASS** (round 2, 2026-12-22) — coverage complete, no orphans, design fidelity
holds, no unresolved markers, and compliance verified against
`docs/constitution.md` **v1.11.0**.

**Next phase: `05_implement`** (`dev`), starting at **T-01**. T-00 and T-19 are
already applied — `docs/constitution.md` and `backend/CLAUDE.md` carry the
owner-approved text and **must not be rewritten**.

Four things `dev` should carry into implementation:

1. **T-05…T-10 are one compile unit.** The build is red between them by
   construction (contract, code and pinned literals cannot move in separate
   green steps); they are committed together, and **T-11 is the first green
   assertion**.
2. **T-09 adds no new test file** (D7(b)) — it records the private-key
   regression in `RESTORE.md` instead.
3. **T-15 touches only `backend/README.md`** (D10a) — no template, property
   content or `%dev` seed edit, and the `displayName` literal is
   `"Niclas & Lisa"`.
4. **The two documentation obligations are load-bearing, not nice-to-have:**
   the `Instant.MAX` bound (D10b's entire mitigation, T-14 javadoc + T-15) and
   the "Known regression while dormant" section (D7(b)'s entire mitigation,
   T-09 → `RESTORE.md`). A review that finds either missing should treat it as
   a defect against REQ-1015 / REQ-1009, not a doc nit.

**A reminder this gate owes the reader:** a ✅ in the coverage table means a
task exists, not that the requirement is met. This feature's riskiest
requirements — REQ-1004 (renumbering) and REQ-1003 (nothing left behind) — are
exactly the kind that pass review on inspection and fail on a real database or
a stale generated file, which is why T-12 (`down -v` against real Postgres) and
T-21 (the repo-wide grep) exist as separate, reported steps rather than as
claims.

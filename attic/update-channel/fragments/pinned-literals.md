# Pinned literals and floors lowered by `remove-update-channel` (2026-12-22)

Each test below is a Design-decision-pinned literal (not a build artifact),
so this fragment records the exact before/after rather than reconstructing
it from a diff. Every one of these tests must have its javadoc sentence
naming `remove-update-channel` as the reason — see the live file for the
exact wording; this is the ledger, not the authoritative copy.

## `backend/app/src/test/java/de/gxp/audit/AuditCoverageTest.java`

- `EXPLICIT_ENTRIES`: was `Map.of("de/gxp/auth/control/AuthControl.java",
  List.of("login"), "de/gxp/update/control/UpdateControl.java",
  List.of("checkNow"))` → now a one-entry map (the `AuthControl` row only).
- `assertEquals(28, audited.size(), …)` → `assertEquals(25, …)`. The three
  methods that left: `UpdateControl#updateSettings`, `#applyNow` (both
  `@Transactional`, audited normally) and `#checkNow` (the `EXPLICIT_ENTRIES`
  row above).
- The `removeRowsWrittenHere()` comment referencing the catalogue opt-out
  rows still said `V10` — relabelled `V8` as part of the Flyway renumbering
  (T-07), not a literal-floor change, but adjacent in the same file.

To restore: re-add the `UpdateControl` row to `EXPLICIT_ENTRIES`, restore
`assertEquals(28, …)`.

## `backend/app/src/test/java/de/gxp/security/ContractSecuredOperationsDeniedTest.java`

- Total operations floor: `57` → `53`.
- Secured operations floor: `51` → `47`.
- Four pinned operation ids removed from the `assertTrue(operationIds
  .contains(pinned), …)` loop: `getUpdateStatus`, `updateUpdateSettings`,
  `applyUpdateNow`, `checkForUpdateNow`.
- Javadoc paragraph above `theDerivationCoversTheWholeSecuredSurface()`
  gained one sentence naming `remove-update-channel T-09 (2026-12-22)` and
  the new 53/47 totals, following the same style as every prior entry in
  that paragraph's history.

To restore: raise both floors back by 4 (to whatever they are *then* plus
4 — these floors only ever move forward from today, so do not literally
restore `57`/`51` if something else has raised them since), and re-add the
four operation ids to the pinned list.

## `backend/app/src/test/java/de/gxp/architecture/ScheduledJobInventoryTest.java`

- `PINNED_INVENTORY`: lost its two `UpdateScheduler` entries (the hourly
  check at minute 17, the 15-minute reconcile), leaving exactly the three
  `02:00` entries.
- Javadoc paragraph rewritten from "Five jobs: three daily at 02:00 and,
  since update-channel T-12, …" to "Three jobs, all daily at 02:00",
  naming `remove-update-channel` as the reason the other two left.
- `MAIN_SOURCE_FLOOR` (`60`) and `INVENTORY_FLOOR` (`2`) were **not**
  touched — both still hold against the new counts (88 sources, 3 jobs).

To restore: re-add the two `UpdateScheduler` entries to `PINNED_INVENTORY`
and restore the five-job javadoc paragraph.

## No new test file (owner decision D7(b), G3)

`SigningKeyResourceTest` — the repository's only "no committed PEM private
key" guard — moved to the attic with the rest of `de.gxp.update`'s test
sources (see "Files moved" above) with **no replacement** written into
`de.gxp.security`. This is not a lowered literal; it is a removed guard,
recorded separately under "Known regression while dormant" below.

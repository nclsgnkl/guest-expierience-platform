Target file: docs/system-context.md
Original location: the section header "Added by `docs/features/update-channel/`
(2026-08-26) — the box updates itself from a signed manifest (constitution
v1.8.0; `backend/README.md` → "Updates"):" and the five-row component table
immediately below it, between the Home-screen "Still designed but not
implemented" paragraph and the "Decided 2026-08-26, not yet built —
`docs/features/instance-identity-and-certs/`" section.

Byte-faithful removed text:

Added by `docs/features/update-channel/` (2026-08-26) — the box updates
itself from a signed manifest (constitution v1.8.0; `backend/README.md` →
"Updates"):

| Component | Location | Responsibility |
|---|---|---|
| Update contract | `api/openapi.yaml` (tag `manager-updates`) | `GET /api/manager/updates` (settings, last check outcome, available version, the updater's last state), `PUT …/settings` (`autoUpdateEnabled`, `applyAt HH:mm`), `POST …/apply` (202, or 409 with nothing available), `POST …/check` — all `admin`, all audited (`update`/`update-settings`, `update-apply`, `update-check`). Guest and pairing paths untouched |
| `de.gxp.update` | `.../de/gxp/update/` | `UpdateControl` (the hourly check sequence: `https://` only, 64 KiB cap, verify **before** parse, `SemanticVersion` D6 compare, ≤ running version = no update; the reconcile algorithm that writes/moves/removes `desired-update.json`; manual apply/check), package-private `ManifestClient` (JDK `HttpClient`, `User-Agent: gxp-update/1`, no identity, class-name-only logging), `ManifestVerifier` (JDK `Signature("Ed25519")` against the **trust set** `update/signing-public-keys.pem` in the image — two keys, any verifies; a verified newer manifest's `trustedKeys` line rotates the set, persisted in V9 `trusted_keys`/`trusted_keys_version`), `ManifestParser`, `ExchangeFiles` (hand-built fixed-layout writer/reader, temp + rename, 64 KiB read cap), `UpdateStateStore` (`@Transactional`, instants truncated to seconds), entity `UpdateChannel` (V8, single row: settings, last check, the raw verified manifest bytes, the manual request) |
| `backend/updater/` | host, not a container | `gxp-updater.sh` (root, `flock`, snapshots the hostile request file once, OpenSSL re-verifies — **the trust root** —, `pg_dump`, pull by registry digest, `.env` `GXP_IMAGE=` swap, one restart, ready + Flyway health, rollback ladder image → image + restore → `rollback-failed`), `gxp-updater.service`/`.timer` (every 5 min; `ProtectSystem=full`, `ProtectHome`, `PrivateTmp`, `PrivateDevices`, `ProtectKernelTunables/Modules`, `ProtectControlGroups`, `NoNewPrivileges`, `RestrictSUIDSGID`, `LockPersonality`, `RestrictRealtime`, `SystemCallArchitectures=native`, `TimeoutStartSec=3h`, above the sum of the script's own per-step `timeout` bounds — all executed once on the dev box), `install.sh` (installs the **key set** `/etc/gxp/update-signing-public-keys.pem`, refuses a changed set without `--replace-key` and a single-key resource; `--current-version` seeds the shadow so the downgrade guard is armed from day one; `--uninstall`), `updater.conf.example`. Its **own memory** is `/var/lib/gxp-updater/state.json` (root 0600 — replay guard + downgrade refusal + the rotated trust set); `state.json` in the volume is a mirror for the app, written by `rename(2)` from the volume's root-owned parent — root never opens a path inside the app-owned directory for writing. Rung 2 of the rollback wipes `public` before the restore. Tests: `test/parse.sh` (shared fixtures with `ExchangeFilesTest`), `test/smoke-apply.sh` (incl. seed, downgrade refusal, rotation), `test/rehearse-rollback.sh A|B`, `test/rehearse-registry.sh` (scenario C: the production digest-pull branch against a local `registry:2`) against a throwaway compose project |
| `tools/update/` | repo root | `gen-signing-key.sh [dir] [suffix]` (Ed25519 pairs outside any git tree, `$HOME/.gxp/keys`; key 1 and key 2), `sign-manifest.sh` (fixed-layout manifest + detached raw signature, self-verified; `--sha256` = the registry manifest digest from `docker buildx imagetools inspect … '{{println .Manifest.Digest}}'`; `--trusted-keys <pem>` writes a rotation) |
| Volume `gxp-updates` | `backend/compose.yaml` → `/updates` in `app` (`185:root`, 0700) | The app ↔ updater exchange: `desired-update.json` (app → updater, hostile to the updater) and `state.json` (updater → app, mirror). No secrets, not part of the backup |
| `UpdateScheduler` | `.../de/gxp/infrastructure/scheduler/` | The two `@Scheduled` triggers (hourly check at minute 17, reconcile every 15 min) — see "Scheduled housekeeping" |

Also removed from "Scheduled housekeeping" (Cross-Cutting Concerns): the
"Five jobs today" framing and the two `UpdateScheduler` sentences (hourly
check at minute 17 with jitter, 15-minute reconcile) — replaced with "Three
jobs" plus a dormancy sentence. Also removed from "Update channel" (the
cross-cutting bullet immediately below "Scheduled housekeeping"): the whole
original bullet describing the live mechanism (outbound call shape,
double verification, apply window, key custody) — replaced with a dormancy
bullet naming `attic/update-channel/RESTORE.md`.

To restore: paste the header sentence and the six-row table back between the
Home-screen paragraph and the `instance-identity-and-certs` section; restore
"Five jobs" and the two `UpdateScheduler` sentences in "Scheduled
housekeeping"; restore the original "Update channel" bullet's mechanism
description (or write a fresh one if the restored mechanism differs).

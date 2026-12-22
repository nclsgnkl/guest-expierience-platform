Target file: backend/README.md
Original location: lines 540-EOF (841) — the whole "## Updates (`update-channel`)" section, the last section in the file. Capture taken immediately before remove-update-channel (2026-12-22) removed it.

Byte-faithful removed text:

## Updates (`update-channel`)

One property, one box, no central patching — so the box updates **itself**,
outbound only, from a signed manifest. Two halves (constitution v1.8.0;
`docs/features/update-channel/`):

- **The app** (`de.gxp.update`) polls `GET <base-url>/manifest/<channel>.json`
  and `.json.sig` hourly (minute 17 + up to 10 min jitter), verifies the
  Ed25519 signature against the **trust set compiled into the image**
  (`src/main/resources/update/signing-public-keys.pem` — two keys, see
  "Keys"), records an available version, and — if automatic updates are on —
  writes a request file into the `gxp-updates` volume for the night's apply
  window. It never touches Docker.
- **The updater** (`backend/updater/`) is a root bash script on a systemd
  timer (every 5 min). It verifies the same signature **again** with OpenSSL
  (it is the trust root — the app's file is hostile input), dumps the
  database, pulls the image **by registry digest**, swaps it with exactly one
  restart, checks health, and rolls back on failure.

Nothing ever connects to the box; the request carries no identity
(`User-Agent: gxp-update/1`, nothing else), `https://` only, no new
dependency on either side (JDK `Signature`/`HttpClient`; host `docker`,
`openssl`, `systemd`).

### Environment (compose `.env`)

| Variable | Meaning | Default |
|---|---|---|
| `GXP_UPDATE_BASE_URL` | Manifest server, `https://…`; **unset = channel off** (status reports `not-configured`) | unset |
| `GXP_UPDATE_CHANNEL` | Manifest name `^[a-z0-9-]{1,32}$` | `stable` |
| `GXP_IMAGE` | The running app image. **Written by the updater** — do not hand-edit while the timer is enabled | `gxp-backend:1.0.0-SNAPSHOT` |

### Keys and signing a release (`tools/update/`)

Every box trusts a **set of two keys** (architect review A-1, 2026-08-26):
**key 1 (active)** signs releases; **key 2 (dormant)** exists only so that
losing or leaking key 1 is survivable without visiting every building. A
signature by *any* key of the set is accepted by both verifiers. The private
halves live on the release signer's machine, never in a repository (D17):

```bash
tools/update/gen-signing-key.sh          # → $HOME/.gxp/keys/signing-{private,public}-key.pem   (key 1)
tools/update/gen-signing-key.sh ~/.gxp/keys 2   # → …/signing-{private,public}-key-2.pem          (key 2)
cat ~/.gxp/keys/signing-public-key.pem ~/.gxp/keys/signing-public-key-2.pem \
    > backend/app/src/main/resources/update/signing-public-keys.pem   # the ONLY copy in the repo: public halves, key 1 first
```

Shipped set (SHA-256 of the DER public keys — `install.sh` prints them):

| | Fingerprint | Role |
|---|---|---|
| key 1 | `256caa773eb8ce34e86e8056b389c6e801ea250248da564a8a80abfdb27f31ff` | active — signs every release |
| key 2 | `09009e53be5fb4807c890e46c91d070b966dc57957a3372f9d78fa36bd79853b` | dormant — never used until a rotation |

The build refuses a resource with fewer than two distinct keys, or one that
is a test key (`SigningKeyResourceTest`); `install.sh` refuses a single-key
resource too.

**Rotation** happens through the channel itself: a release whose manifest
carries a `trustedKeys` line (`sign-manifest.sh --trusted-keys <pem>` —
the PEM of the *new* set, which must include the key signing that very
manifest) replaces the set on every box that verifies it. Both sides
persist the rotated set with the version that introduced it (app:
`update_channel.trusted_keys`; updater: the shadow state) and only ever
accept a set from a **newer** version, so a replayed older manifest cannot
re-admit a retired key. The persisted set beats the image's whenever its
version is newer than the running one — a rolled-back older image does not
re-trust a retired key — and yields to the image's set otherwise (a
hand-installed newer release carries its own).

**Who may sign a rotation (review 06 #3, owner decision 2026-08-26):** a
set that only **adds** keys may be signed by any key of the current set; a
set that **removes** a key must be signed by a **dormant** key of the
current set — key 2 (or any later key), never key 1, the active one (both
verifiers refuse it as `malformed`, nothing rotates, nothing is offered).
The reasoning: key 1 is the daily-use key and the one a thief gets; with
this rule a thief of key 1 can add keys but can never retire key 2, which
lives offline (D-2) precisely to survive that theft — so the "stolen" playbook
below always works. Order in the set is meaning: the first key is the active
one. Playbooks:

- **Key 1 lost:** sign the next release with key 2 (`sign-manifest.sh
  ~/.gxp/keys/signing-private-key-2.pem …`). Nothing on any box changes.
  Generate key 3 and ship `{key 2, key 3}` with `--trusted-keys` in that
  release's resource so a dormant key exists again.
- **Key 1 stolen:** generate key 3, build the release with
  `signing-public-keys.pem` = `{key 2, key 3}`, sign it with key 2 and
  `--trusted-keys backend/app/src/main/resources/update/signing-public-keys.pem`.
  Every box that sees that manifest refuses key 1 from then on. The thief
  cannot pre-empt this: a removal signed by key 1 is refused, so the worst
  a thief can do is publish a high version number that only *adds* keys —
  key 2's removal of key 1 still verifies on every box, provided its
  version is higher still (the version-monotonic set rule).
- **A box that must forget a rotation** (never routine): `install.sh
  --replace-key` reinstalls the resource's set and clears the shadow's
  rotated set; the app's persisted set is cleared with
  `UPDATE update_channel SET trusted_keys = NULL, trusted_keys_version = NULL`.

> **Open operator task — key custody (decision D-2, deferred by the owner
> on 2026-08-26 until the first customer).** Before the first production
> box leaves the door: (a) encrypt both private PEMs with a passphrase
> (`openssl pkey -in signing-private-key.pem -aes256 -out …` — `sign-manifest.sh`
> will prompt); (b) one **offline** backup of key 1 (encrypted USB or paper,
> not cloud); (c) key 2's private half on a **different** medium than the
> signing laptop, never used until a rotation; (d) both fingerprints above
> recorded where the operator keeps them. Until then both private keys are
> plaintext files on this one machine — a stolen disk is the fleet.

Per release — the `sha256` is the **registry manifest digest**, **not** the
local image ID. The one command to read it (index digest for a multi-arch
push, manifest digest for a single-arch one — always "what the tag resolves
to"; the fleet is arm64-only today, so push a **single-platform** image until
an amd64 box exists):

```bash
docker push ghcr.io/example/gxp-backend:1.0.1
docker buildx imagetools inspect ghcr.io/example/gxp-backend:1.0.1 --format '{{println .Manifest.Digest}}'
#   (the println is load-bearing: a bare '{{.Manifest.Digest}}' makes buildx 0.29 print its default table)
tools/update/sign-manifest.sh ~/.gxp/keys/signing-private-key.pem out/ \
    --channel stable --version 1.0.1 --artifact-ref ghcr.io/example/gxp-backend:1.0.1 \
    --sha256 <digest without sha256:> --published-at 2026-09-01T10:00:00Z \
    [--minimum-from-version 1.0.0] [--trusted-keys backend/app/src/main/resources/update/signing-public-keys.pem]
# upload out/stable.json and out/stable.json.sig to <base-url>/manifest/
```

The manifest is a fixed 8–10-line JSON layout (`docs/features/update-channel/02-design.md`
§2; optional lines `minimumFromVersion`, `trustedKeys`); the `.sig` is
base64 of the raw 64-byte signature over the exact file bytes. The tool
validates every field, signs, and verifies its own output before exiting 0.

**Release policy — TLS trust roots (review A-8).** The app trusts the image
JDK's CA bundle (UBI's, refreshed only by rebuilding) and the updater's
`docker pull` trusts the host's. So: (1) every release is rebuilt from the
**latest** `ubi9/openjdk-21-runtime` tag (the bundle refresh comes free);
(2) the update host and the registry must chain to **ISRG Root X1** (or
another root present in every deployed image and host) — changing the CA is
a *release* decision, never an ops one; (3) the host install requires
`unattended-upgrades` (security pocket) so the host bundle and Docker keep
moving. No custom truststore, no pinning.

### Installing the updater on the box

```bash
sudo backend/updater/install.sh --current-version 1.0.0   # script, units, conf (only if absent), the key SET; seeds the shadow; enables the timer
sudo nano /etc/gxp/updater.conf            # GXP_COMPOSE_DIR (default /opt/gxp/backend), backup dir, timeouts
systemctl list-timers gxp-updater.timer
journalctl -t gxp-updater                  # every run logs fixed strings + the outcome code, never file contents
sudo backend/updater/install.sh --uninstall   # timer, units, script, key set, conf, shadow removed; dumps kept
```

`--current-version` is the version running on the box at install time: it
seeds the updater's own state so the host-side **downgrade refusal is armed
from day one** (review A-9), not from the first applied update. The
deployment directory must **not** be under `/home` or `/root` — the unit
runs with `ProtectHome=yes` (`install.sh` refuses). **`GXP_COMPOSE_DIR/.env`
must hold every variable `compose.yaml` requires** (`GXP_DB_PASSWORD`,
`GXP_TLS_HOST`; the optional `GXP_UPDATE_*` too, if used): the updater reads
the unit through `docker compose config` as root under systemd with no other
environment, so a value that only ever lived on a shell's command line is
invisible to it. `install.sh` runs that same `compose config` with an empty
environment and refuses when it fails; should a box get there anyway (a
variable removed later), every run ends in a configuration error that the
manager sees as `updater.outcome = config-failed` with `message =
compose-config` (nothing is touched, the request stays pending, `journalctl
-t gxp-updater` has the line). The updater itself is
**not** updated through the channel: a new `gxp-updater.sh`, unit or key
set reaches a box by re-running `install.sh` on it (recorded as the next
feature — refreshing the updater from the verified image).

What a run does (`gxp-updater.sh`, all input regex-validated before it
reaches a command line): `flock` → snapshot `desired-update.json` (symlink,
non-regular or > 64 KiB → `malformed`) → replay guard (`requestedAt` must be
newer than the last handled request) → apply window (`[applyNotBefore,
+2 h)`) → OpenSSL verify → parse the **verified** manifest only → downgrade
check → state `in-progress` → `pg_dump --format=custom` into
`/var/lib/gxp/backups` (keep 5) → `docker pull <ref>@sha256:<digest>` (no
seam: the production branch is rehearsed by `test/rehearse-registry.sh`) →
`GXP_IMAGE=<ref>@sha256:<digest>` in `.env` → `compose up app` → health.
**Health** = `/api/system/ready` 200 **and** the newest
`flyway_schema_history` row `success` **and** the container not restarting,
within 180 s, then a 30 s hold and the same check again.

**Every step is bounded, and the unit's `TimeoutStartSec` sits above their
sum** (review 06 #1): `docker pull` by `GXP_PULL_TIMEOUT` (1800 s →
`pull-failed`, nothing swapped), `pg_dump` by `GXP_DUMP_TIMEOUT` (600 s →
`backup-failed`), `pg_restore` by `GXP_RESTORE_TIMEOUT` (600 s → the rung's
health decides), every `compose` command by 300 s and every in-container
probe by 30 s. The sum at the defaults is ≈ 118 min; the unit allows 3 h
(the arithmetic is in `gxp-updater.service`). That order matters: a run
killed by systemd mid-ladder would leave the box on the unhealthy image
with the request marked handled, so the unit's deadline must never be the
one that fires. Raising a `GXP_*_TIMEOUT` means re-checking that sum.

### What a rollback looks like

The ladder (D15): the new image fails health →
1. `.env` back to the previous image, `compose up app` (restart #2), health
   → **`rolled-back`** (the database was compatible; manager edits kept).
2. Still unhealthy (typically a failed migration the old image refuses too)
   → stop app, `pg_restore --list` the dump (unreadable → no wipe, plain
   `--clean` restore), `DROP SCHEMA public CASCADE; CREATE SCHEMA public`,
   `pg_restore` the pre-update dump, up (restart #3), health →
   **`rolled-back-with-restore`**. The wipe removes objects a *succeeded*
   migration created after the dump (they are not in it — review A-6), so a
   fixed release can be re-attempted. Manager edits made between the dump
   (seconds before the swap) and the restore are lost.
3. Still unhealthy → **`rollback-failed`**, the old image left as is.

Every outcome ends up in `GET /api/manager/updates` under `updater`
(`outcome`, `message` = `health-timeout` / `flyway-failed` /
`container-restarting` / `restore-failed` / `compose-config`, `attemptedVersion`,
`currentImage`, `previousImage`, `backupFile`). A refused migration usually
reads **`health-timeout`**: PostgreSQL rolls a failed versioned migration
back together with its own history row, so the app just never becomes
ready; `flyway-failed` is the explicit message for the rarer case where a
`success = f` row survives (a non-transactional migration or a manual
repair — rehearsal B plants one). A failed version is **not**
retried automatically; a manager's `POST /api/manager/updates/apply` (or the
next release) is the retry.

### Recovering from `rollback-failed`

The app is down or unhealthy on the old image; the database is whatever the
last step left. On the box, as root:

```bash
journalctl -t gxp-updater -n 50                       # which rung failed; `pg_restore exit=N` is logged
cat /var/lib/gxp-updater/state.json                   # backupFile, previousImage, attemptedVersion
cd /opt/gxp/backend && docker compose logs --tail 100 app db
docker compose stop app
docker compose exec -T db psql -U gxp -d gxp -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public; ALTER SCHEMA public OWNER TO gxp;'
docker compose exec -T db pg_restore -U gxp -d gxp < /var/lib/gxp/backups/<backupFile>   # what rung 2 does
grep GXP_IMAGE .env                                   # must name the previous image; fix by hand if not
docker compose up -d app && curl -k https://localhost/api/system/ready
```

The updater does nothing further for that request (hold rule); a manager's
apply-now or a new release starts the next attempt.

### Manual apply (without the timer)

```bash
# from the manager API: POST /api/manager/updates/apply → 202 and applyNotBefore = now
sudo systemctl start gxp-updater.service     # or wait ≤ 5 min for the timer
# without the app at all: write the same GXP_IMAGE=<ref>@sha256:<digest> into .env, `docker compose up -d app`,
# after a manual `pg_dump` — that is exactly what the script does, minus the health check and rollback
```

### The shadow state

The updater's memory is **its own** file `/var/lib/gxp-updater/state.json`
(root, 0600, `GXP_STATE_FILE`): the replay guard and the downgrade refusal
read only it. `state.json` in the `gxp-updates` volume is a **mirror** for
the app (14 lines, 0644); deleting or replacing the mirror changes nothing
the updater does. The shadow carries three extra lines: `currentImageId` —
the local image ID after the last applied update, recorded for diagnosis,
never compared (its meaning depends on the Docker image store) — and
`trustedKeys`/`trustedKeysVersion`, the rotated trust set (see "Keys").
Root **never opens a path inside the app-owned volume for writing**: the
mirror is built in the volume's root-owned parent directory (same
filesystem) and `rename(2)`d into place (review A-3); the only read there is
the snapshot of the request file (symlink, non-regular, > 64 KiB refused).

### Rehearsals (developer box, throwaway compose project)

```bash
bash backend/updater/test/parse.sh                 # readers + write_state + symlink/size guards, no Docker
sudo -E backend/updater/test/smoke-apply.sh        # happy path incl. replay guard and the deleted mirror
sudo -E backend/updater/test/rehearse-rollback.sh all   # A: image never ready; B: failed migration → schema wipe + restore
sudo -E backend/updater/test/rehearse-registry.sh       # C: the PRODUCTION pull path against a local registry:2, offline fallback
sudo -E backend/updater/test/rehearse-systemd.sh        # install.sh + the hardened unit under systemd (refuses if a real install exists), uninstall
```

They use project `gxp-rehearsal` in a throwaway directory (`/tmp`, or `/opt`
for the systemd one), never `gxp`, and clean up. Smoke
and rollback use local tags without a registry digest, so they run the
updater's **rehearsal-only** local-image path (`GXP_REHEARSAL_LOCAL_IMAGE=1`,
refused under systemd together with the other test seams); scenario C runs
the real `docker pull ref@sha256:…` branch with no seam (`registry:2` is a
dev-box test image, not a product dependency). The "exactly one restart"
counter is a live `docker events` stream captured for the whole rehearsal
(`--since/--until` replays a bounded ring the health probes overflow —
review 06 #5); each `start` is annotated at once with the container's
`RestartCount`, and only starts at count 0 are counted — a Docker
`restart: unless-stopped` policy restart (rehearsal B's crash loop) carries
≥ 1, every start through the start API (a fresh container, `compose up`
after `compose stop`) resets it to 0. Where a clean apply is claimed the
running container's `RestartCount` is asserted 0 too. Run them after every change
to `backend/updater/**`. `rehearse-systemd.sh` runs the real `install.sh`
and the unit with every hardening line under systemd (a throwaway project
under `/opt`, since `ProtectHome`/`PrivateTmp` hide `/home` and `/tmp`), then
`install.sh --uninstall`; it refuses to run on a box with a real install —
see the feature handoff for the journal.

**Clock:** the apply window and the replay guard compare instants — a box
without NTP whose clock is hours off applies at the wrong hour, never
unsafely (a request is handled at most once either way).

**Backup story:** `pre-update-<version>-<ts>.dump` files in
`/var/lib/gxp/backups` (0600, newest 5 kept) are `pg_dump --format=custom`
like the manual backup above — they restore the same way. The `gxp-updates`
volume holds no state worth backing up.

To restore: paste this whole section back as the file's last section (after "## Permanent stays", which remove-update-channel added and which stays regardless of whether the channel is restored — the two are unrelated conventions).

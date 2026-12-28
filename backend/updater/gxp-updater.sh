#!/usr/bin/env bash
# gxp-updater.sh — the host-side updater of the Guest Experience Platform.
# Runs as root from
# gxp-updater.timer every 30 seconds; applies at most ONE update per run and
# at most one attempt per request.
#
#   0  flock (already running → exit 0), then the updater's own state: it comes before
#      anything that can fail outside the box's control (keys, exchange directory, request).
#      An attempt that was cut off is taken up from its phase and nothing else is done
#   1  the trust set; EXCHANGE = docker volume inspect <project>_gxp-updates;
#      no desired file → exit 0; the desired file is snapshotted ONCE
#      (symlink / non-regular / > 64 KiB → malformed)
#   2  parse the snapshot (fixed layout, every value regex-checked);
#      requestedAt = own lastRequestedAt → exit 0 (already handled; only
#      equality counts, the clock may jump either way);
#      outside [applyNotBefore, applyNotBefore + applyWindowSeconds) → exit 0,
#      the request stays open and may come back with another applyNotBefore
#   3  base64-decode manifest + signature; OpenSSL Ed25519 verify against the
#      TRUST SET (the updater is the trust root): the shadow's rotated set if
#      one exists, else the PEM file GXP_PUBLIC_KEYS (1..4 keys — key 1
#      active, key 2 dormant); any key of the set may verify → else invalid-signature
#   4  parse the VERIFIED manifest → VERSION ARTIFACT SHA (malformed before any
#      docker command); another channel than GXP_CHANNEL → wrong-channel;
#      not newer than shadow.currentVersion (see is_newer) → downgrade-refused; `minimumFromVersion` above
#      that (or that unknown) → minimum-from-version-not-met; an `auto` request for
#      the version last rolled back → already-rolled-back;
#      an optional `trustedKeys` line ROTATES the set — persisted in the shadow. Signed by a
#      dormant key only (see rotation_allowed), otherwise → malformed (keys-refused); older than
#      the shadow's set → malformed (keys-outdated)
#   5  state: in-progress, phase prepare (BEFORE any side effect); the spares (see reserve)
#   6  less than 3 GB free where Docker keeps its data or the backups lie → disk-full
#   7  docker pull <artifactRef>@sha256:<manifest.sha256> — Docker itself enforces the
#      registry manifest digest → pull-failed (message registry-login: it wants another login) |
#      artifact-mismatch; the local image ID is recorded
#   8  the schema history, then pg_dump --format=custom into GXP_BACKUP_DIR, read back
#      whole → backup-failed. Up to here the running app is not touched: cut off
#      before → interrupted
#   9  phase swap, with the dump's name; mark the dump as kept (keep_backup);
#      rewrite GXP_IMAGE= in <compose dir>/.env (temp + mv); compose up app   [start #1]
#  10  healthy? ready 200 + newest flyway_schema_history row success + not
#      restarting, ≤ GXP_HEALTH_TIMEOUT s, then GXP_HEALTH_HOLD s and once more → applied
#  11  phase rollback: stop the new app, wait until its database sessions are gone; is the
#      schema history the one of step 8? Then the previous image [start #2], healthy?
#      → rolled-back
#  12  history changed or lost, or the previous image not healthy: phase restore, the dump
#      in ONE transaction; phase restored, the previous image [start #3], healthy?
#      → rolled-back-with-restore. Anything that goes wrong → rollback-failed; the
#      database is then as it was before the restore, and the previous image is started.
#      A dump older than MAX_RESTORE_AGE only replaces a database without tables, otherwise
#      → rollback-failed (backup-too-old)
#
# The app is started at the end of every attempt, with two exceptions: on a database
# that has lost its tables it would set itself up as a new box, and on a schema that
# a dump too old was not allowed to undo the previous version cannot run. A database that only
# does not answer ends the run, never the attempt: the phase stays, the next run goes on.
#
# Dumps hold guest names and the WiFi password: 0600 in a 0700 directory, and the
# output of psql, pg_dump and pg_restore never reaches a log. Every run first
# deletes dumps that are too old or too many (prune_backups), but never one that
# is marked as kept: after `rollback-failed` it may be all there is.
#
# After `applied` the images of older versions go, after a rollback the one of the
# version that failed (remove_old_images).
#
# Every outcome is written to the updater's OWN state file first
# (GXP_STATE_FILE, root 0600 — the only memory of handled requests, the
# running version and the version rolled back) and then mirrored to state.json
# in the exchange directory for the app (0644). The app may read, replace or
# delete the mirror; that never changes what the updater does next, and a
# mirror that cannot be written never ends a run. The app tries again by itself
# after `pull-failed`, `disk-full`, `backup-failed` and `interrupted`: these
# four only when the versions were never swapped. Root NEVER opens a
# path inside the app-owned directory for writing: the mirror is built in
# the volume's root-owned parent directory (same filesystem) and rename(2)d
# into place; the only read there goes through
# snapshot_file (symlinks, non-regular files and > 64 KiB refused).
# The script exits 0 after every outcome — a failed update is a state, not a
# crash. Non-zero exits are reserved for configuration errors found before
# anything was touched, and for a state that cannot be saved.
#
# desired-update.json is written by the app container (uid 185) and is
# treated as HOSTILE input: snapshotted once (≤ 64 KiB, regular file only),
# fixed line layout, every value must match its regex before it reaches a
# command line, version/artifactRef/sha256 are taken from the verified
# manifest only, no eval, arrays for every argument list, `--` before
# positional arguments.
#
# Configuration (EnvironmentFile /etc/gxp/updater.conf, see updater.conf.example):
#   GXP_CHANNEL          int | stable; no default — nothing of another channel is installed
#   GXP_COMPOSE_DIR      directory holding compose.yaml + .env   (/opt/gxp/backend)
#   GXP_COMPOSE_PROJECT  compose project name                     (gxp)
#   GXP_BACKUP_DIR       pre-update dumps, root 0700              (/var/lib/gxp/backups)
#   GXP_STATE_FILE       the updater's own state, root 0600       (/var/lib/gxp-updater/state.json)
#   GXP_PUBLIC_KEYS      the host copy of the trust set (PEM, 1..4 keys) (/etc/gxp/update-signing-public-keys.pem)
#   GXP_HEALTH_TIMEOUT   seconds to wait for a healthy app        (300)
#   GXP_HEALTH_HOLD      seconds to hold before the re-check      (30)
#   GXP_KEEP_BACKUPS     newest dumps kept, 5 at most; none is kept longer than 30 days, except after `rollback-failed` (5)
#   GXP_DB_USER / GXP_DB_NAME   what compose.yaml gives Postgres  (gxp / gxp)
#   GXP_LOCK_FILE        flock path; holds what log_lasting has said (/run/lock/gxp-updater.lock)
#   GXP_PULL_TIMEOUT     seconds for `docker pull`                (1800) → pull-failed
#   GXP_DUMP_TIMEOUT     seconds for pg_dump, and again for reading the dump back (600) → backup-failed
#   GXP_RESTORE_TIMEOUT  seconds for the restore                  (600)  → rollback-failed
#
# Every step that is not bounded by its own deadline runs under `timeout`:
# the three above, plus COMPOSE_TIMEOUT for `compose
# config/up/stop` and PROBE_TIMEOUT for each question to a container (`psql`,
# `curl`). A run therefore always ends, and the
# unit's TimeoutStartSec is sized ABOVE the sum of these bounds (see
# gxp-updater.service) — after a kill by systemd the box waits for the next
# run on whatever image it has.
#
# A configuration error found AFTER the exchange directory is known (the
# app's compose config unreadable — typically a `.env` missing a required
# variable) is mirrored to the app as outcome `config-failed` with a fixed
# code in `message`, so the manager API shows it instead of silence; the
# updater's own state is not touched.
#
# Test seams (environment only, never set by the units; every one of them is
# REFUSED when the script runs under systemd — INVOCATION_ID set):
#   GXP_UPDATER_LIBRARY_ONLY=1   define the functions and return — test/parse.sh
#   GXP_REHEARSAL_AFTER_DUMP     path of a script run right AFTER the dump
#                                (test/rehearse-rollback.sh plays a migration
#                                with it); must be root-owned and not
#                                group/world-writable; ignored unless set
#   GXP_REHEARSAL_LOCAL_IMAGE=1  rehearsal-only: the artifact is a LOCAL image
#                                without a registry digest — no pull by digest,
#                                sha256 is compared against the local image ID
#                                instead. Never in production.
set -euo pipefail
export LC_ALL=C   # bash =~ character classes are locale-dependent; pin them
umask 022

GXP_CHANNEL="${GXP_CHANNEL:-}"
GXP_COMPOSE_DIR="${GXP_COMPOSE_DIR:-/opt/gxp/backend}"
GXP_COMPOSE_PROJECT="${GXP_COMPOSE_PROJECT:-gxp}"
GXP_BACKUP_DIR="${GXP_BACKUP_DIR:-/var/lib/gxp/backups}"
GXP_STATE_FILE="${GXP_STATE_FILE:-/var/lib/gxp-updater/state.json}"
GXP_PUBLIC_KEYS="${GXP_PUBLIC_KEYS:-/etc/gxp/update-signing-public-keys.pem}"
GXP_HEALTH_TIMEOUT="${GXP_HEALTH_TIMEOUT:-300}"
GXP_HEALTH_HOLD="${GXP_HEALTH_HOLD:-30}"
GXP_KEEP_BACKUPS="${GXP_KEEP_BACKUPS:-5}"
GXP_DB_USER="${GXP_DB_USER:-gxp}"
GXP_DB_NAME="${GXP_DB_NAME:-gxp}"
GXP_LOCK_FILE="${GXP_LOCK_FILE:-/run/lock/gxp-updater.lock}"
GXP_PULL_TIMEOUT="${GXP_PULL_TIMEOUT:-1800}"
GXP_DUMP_TIMEOUT="${GXP_DUMP_TIMEOUT:-600}"
GXP_RESTORE_TIMEOUT="${GXP_RESTORE_TIMEOUT:-600}"
GXP_REHEARSAL_AFTER_DUMP="${GXP_REHEARSAL_AFTER_DUMP:-}"
GXP_REHEARSAL_LOCAL_IMAGE="${GXP_REHEARSAL_LOCAL_IMAGE:-}"
# fixed bounds (not configuration): one compose command, one in-container probe; `timeout -k` grace
readonly COMPOSE_TIMEOUT=300
readonly PROBE_TIMEOUT=30
readonly KILL_AFTER=30
readonly SESSION_TIMEOUT=60          # for the database sessions of a stopped app
readonly DATABASE_TIMEOUT=300        # for a database that does not answer: it recovers after a power cut
readonly IMAGES_TIMEOUT=60           # for removing old images; the last command may go beyond it
readonly MAX_SWAP_RESUMES=3          # then the new version has had its chance
readonly MAX_RESUMES=10              # of the way back; then a person has to look at it
readonly MIN_FREE_KIB=$((3 * 1024 * 1024))
readonly MAX_RESTORE_AGE=86400       # seconds; replacing newer data with an older dump is the owner's decision
readonly CLOCK_TIMEOUT=300           # for a clock that lies before the dump: NTP sets it soon after the start
readonly MAX_BACKUPS=5
readonly MAX_BACKUP_DAYS=30

# ---------------------------------------------------------------- the regex table
# The same in SemanticVersion.java and sign-manifest.sh. Behind the "-": the number of the build, or a text.
readonly RE_VERSION='^[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}(-(0|[1-9][0-9]{0,8}|[0-9]{0,31}[A-Za-z.][A-Za-z0-9.]{0,31}))?$'
readonly RE_ARTIFACT='^[a-z0-9][a-z0-9._-]{0,127}(:[0-9]{1,5})?(/[a-z0-9][a-z0-9._-]{0,127}){0,7}(:[A-Za-z0-9_][A-Za-z0-9._-]{0,127})?(@sha256:[0-9a-f]{64})?$'
readonly RE_SHA256='^[0-9a-f]{64}$'
readonly RE_IMAGE_ID='^sha256:[0-9a-f]{64}$'
readonly RE_INSTANT='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'
readonly RE_CHANNEL='^[a-z0-9-]{1,32}$'
readonly RE_BACKUP='^pre-update-[0-9A-Za-z.-]+-[0-9]{8}T[0-9]{6}Z\.dump$'
readonly RE_PARTIAL='^pre-update-[0-9A-Za-z.-]+-[0-9]{8}T[0-9]{6}Z\.dump\.partial$'
readonly RE_BASE64='^[A-Za-z0-9+/]+={0,2}$'
readonly RE_CODE='^[a-z0-9-]{1,32}$'
readonly RE_INT='^(0|[1-9][0-9]{0,8})$'   # no leading zero: bash would read it as octal
readonly RE_BACKUP_CLOCK='^[0-9a-f-]{36} (0|[1-9][0-9]{0,8})$'
readonly RE_PHASE='^(prepare|swap|rollback|restore|restored)$'
readonly RE_IDENT='^[a-z0-9][a-z0-9_-]{0,62}$'
# one key TOKEN = base64 of the 44-byte Ed25519 SubjectPublicKeyInfo DER (60 chars); a set = 1..4, comma-separated
readonly RE_KEY_TOKEN='^[A-Za-z0-9+/]{59}=$'
readonly RE_KEY_SET='^[A-Za-z0-9+/]{59}=(,[A-Za-z0-9+/]{59}=){0,3}$'
readonly MAX_KEYS=4

readonly DESIRED_FILE='desired-update.json'
readonly STATE_FILE='state.json'
readonly MAX_EXCHANGE_BYTES=65536   # the app caps its own reads at 64 KiB; root is no laxer

# ---------------------------------------------------------------- fixed-layout readers
# The exchange files and the manifest are one key per line, two-space indent,
# `  "key": value` with an optional trailing comma; string values never contain
# `"` or `\`. A key must occur exactly once. Readers print the value and return
# 1 when the key is absent, duplicated or not of the expected kind.

# raw_field FILE KEY → the JSON token after the colon, trailing comma stripped
raw_field() {
    local file="$1" key="$2" line hits=0 value=""
    while IFS= read -r line || [[ -n "$line" ]]; do
        if [[ "$line" == "  \"$key\": "* ]]; then
            hits=$((hits + 1))
            value="${line#"  \"$key\": "}"
            value="${value%,}"
        fi
    done < "$file"
    [[ $hits -eq 1 ]] || return 1
    printf '%s' "$value"
}

# string_field FILE KEY → the unquoted string (no `"`, no `\` inside)
string_field() {
    local value
    value="$(raw_field "$1" "$2")" || return 1
    [[ "$value" =~ ^\"([^\"\\]*)\"$ ]] || return 1
    printf '%s' "${BASH_REMATCH[1]}"
}

# optional_string_field FILE KEY → the string, or nothing for the literal null
optional_string_field() {
    local value
    value="$(raw_field "$1" "$2")" || return 1
    if [[ "$value" == "null" ]]; then
        return 0
    fi
    [[ "$value" =~ ^\"([^\"\\]*)\"$ ]] || return 1
    printf '%s' "${BASH_REMATCH[1]}"
}

# number_field FILE KEY → a non-negative integer
number_field() {
    local value
    value="$(raw_field "$1" "$2")" || return 1
    [[ "$value" =~ $RE_INT ]] || return 1
    printf '%s' "$value"
}

# bool_field FILE KEY → true|false
bool_field() {
    local value
    value="$(raw_field "$1" "$2")" || return 1
    [[ "$value" == "true" || "$value" == "false" ]] || return 1
    printf '%s' "$value"
}

# line_count FILE — the file must be exactly the fixed layout, nothing appended
line_count() {
    local n=0 line
    while IFS= read -r line || [[ -n "$line" ]]; do
        n=$((n + 1))
    done < "$1"
    printf '%s' "$n"
}

# checked FILE KEY REGEX → string_field, additionally matched against REGEX
checked() {
    local value
    value="$(string_field "$1" "$2")" || return 1
    [[ "$value" =~ $3 ]] || return 1
    printf '%s' "$value"
}

# to_epoch INSTANT → seconds since the epoch; returns 1 for a value `date` rejects
# (RE_INSTANT admits 2026-13-45T25:61:61Z — a hostile value must end as
# malformed, never as an arithmetic error or a non-zero exit)
to_epoch() {
    date -u -d "$1" +%s 2>/dev/null
}

# snapshot_file SRC DST — copy a HOSTILE file once, so every later read sees
# the same bytes. Returns 1 (and leaves no DST) unless SRC is a regular file
# that is not a symlink and holds at most MAX_EXCHANGE_BYTES. The app may swap
# the entry after the test: nofollow refuses a symlink, nonblock keeps a FIFO
# without a writer from hanging the run, count bounds an endless file.
snapshot_file() {
    local src="$1" dst="$2"
    [[ ! -L "$src" && -f "$src" ]] || return 1
    if ! timeout 10 dd if="$src" of="$dst" iflag=nofollow,nonblock,fullblock,count_bytes \
            count=$((MAX_EXCHANGE_BYTES + 1)) status=none 2>/dev/null \
        || (( $(stat -c %s -- "$dst") > MAX_EXCHANGE_BYTES )); then
        rm -f -- "$dst"
        return 1
    fi
}

# ---------------------------------------------------------------- the trust set
# Keys travel as TOKENS (base64 of the SPKI DER — one fixed-layout line) and
# are handed to OpenSSL as PEM again. DER is canonical, so token equality is
# key equality.

# token_pem TOKEN → the PEM of that key on stdout
token_pem() {
    printf -- '-----BEGIN PUBLIC KEY-----\n%s\n-----END PUBLIC KEY-----\n' "$1"
}

# key_token PEM-FILE → the token, provided the file holds exactly one Ed25519 public key
key_token() {
    local der
    der="$(openssl pkey -pubin -in "$1" -outform DER 2>/dev/null | base64 -w0)" || return 1
    [[ "$der" =~ $RE_KEY_TOKEN ]] || return 1
    printf '%s' "$der"
}

# pem_tokens PEM-FILE → the comma-separated token set of every PUBLIC KEY block
# in the file (1..MAX_KEYS, no duplicates). Returns 1 for anything else.
pem_tokens() {
    local file="$1" line block="" in_block=0 tmp tokens="" token n=0
    tmp="$(mktemp)"
    while IFS= read -r line || [[ -n "$line" ]]; do
        line="${line%$'\r'}"
        if [[ "$line" == "-----BEGIN PUBLIC KEY-----" ]]; then
            in_block=1; block=""; continue
        fi
        if [[ "$line" == "-----END PUBLIC KEY-----" ]]; then
            [[ $in_block -eq 1 ]] || { rm -f -- "$tmp"; return 1; }
            in_block=0
            printf -- '-----BEGIN PUBLIC KEY-----\n%s-----END PUBLIC KEY-----\n' "$block" > "$tmp"
            token="$(key_token "$tmp")" || { rm -f -- "$tmp"; return 1; }
            [[ ",$tokens," != *",$token,"* ]] || { rm -f -- "$tmp"; return 1; }
            n=$((n + 1))
            tokens="${tokens:+$tokens,}$token"
            continue
        fi
        if [[ $in_block -eq 1 ]]; then
            [[ "$line" =~ ^[A-Za-z0-9+/=]+$ ]] || { rm -f -- "$tmp"; return 1; }
            block="$block$line"$'\n'
        fi
    done < "$file"
    rm -f -- "$tmp"
    [[ $in_block -eq 0 && $n -ge 1 && $n -le $MAX_KEYS ]] || return 1
    printf '%s' "$tokens"
}

# valid_key_set TOKENS → 0 when TOKENS matches RE_KEY_SET, every token parses as an Ed25519 public key and none repeats
valid_key_set() {
    local tokens="$1" token seen="" tmp
    [[ "$tokens" =~ $RE_KEY_SET ]] || return 1
    tmp="$(mktemp)"
    local IFS=,
    for token in $tokens; do
        [[ ",$seen," != *",$token,"* ]] || { rm -f -- "$tmp"; return 1; }
        token_pem "$token" > "$tmp"
        [[ "$(key_token "$tmp" || true)" == "$token" ]] || { rm -f -- "$tmp"; return 1; }
        seen="${seen:+$seen,}$token"
    done
    rm -f -- "$tmp"
}

# verify_any MANIFEST SIG TOKENS → sets SIGNER to the token that verified; 1 when none does
verify_any() {
    local manifest="$1" sig="$2" tokens="$3" token tmp
    SIGNER=""
    tmp="$(mktemp)"
    local IFS=,
    for token in $tokens; do
        token_pem "$token" > "$tmp"
        if openssl pkeyutl -verify -pubin -inkey "$tmp" -rawin -in "$manifest" -sigfile "$sig" >/dev/null 2>&1; then
            SIGNER="$token"
            rm -f -- "$tmp"
            return 0
        fi
    done
    rm -f -- "$tmp"
    return 1
}

# pinned_ref REF SHA → REF pinned to the registry manifest digest SHA
# (`name[:tag]@sha256:SHA`). Returns 1 when REF already carries a DIFFERENT
# digest — the manifest contradicts itself.
pinned_ref() {
    local ref="$1" sha="$2"
    if [[ "$ref" == *@sha256:* ]]; then
        [[ "${ref##*@sha256:}" == "$sha" ]] || return 1
        printf '%s' "$ref"
        return 0
    fi
    printf '%s@sha256:%s' "$ref" "$sha"
}

# ---------------------------------------------------------------- version_le A B  (never `sort -V`)
# 0 when A ≤ B: the numeric triple decides; on an equal triple the side WITH a
# qualifier is lower (1.0.0-5 < 1.0.0). Two numbers compare as numbers, two texts
# byte-wise, and a number is higher than a text: a build of the CI replaces a local one.
# The app has the same rule (SemanticVersion.java); test/fixtures/versions.txt holds both to it.
version_le() {
    local a="$1" b="$2" a_num b_num a_q="" b_q="" i
    a_num="${a%%-*}"
    b_num="${b%%-*}"
    if [[ "$a" == *-* ]]; then a_q="${a#*-}"; fi
    if [[ "$b" == *-* ]]; then b_q="${b#*-}"; fi
    local -a an bn
    IFS=. read -r -a an <<< "$a_num"
    IFS=. read -r -a bn <<< "$b_num"
    for i in 0 1 2; do
        if (( 10#${an[i]} < 10#${bn[i]} )); then return 0; fi
        if (( 10#${an[i]} > 10#${bn[i]} )); then return 1; fi
    done
    if [[ -z "$a_q" && -z "$b_q" ]]; then return 0; fi
    if [[ -n "$a_q" && -z "$b_q" ]]; then return 0; fi
    if [[ -z "$a_q" && -n "$b_q" ]]; then return 1; fi
    if [[ "$a_q" != *[!0-9]* && "$b_q" != *[!0-9]* ]]; then (( 10#$a_q <= 10#$b_q )); return; fi
    if [[ "$a_q" != *[!0-9]* ]]; then return 1; fi
    if [[ "$b_q" != *[!0-9]* ]]; then return 0; fi
    [[ "$a_q" < "$b_q" || "$a_q" == "$b_q" ]]
}

# is_newer A B — whether a box of this channel replaces B by A. A box on int takes every
# higher build, any other one only a higher MAJOR.MINOR.PATCH (the app: ManifestParser).
is_newer() {
    if [[ "$GXP_CHANNEL" == int ]]; then ! version_le "$1" "$2"; else ! version_le "${1%%-*}" "${2%%-*}"; fi
}

# ---------------------------------------------------------------- state
# Globals a run fills in before write_state: EXCHANGE, ATTEMPT_AT, REQUESTED_AT,
# LAST_REQUESTED_AT, ATTEMPTED_VERSION, CURRENT_IMAGE, CURRENT_IMAGE_ID,
# CURRENT_VERSION, PREVIOUS_IMAGE, BACKUP_FILE, ROLLED_BACK_VERSION, TRUSTED_KEYS,
# TRUSTED_KEYS_VERSION. EXCHANGE is empty while there is nowhere to mirror to.
# While an attempt runs also what its next run needs: PHASE, RESUMES (how often it was
# taken up), NEW_IMAGE, NEW_IMAGE_ID, HISTORY_BEFORE, BACKUP_CLOCK (see dump_age), FAILURE
# (why it goes back).
json_or_null() {
    if [[ -z "$1" ]]; then printf 'null'; else printf '"%s"' "$1"; fi
}

# state_json OUTCOME ROLLED_BACK MESSAGE NOW WITH_IMAGE_ID → the document on stdout.
# lastRequestedAt is carried forward from the previous state when the current
# request has no usable one (malformed) — the replay guard never forgets.
# The updater's own copy additionally records the local image ID, the rotated
# trust set with the version that introduced it and how far the attempt is
# (OWN_FIELDS); the mirror keeps the app contract's 15-line layout.
readonly OWN_FIELDS='^  "(currentImageId|trustedKeys|trustedKeysVersion|phase|resumes|newImage|newImageId|historyBefore|backupClock|failure)": '
state_json() {
    local outcome="$1" rolled_back="$2" message="$3" now="$4" with_image_id="$5"
    printf '{\n'
    printf '  "schemaVersion": 1,\n'
    printf '  "updatedAt": "%s",\n' "$now"
    printf '  "lastAttemptAt": %s,\n' "$(json_or_null "${ATTEMPT_AT:-}")"
    printf '  "lastRequestedAt": %s,\n' "$(json_or_null "${REQUESTED_AT:-${LAST_REQUESTED_AT:-}}")"
    printf '  "attemptedVersion": %s,\n' "$(json_or_null "${ATTEMPTED_VERSION:-}")"
    printf '  "outcome": "%s",\n' "$outcome"
    printf '  "rolledBack": %s,\n' "$rolled_back"
    printf '  "currentImage": "%s",\n' "${CURRENT_IMAGE:-}"
    if [[ "$with_image_id" == "1" ]]; then
        printf '  "currentImageId": %s,\n' "$(json_or_null "${CURRENT_IMAGE_ID:-}")"
        printf '  "trustedKeys": %s,\n' "$(json_or_null "${TRUSTED_KEYS:-}")"
        printf '  "trustedKeysVersion": %s,\n' "$(json_or_null "${TRUSTED_KEYS_VERSION:-}")"
        printf '  "phase": %s,\n' "$(json_or_null "${PHASE:-}")"
        printf '  "resumes": %s,\n' "${RESUMES:-0}"
        printf '  "newImage": %s,\n' "$(json_or_null "${NEW_IMAGE:-}")"
        printf '  "newImageId": %s,\n' "$(json_or_null "${NEW_IMAGE_ID:-}")"
        printf '  "historyBefore": %s,\n' "$(json_or_null "${HISTORY_BEFORE:-}")"
        printf '  "backupClock": %s,\n' "$(json_or_null "${BACKUP_CLOCK:-}")"
        printf '  "failure": %s,\n' "$(json_or_null "${FAILURE:-}")"
    fi
    printf '  "currentVersion": %s,\n' "$(json_or_null "${CURRENT_VERSION:-}")"
    printf '  "previousImage": %s,\n' "$(json_or_null "${PREVIOUS_IMAGE:-}")"
    printf '  "backupFile": %s,\n' "$(json_or_null "${BACKUP_FILE:-}")"
    printf '  "message": %s,\n' "$(json_or_null "$message")"
    printf '  "rolledBackVersion": %s\n' "$(json_or_null "${ROLLED_BACK_VERSION:-}")"
    printf '}\n'
}

# place_file DIR NAME MODE [STAGE] — stdin → DIR/NAME without ever opening a
# path inside DIR: the file is built under STAGE (default DIR;
# for the app-owned exchange dir the caller passes its ROOT-OWNED parent on
# the same filesystem) via mktemp (O_EXCL) + chmod there, then rename(2)d
# onto DIR/NAME with `mv -fT` — a rename replaces the entry (a planted
# symlink included), never follows it, and refuses a directory. STAGE and
# DIR must share a device, or nothing is written (mv would fall back to a
# copy that opens the destination path).
place_file() {
    local dir="$1" name="$2" mode="$3" stage="${4:-$1}" tmp
    [[ "$(stat -c %d -- "$stage" 2>/dev/null || true)" == "$(stat -c %d -- "$dir" 2>/dev/null || echo none)" ]] || return 1
    tmp="$(mktemp -p "$stage" ".$name.XXXXXX")" || return 1
    # sync first: after a power cut the new name must not hold an empty file
    if ! cat > "$tmp" || ! chmod "$mode" -- "$tmp" || ! sync -- "$tmp"; then
        rm -f -- "$tmp"
        return 1
    fi
    if ! mv -fT -- "$tmp" "$dir/$name" 2>/dev/null; then
        rm -f -- "$tmp"
        return 1
    fi
}

# ---------------------------------------------------------------- the spares: writing on a full disk
# FILE.spare lies beside the own state and the .env while an attempt runs, and keeps disk
# space for them. What it holds is never read. use_spare writes the new content into it in the
# moment of saving, in place, which takes no new space, and only then renames it. So nothing
# prepared earlier, for another phase or another attempt, can ever become the state.

# has_spare FILE → 0 when there is one. use_spare may have been cut off between its two
# renames; the spare is then still called .old.
has_spare() {
    local spare="$1.spare"
    if [[ ! -e "$spare" && -f "$spare.old" && ! "$spare.old" -ef "$1" ]]; then
        mv -fT -- "$spare.old" "$spare" 2>/dev/null || return 1
    fi
    [[ ! -L "$spare" && -f "$spare" && -s "$spare" ]]
}

# reserve FILE → a new spare with room for FILE and 4 KiB more
reserve() {
    rm -f -- "$1.spare" "$1.spare.old" || return 1
    head -c "$(( $(stat -c %s -- "$1") + 4096 ))" /dev/zero | place_file "$(dirname -- "$1")" "$(basename -- "$1").spare" 0600
}

# use_spare FILE — stdin → FILE, without any new space. FILE as it was becomes the next spare:
# its blocks must not be freed, or whatever fills the disk takes them.
use_spare() {
    local file="$1" spare="$1.spare" content
    content="$(cat)"
    has_spare "$file" || return 1
    # first, the names of the last time must be on the disk: until then this may still be FILE there
    { sync -- "$(dirname -- "$file")" \
        && printf '%s\n' "$content" 1<> "$spare" && truncate -s "$(( ${#content} + 1 ))" -- "$spare" \
        && chmod --reference="$file" -- "$spare" && chown --reference="$file" -- "$spare" && sync -- "$spare"; } 2>/dev/null || return 1
    ln -fT -- "$file" "$spare.old" 2>/dev/null || true
    mv -fT -- "$spare" "$file" 2>/dev/null || return 1
    mv -fT -- "$spare.old" "$spare" 2>/dev/null || true
    log "$(basename -- "$file") written into the space kept for it"
}

drop_spares() {
    rm -f -- "$GXP_STATE_FILE.spare" "$GXP_STATE_FILE.spare.old" \
        "$GXP_COMPOSE_DIR/.env.spare" "$GXP_COMPOSE_DIR/.env.spare.old" || true
}

# mirror_state OUTCOME ROLLED_BACK MESSAGE NOW — tells the app; never fails, whatever the app put in the way
mirror_state() {
    [[ -n "${EXCHANGE:-}" ]] || return 0
    state_json "$1" "$2" "$3" "$4" 0 | place_file "$EXCHANGE" "$STATE_FILE" 0644 "$EXCHANGE_STAGE" \
        || log_lasting "state.json could not be written for the app"
}

# write_state OUTCOME ROLLED_BACK MESSAGE — the updater's own file first (0600), then the mirror (0644).
# 1 when the own file could not be written; the last sync keeps the new name through a power cut.
write_state() {
    local now dir
    now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    dir="$(dirname -- "$GXP_STATE_FILE")"
    mkdir -p -m 0700 -- "$dir" || return 1
    state_json "$1" "$2" "$3" "$now" 1 | place_file "$dir" "$(basename -- "$GXP_STATE_FILE")" 0600 \
        || state_json "$1" "$2" "$3" "$now" 1 | use_spare "$GXP_STATE_FILE" || return 1
    sync -- "$dir" || return 1
    mirror_state "$1" "$2" "$3" "$now"
}

# refresh_mirror COPY — for an attempt that has ended while the app still reads
# `in-progress`: the run was cut off between the two files, or there was nowhere
# to write to. COPY takes the snapshot; nothing else is concluded from it.
refresh_mirror() {
    [[ -n "$EXCHANGE" && -f "$GXP_STATE_FILE" ]] || return 0
    snapshot_file "$EXCHANGE/$STATE_FILE" "$1" || return 0
    [[ "$(string_field "$1" outcome || true)" == in-progress ]] || return 0
    grep -vE "$OWN_FIELDS" -- "$GXP_STATE_FILE" | place_file "$EXCHANGE" "$STATE_FILE" 0644 "$EXCHANGE_STAGE" \
        || log_lasting "state.json could not be written for the app"
}

# <5> = notice: the unit keeps everything below that out of the journal
log() {
    printf '<5>gxp-updater: %s\n' "$*"
}

# log_lasting MESSAGE — for a state that may last for days: logged when it begins,
# not again by every run. What the last run has said this way (SAID) is kept in the
# lock file, so a reboot forgets it. Configuration errors are not of this kind:
# with them the unit fails, and the reason belongs next to that.
SAID="" SAYS=""
log_lasting() {
    [[ $'\n'"$SAID"$'\n'"$SAYS" == *$'\n'"$1"$'\n'* ]] || log "$1"
    SAYS+="$1"$'\n'
}

# seed_shadow VERSION IMAGE — install.sh --current-version: a shadow
# with outcome `none` and currentVersion VERSION, so the downgrade refusal is
# armed before the first applied update. Never overwrites an existing shadow.
seed_shadow() {
    local version="$1" image="$2" now
    [[ "$version" =~ $RE_VERSION && "$image" =~ $RE_ARTIFACT ]] || return 1
    [[ ! -e "$GXP_STATE_FILE" ]] || return 1
    now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    mkdir -p -m 0700 -- "$(dirname -- "$GXP_STATE_FILE")"
    CURRENT_VERSION="$version" CURRENT_IMAGE="$image" ATTEMPT_AT="" REQUESTED_AT="" LAST_REQUESTED_AT="" ATTEMPTED_VERSION="" \
        CURRENT_IMAGE_ID="" PREVIOUS_IMAGE="" BACKUP_FILE="" ROLLED_BACK_VERSION="" TRUSTED_KEYS="" TRUSTED_KEYS_VERSION="" \
        state_json none false "" "$now" 1 | place_file "$(dirname -- "$GXP_STATE_FILE")" "$(basename -- "$GXP_STATE_FILE")" 0600
}

# finish OUTCOME ROLLED_BACK MESSAGE — the one exit of every attempt
finish() {
    local tried="$NEW_IMAGE" tried_id="$NEW_IMAGE_ID"
    PHASE="" RESUMES=0 NEW_IMAGE="" NEW_IMAGE_ID="" HISTORY_BEFORE="" BACKUP_CLOCK="" FAILURE=""
    write_state "$1" "$2" "$3" || { log "outcome=$1 version=${ATTEMPTED_VERSION:-none} could not be saved"; exit 1; }
    drop_spares
    [[ -z "$NEW_KEYS" || "$NEW_KEYS" == "${TRUSTED_KEYS:-$FILE_KEYS}" ]] \
        || log "the keys in the manifest of version=${ATTEMPTED_VERSION:-none} were NOT taken, this box trusts the same ones as before"
    case "$1" in
        # without a readable requestedAt nothing marks the request as handled: every run meets it again
        malformed) log_lasting "outcome=$1 version=${ATTEMPTED_VERSION:-none} request=$REQUEST_ID${3:+ ($3)}" ;;
        *) log "outcome=$1 version=${ATTEMPTED_VERSION:-none}${3:+ ($3)}" ;;
    esac
    case "$1" in
        applied) remove_old_images "$tried" ;;
        # nothing else: after several releases that failed this is no longer the previous version
        rolled-back | rolled-back-with-restore) remove_old_images "$tried" "$tried_id" ;;
    esac
    exit 0
}

# ---------------------------------------------------------------- bounded commands
# uptime_s → for deadlines. Not bash's SECONDS: that follows the clock, which
# leaps by days when NTP sets it soon after a power cut.
uptime_s() {
    local up
    read -r up _ < /proc/uptime
    printf '%s' "${up%%.*}"
}

# boot_clock → which start of the box this is, and the seconds since then
boot_clock() {
    local boot
    read -r boot < /proc/sys/kernel/random/boot_id
    printf '%s %s' "$boot" "$(uptime_s)"
}

# bounded SECONDS COMMAND... — the command and its process group are killed
# after SECONDS (TERM, then KILL after KILL_AFTER); the exit status is the
# command's, or 124 on a timeout — every caller treats both as "failed".
bounded() {
    timeout -k "$KILL_AFTER" -- "$@"
}

# compose_t SECONDS ARGS... / compose ARGS... — `docker compose` on the deployment unit, bounded
compose_t() {
    local seconds="$1"
    shift
    bounded "$seconds" docker compose --project-directory "$GXP_COMPOSE_DIR" --project-name "$GXP_COMPOSE_PROJECT" "$@"
}
compose() {
    compose_t "$COMPOSE_TIMEOUT" "$@"
}

# login_refused ANSWER → 0 when Docker's ANSWER says that the registry wants a login, or another one
login_refused() {
    [[ "${1,,}" =~ (:\ denied|unauthorized|authentication\ required|no\ basic\ auth\ credentials|error\ getting\ credentials) ]]
}

# pull_image REF → 0 when the pinned ref was pulled within GXP_PULL_TIMEOUT; 1 otherwise (timeout included),
# with PULL_ERROR=registry-login if that is why
pull_image() {
    local answer
    PULL_ERROR=""
    ! answer="$(bounded "$GXP_PULL_TIMEOUT" docker pull -q -- "$1" 2>&1 >/dev/null)" || return 0
    ! login_refused "$answer" || PULL_ERROR=registry-login
    return 1
}

# ---------------------------------------------------------------- the database and its dumps
# enough_space DIR → 0 when MIN_FREE_KIB are free where DIR lies
enough_space() {
    local free
    free="$(df --output=avail -k -- "$1" 2>/dev/null | tail -n 1 | tr -d ' ')"
    [[ "$free" =~ ^[0-9]+$ ]] && (( free >= MIN_FREE_KIB ))
}

# db_query SQL → its rows, one line each; 1 when the database does not answer
db_query() {
    compose_t "$PROBE_TIMEOUT" exec -T db psql -X -U "$GXP_DB_USER" -d "$GXP_DB_NAME" -v ON_ERROR_STOP=1 -tAc "$1" 2>/dev/null </dev/null
}

# wait_for_database → 0 once it answers, 1 when it does not within DATABASE_TIMEOUT s
wait_for_database() {
    local deadline=$(( $(uptime_s) + DATABASE_TIMEOUT )) round
    [[ "$(db_query 'SELECT 1')" != 1 ]] || return 0
    compose_t "$PROBE_TIMEOUT" up -d --no-build --pull never db >/dev/null 2>&1 || true
    for (( round = 0; round < DATABASE_TIMEOUT / 5 && $(uptime_s) < deadline; round++ )); do
        [[ "$(db_query 'SELECT 1')" != 1 ]] || return 0
        sleep 5
    done
    return 1
}

# schema_history → a checksum of what Flyway has applied; 1 when that cannot be read
# or is nothing. Without installed_on: a factory reset applies the same again later.
schema_history() {
    local rows
    rows="$(db_query 'SELECT version, checksum, success FROM flyway_schema_history ORDER BY 1, 2, 3')" || return 1
    [[ -n "$rows" ]] || return 1
    rows="$(printf '%s' "$rows" | sha256sum)"
    printf '%s' "${rows%% *}"
}

# database_is → same | changed (the schema history against HISTORY_BEFORE), lost (it
# answers, but there is no history to be read) or away (it does not answer)
database_is() {
    local now
    for _ in 1 2; do
        if now="$(schema_history)"; then
            if [[ "$now" == "$HISTORY_BEFORE" ]]; then printf same; else printf changed; fi
            return 0
        fi
        wait_for_database || { printf away; return 0; }
    done
    printf lost
}

# public_schema → its object ID, which only a restore that was committed changes
public_schema() {
    local oid
    oid="$(db_query "SELECT coalesce(max(oid::text), 'none') FROM pg_namespace WHERE nspname = 'public'")" || return 1
    [[ -n "$oid" ]] || return 1
    printf '%s' "$oid"
}

# end_database_sessions — to be called with the app stopped. PostgreSQL finishes the
# statement of a client that is gone, a migration for example, and may still
# commit it: give it SESSION_TIMEOUT s, then end it. 1 when sessions remain or
# the database does not answer.
end_database_sessions() {
    local others="FROM pg_stat_activity WHERE datname = current_database() AND backend_type = 'client backend' AND pid <> pg_backend_pid()"
    local deadline=$(( $(uptime_s) + SESSION_TIMEOUT )) round
    for (( round = 0; round < SESSION_TIMEOUT / 2 && $(uptime_s) < deadline; round++ )); do
        [[ "$(db_query "SELECT count(*) $others")" != 0 ]] || return 0
        sleep 2
    done
    log "database sessions still open after $SESSION_TIMEOUT s, ending them"
    db_query "SELECT pg_terminate_backend(pid, 5000) $others" >/dev/null || true
    [[ "$(db_query "SELECT count(*) $others")" == 0 ]]
}

# dump_database OUT — OUT appears only once the dump has been read back whole
# (`pg_restore --list` reads the head only and accepts a dump that was cut off)
# and is on the disk; otherwise nothing is left and 1 is returned. What the box
# loads again by itself is left out.
dump_database() {
    local out="$1" partial="$1.partial"
    if (umask 077 && : > "$partial") 2>/dev/null \
        && compose_t "$GXP_DUMP_TIMEOUT" exec -T db pg_dump -U "$GXP_DB_USER" -d "$GXP_DB_NAME" --format=custom \
            --exclude-table-data='transit_*' --exclude-table-data=surroundings_tile > "$partial" 2>/dev/null </dev/null \
        && [[ -s "$partial" ]] \
        && compose_t "$GXP_DUMP_TIMEOUT" exec -T db pg_restore -f /dev/null < "$partial" >/dev/null 2>&1 \
        && sync -- "$partial" && mv -fT -- "$partial" "$out" && sync -- "$(dirname -- "$out")"; then
        return 0
    fi
    rm -f -- "$partial" "$out"
    return 1
}

# Runs inside the database container: $1 user, $2 database, stdin the dump.
# COMMIT is sent only after pg_restore has read the dump to its end. `psql -1`
# would commit whatever arrived before the input broke off. The other branch
# first ends a COPY that was cut off, then fails on purpose; an input that just
# ends leaves the transaction open, and that is a rollback, too.
# log_min_messages: PostgreSQL quotes the row it stumbles over in its own log.
# A new `public` looks as in a new database; if it looked different, the dump says so.
readonly RESTORE_SCRIPT='
{
    echo "SET log_min_messages = panic;"
    echo "BEGIN;"
    echo "DROP SCHEMA IF EXISTS gxp_factory_reset, public CASCADE;"
    echo "CREATE SCHEMA public AUTHORIZATION pg_database_owner;"
    echo "GRANT USAGE ON SCHEMA public TO PUBLIC;"
    if pg_restore -f -; then
        echo "COMMIT;"
        echo "\\echo committed"
    else
        echo
        echo "\\."
        echo "SELECT 1/0;"
    fi
} | psql -X -q -tA -v ON_ERROR_STOP=1 -U "$1" -d "$2"'

# restore_database DUMP — puts the dump in the place of everything there is, or
# changes nothing and returns 1. Only psql's word after the COMMIT counts.
restore_database() {
    local answer
    answer="$(compose_t "$GXP_RESTORE_TIMEOUT" exec -T db bash -o pipefail -c "$RESTORE_SCRIPT" restore "$GXP_DB_USER" "$GXP_DB_NAME" < "$1" 2>/dev/null)" || return 1
    [[ "${answer##*$'\n'}" == committed ]]
}

# keep_backup — marks BACKUP_FILE as kept, with an empty file beside it. Before the
# swap, not after a failure: then the disk may be full, the state unusable or the
# power gone. 1 when that fails.
keep_backup() {
    local mark="$GXP_BACKUP_DIR/$BACKUP_FILE.keep"
    { : > "$mark" && sync -- "$mark" && sync -- "$GXP_BACKUP_DIR"; } 2>/dev/null
}

# release_backups — the marks go once the updater has seen the app healthy at the end
# of an attempt. A healthy app alone proves nothing: on an empty database it sets itself
# up as a new box and is healthy, too. Who has restored by hand removes the mark by hand.
# Decided by the last outcome in the own state, at the start of the next run, so that a
# run may be cut off anywhere; without a readable state every mark stays.
release_backups() {
    local dump
    case "$(own outcome "$RE_CODE")" in
        applied | rolled-back | rolled-back-with-restore) rm -f -- "$GXP_BACKUP_DIR"/pre-update-*.dump.keep || true ;;
        # nothing was swapped: only the mark of this attempt
        interrupted | disk-full)
            dump="$(own backupFile "$RE_BACKUP")"
            [[ -z "$dump" ]] || rm -f -- "$GXP_BACKUP_DIR/$dump.keep" || true ;;
    esac
}

# prune_backups RUNNING — deletes dumps older than MAX_BACKUP_DAYS, all but the
# newest GXP_KEEP_BACKUPS and what a run that was cut off left half written.
# RUNNING (may be empty), the dump of an attempt that has not ended, and those marked
# by keep_backup are counted first and never deleted. Their number needs no limit of its
# own: each costs a new request of the app, and under MIN_FREE_KIB no dump is made.
# Age and order come from the name; no other file is touched.
prune_backups() {
    local running="$1" oldest path name stamp held kept=0
    oldest="$(date -u -d "-$MAX_BACKUP_DAYS days" +%Y%m%dT%H%M%SZ)" || return 0
    while read -r held stamp name; do
        kept=$((kept + 1))
        [[ $held -eq 0 ]] || continue
        if (( kept > GXP_KEEP_BACKUPS )) || [[ "$stamp" < "$oldest" ]]; then
            rm -f -- "$GXP_BACKUP_DIR/$name" || true
        fi
    done < <(
        for path in "$GXP_BACKUP_DIR"/pre-update-*; do
            name="${path##*/}"
            [[ -f "$path" && ! -L "$path" && -O "$path" ]] || continue
            if [[ "$name" =~ $RE_PARTIAL ]]; then
                rm -f -- "$path" || true
            elif [[ "$name" =~ $RE_BACKUP ]]; then
                held=0
                [[ "$name" != "$running" && ! -e "$path.keep" ]] || held=1
                stamp="${name%.dump}"
                printf '%s %s %s\n' "$held" "${stamp##*-}" "$name"
            elif [[ "${name%.keep}" =~ $RE_BACKUP && ! -e "${path%.keep}" ]]; then
                rm -f -- "$path" || true       # somebody has deleted its dump
            fi
        done | sort -r
    )
}

# ---------------------------------------------------------------- image and app
# env_image → the image the compose .env names, nothing when it names none
env_image() {
    sed -n 's/^GXP_IMAGE=//p' -- "$GXP_COMPOSE_DIR/.env" 2>/dev/null | tail -n 1
}

# env_with REF → the compose .env with REF in its GXP_IMAGE= line
env_with() {
    local line
    if [[ -f "$GXP_COMPOSE_DIR/.env" ]]; then
        while IFS= read -r line || [[ -n "$line" ]]; do
            [[ "$line" == GXP_IMAGE=* ]] || printf '%s\n' "$line" || return 1
        done < "$GXP_COMPOSE_DIR/.env"
    fi
    printf 'GXP_IMAGE=%s\n' "$1"
}

# set_image REF — rewrite/append the GXP_IMAGE= line of the compose .env (temp + mv, mode AND owner kept).
# 1 when that fails; the .env is then what it was.
set_image() {
    local ref="$1" env_file="$GXP_COMPOSE_DIR/.env" tmp="$GXP_COMPOSE_DIR/.env.tmp"
    if [[ "$(env_image)" != "$ref" ]]; then
        (
            umask 077
            : > "$tmp" || exit 1
            if [[ -f "$env_file" ]]; then
                chmod --reference="$env_file" -- "$tmp" && chown --reference="$env_file" -- "$tmp" || exit 1
            fi
            env_with "$ref" >> "$tmp" && sync -- "$tmp" && mv -f -- "$tmp" "$env_file"
        ) 2>/dev/null || {
            rm -f -- "$tmp"
            env_with "$ref" | use_spare "$env_file" || { log "the image could not be written to .env"; return 1; }
        }
    fi
    sync -- "$GXP_COMPOSE_DIR" || true
}

# app_image_of_config → the app's image in the output of `compose config` on stdin
app_image_of_config() {
    awk '/^  app:$/ { in_app = 1; next } /^  [a-z]/ { in_app = 0 } in_app && /^    image: / { sub(/^    image: /, ""); gsub(/^["'"'"']|["'"'"']$/, ""); print; exit }'
}

# repository_of REF → REF without its tag and digest
repository_of() {
    local name="${1%%@*}"
    [[ "${name##*/}" != *:* ]] || name="${name%:*}"
    printf '%s' "$name"
}

# remove_old_images REF [ID] — the images in REF's repository (with ID only that one),
# except the running and the previous one. Only when no attempt is open. They are told
# apart by ID: with the tag of an image Docker removes its digest, too, and that may be
# what the .env names. Never forced, so an image that any container uses stays, and one
# that has a name in another repository as well keeps that. Nothing depends on success.
remove_old_images() {
    local deadline=$(( $(uptime_s) + IMAGES_TIMEOUT )) repository keep container id name tag digest ref
    repository="$(repository_of "$1")"
    keep="$(bounded "$PROBE_TIMEOUT" docker image inspect -f '{{.Id}}' -- "$CURRENT_IMAGE" "$PREVIOUS_IMAGE" 2>/dev/null)" || return 0
    container="$(app_container)" && [[ -n "$container" ]] || return 0
    keep+=" $(bounded "$PROBE_TIMEOUT" docker inspect -f '{{.Image}}' -- "$container" 2>/dev/null)" || return 0
    while read -r id name tag digest; do
        [[ "$name" == "$repository" && "$id" =~ $RE_IMAGE_ID && "$keep" != *"$id"* ]] || continue
        [[ -z "${2:-}" || "$id" == "$2" ]] || continue
        for ref in "$name:$tag" "$name@$digest"; do
            [[ "$ref" != *'<none>' ]] || continue
            (( $(uptime_s) < deadline )) || return 0
            ! bounded "$PROBE_TIMEOUT" docker image rm -- "$ref" >/dev/null 2>&1 </dev/null || log "removed old image $ref"
        done
    done < <(bounded "$PROBE_TIMEOUT" docker image ls --no-trunc --digests --filter "reference=$repository" \
        --format '{{.ID}} {{.Repository}} {{.Tag}} {{.Digest}}' 2>/dev/null)
}

# start_app IMAGE — whatever the .env says: it may be impossible to write
start_app() {
    GXP_IMAGE="$1" compose up -d --no-build --pull never app >/dev/null 2>&1
}

stop_app() {
    compose stop app >/dev/null 2>&1
}

app_container() {
    compose_t "$PROBE_TIMEOUT" ps -q app 2>/dev/null | head -n 1
}

app_answers() {
    compose_t "$PROBE_TIMEOUT" exec -T app curl -fsk https://localhost:8443/api/system/ready >/dev/null 2>&1
}

# healthy IMAGE — sets HEALTH_MESSAGE on failure (health-timeout | flyway-failed | container-restarting).
# The Flyway row is read BEFORE the restarting flag: with compose's
# `restart: unless-stopped` a refused migration crash-loops, and the row is
# the one signal that says why (the flag alone would say `container-restarting`
# or nothing, depending on where in the back-off the probe lands). An app of
# another image does not count: a start that failed leaves the old one running.
# Each probe is bounded by PROBE_TIMEOUT, so one wait overshoots the deadline
# by at most three probes + 5 s.
healthy() {
    local deadline=$(( $(uptime_s) + GXP_HEALTH_TIMEOUT )) cid row container
    while (( $(uptime_s) < deadline )); do
        row="$(db_query 'SELECT success FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 1' || true)"
        if [[ "$row" == "f" ]]; then
            HEALTH_MESSAGE=flyway-failed
            return 1
        fi
        cid="$(app_container || true)"
        container=""
        [[ -z "$cid" ]] || container="$(docker inspect -f '{{.State.Restarting}} {{.Config.Image}}' -- "$cid" 2>/dev/null || true)"
        if [[ "$container" == "true "* ]]; then
            HEALTH_MESSAGE=container-restarting
            return 1
        fi
        if [[ "$row" == "t" && "$container" == "false $1" ]] && app_answers; then
            return 0
        fi
        sleep 5
    done
    HEALTH_MESSAGE=health-timeout
    return 1
}

# healthy_and_held IMAGE — the check, the hold, the check again
healthy_and_held() {
    healthy "$1" || return 1
    sleep "$GXP_HEALTH_HOLD"
    healthy "$1"
}

# ---------------------------------------------------------------- the attempt from the swap on
# Each phase is saved before it begins. A run can be cut off anywhere, and the
# next one begins the saved phase again: every step here may run twice.

# enter PHASE → 1 when it cannot be saved. On the way back that is no reason to
# stop: from the phase before, the next run ends up in the same place.
enter() {
    PHASE="$1"
    write_state in-progress false "" || { log "phase=$1 could not be saved"; return 1; }
}

# defer — the database does not answer. Nothing can be judged without it, so the
# attempt stays where it is, dump included.
defer() {
    log_lasting "the database does not answer, the next run goes on (phase=$PHASE)"
    exit 0
}

# end_sessions → 1 when the database answers and sessions are left all the same
end_sessions() {
    wait_for_database || defer
    end_database_sessions && return 0
    wait_for_database || defer             # it may have restarted meanwhile
    end_database_sessions
}

# try_new_version — ends the run when it is healthy
try_new_version() {
    start_app "$NEW_IMAGE" || true                                     # start #1
    if healthy_and_held "$NEW_IMAGE"; then
        CURRENT_IMAGE="$NEW_IMAGE"
        CURRENT_IMAGE_ID="$NEW_IMAGE_ID"
        CURRENT_VERSION="$ATTEMPTED_VERSION"
        finish applied false ""
    fi
    FAILURE="$HEALTH_MESSAGE"
    wait_for_database || defer             # without a database no version is healthy
    log "new image unhealthy ($FAILURE), rolling back"
}

# start_previous → 0 healthy, 1 not healthy, 2 not started: the database is not the one it knows
start_previous() {
    local sessions=ended state
    stop_app || return 2
    end_sessions || sessions=open
    state="$(database_is)"
    [[ "$state" != away ]] || defer
    if [[ "$sessions" == open || "$state" != same ]]; then
        log "database sessions $sessions, schema history $state"
        return 2
    fi
    start_app "$PREVIOUS_IMAGE" || true                                # start #2 or #3
    ! healthy_and_held "$PREVIOUS_IMAGE" || return 0
    wait_for_database || defer
    log "previous image unhealthy ($HEALTH_MESSAGE)"
    return 1
}

# finish_back OUTCOME MESSAGE — the previous image runs; the .env has to name it, too
finish_back() {
    set_image "$PREVIOUS_IMAGE" || finish rollback-failed true env-not-written
    finish "$1" true "$2"
}

# roll_back — the previous image, if the database is still the one it knows; else the dump first
roll_back() {
    ROLLED_BACK_VERSION="$ATTEMPTED_VERSION"
    [[ "$PHASE" != swap ]] || RESUMES=0
    # an .env that names the previous image means "not swapped" in the phase before
    if enter rollback; then set_image "$PREVIOUS_IMAGE" || true; fi
    if start_previous; then finish_back rolled-back "$FAILURE"; fi
    restore_dump
}

# put_dump_back → 0 when the dump has taken the place of everything. That is decided
# by the database: a restore that ran out of time may have been committed all the
# same, even after its client was gone.
put_dump_back() {
    local before after
    stop_app || return 1                   # never under a running app: it would write into the restored database
    end_sessions || log "database sessions could not be ended"          # then the restore waits for their locks
    before="$(public_schema)" || defer
    restore_database "$GXP_BACKUP_DIR/$BACKUP_FILE" || log "the restore reports no success"
    end_sessions || log "database sessions could not be ended"
    after="$(public_schema)" || defer
    [[ "$after" != "$before" ]]
}

# dump_age → seconds since the dump was made; 1 when nobody can say. A Pi has no clock that
# runs without power: after a start the time lies behind until NTP sets it, and then it leaps.
# So as long as the box has not been restarted, only its uptime counts. After a restart the
# time in the name of the dump has to do, but the dump is at least as old as this start.
dump_age() {
    local boot up made now stamp
    read -r boot up <<< "$(boot_clock)"
    if [[ "${BACKUP_CLOCK% *}" == "$boot" ]]; then
        printf '%s' $(( up - ${BACKUP_CLOCK#* } ))
        return 0
    fi
    stamp="${BACKUP_FILE%.dump}"
    stamp="${stamp##*-}"
    made="$(to_epoch "${stamp:0:4}-${stamp:4:2}-${stamp:6:5}:${stamp:11:2}:${stamp:13:3}")" || return 1
    now="$(date -u +%s)"
    (( now >= made || up > MAX_RESTORE_AGE )) || return 1
    printf '%s' $(( now - made > up ? now - made : up ))
}

# dump_too_old → 0 when the dump is older than MAX_RESTORE_AGE, or may be: with a clock that
# still lies before the dump after CLOCK_TIMEOUT s nobody knows what has been entered since
dump_too_old() {
    local deadline=$(( $(uptime_s) + CLOCK_TIMEOUT )) round age=""
    for (( round = 0; round <= CLOCK_TIMEOUT / 10; round++ )); do
        ! age="$(dump_age)" || break
        (( round > 0 )) || log "the clock lies before the time of the dump, waiting for it to be set"
        (( $(uptime_s) < deadline )) || break
        sleep 10
    done
    [[ -n "$age" ]] || { log "the clock still lies before the time of the dump, its age is unknown"; return 0; }
    (( age > MAX_RESTORE_AGE )) || return 1
    log "the dump is $(( age / 3600 )) hours old"
}

# refuse_old_dump — ends the attempt if the dump is too old to replace what the database holds.
# A restore that was cut off has changed nothing, so it makes no difference here; and a database
# that has lost its tables holds nothing that could be newer.
refuse_old_dump() {
    local state
    dump_too_old || return 0
    state="$(database_is)"
    case "$state" in
        away) defer ;;
        lost) return 0 ;;
        same) start_app "$PREVIOUS_IMAGE" || true ;;
        *) stop_app || true ;;
    esac
    log "not restoring it over newer data (schema history $state)"
    set_image "$PREVIOUS_IMAGE" || true    # whoever restores the dump needs it there; the message says what matters more
    finish rollback-failed true backup-too-old
}

# restore_dump — the dump, then the previous image
restore_dump() {
    refuse_old_dump
    log "restoring the dump"
    enter restore || true
    if put_dump_back; then
        log "dump restored"
        enter restored || true
        start_restored
    fi
    log "restore failed"
    case "$(database_is)" in
        away) defer ;;
        lost) log "database not readable, the app is not started" ;;
        *) start_app "$PREVIOUS_IMAGE" || true ;;
    esac
    finish_back rollback-failed restore-failed
}

# start_restored — returns only when the database is not the one of the dump
start_restored() {
    local rc=0
    start_previous || rc=$?
    case $rc in
        0) finish_back rolled-back-with-restore "$FAILURE" ;;
        1) finish_back rollback-failed "$HEALTH_MESSAGE" ;;
    esac
}

# give_up — the way back was cut off MAX_RESUMES times; maybe it is what cuts the
# box off. The state comes first, so that this ends in any case.
give_up() {
    local state
    log "cut off too often, giving up"
    state="$(database_is)"
    [[ "$state" != away ]] || defer
    set_image "$PREVIOUS_IMAGE" || true
    ( finish rollback-failed true cut-off-too-often ) || exit 1
    [[ "$state" == lost ]] || start_app "$PREVIOUS_IMAGE" || true
    exit 0
}

# resume_attempt — takes up an attempt that was cut off and ends the run. All it
# needs is the state, Docker and the database.
resume_attempt() {
    log_lasting "version=$ATTEMPTED_VERSION was cut off, phase=${PHASE:-unknown}"
    [[ "$PHASE" != prepare ]] || finish interrupted false ""
    if [[ -z "$PHASE" || -z "$ATTEMPTED_VERSION" || -z "$NEW_IMAGE" || -z "$PREVIOUS_IMAGE" || -z "$BACKUP_FILE" || -z "$HISTORY_BEFORE" ]]; then
        # nobody knows what was swapped: only see to it that something runs
        case "$(database_is)" in
            away) defer ;;
            lost) ;;
            *) start_app "$(env_image)" || true ;;
        esac
        finish rollback-failed false state-unusable
    fi
    # the .env is rewritten before anything is started
    if [[ "$PHASE" == swap && "$(env_image)" != "$NEW_IMAGE" ]]; then finish interrupted false ""; fi
    wait_for_database || defer
    : > "$GXP_LOCK_FILE" || true           # the waiting is over: the next time it is cut off is worth a line again
    RESUMES=$((RESUMES + 1))
    if [[ "$PHASE" == swap ]] && (( RESUMES > MAX_SWAP_RESUMES )); then
        FAILURE=cut-off-too-often
        roll_back
    fi
    (( RESUMES <= MAX_RESUMES )) || give_up
    # without the count this could go on for ever
    write_state in-progress false "" || { log "state could not be saved, nothing is done"; exit 1; }
    case "$PHASE" in
        swap)
            case "$(database_is)" in
                away) defer ;;
                lost) FAILURE=database-lost; roll_back ;;
            esac
            # Docker starts the app at boot, before the database is ready: it may be
            # caught in its restart back-off, which says nothing about the version
            app_answers || stop_app || true
            try_new_version
            roll_back ;;
        rollback) roll_back ;;
        restore) restore_dump ;;
        restored)
            start_restored                 # Docker may have started the new version again
            restore_dump ;;
    esac
}

# ---------------------------------------------------------------- the rotation rule
# active_key SET → the first token: key 1 of the set is the ACTIVE (daily-use)
# key, every later one is dormant (kept offline).
active_key() {
    printf '%s' "${1%%,*}"
}

# rotation_allowed OLD NEW SIGNER → 0 when NEW may replace OLD given who signed it:
# NEW must contain SIGNER (a set that retires its own signer is a mistake);
# a NEW that differs from an OLD of several keys must be signed by a DORMANT key
# of OLD — never by the active one — so a thief of the active key cannot retire
# the dormant key that exists to survive exactly that theft. Order and additions
# count, too: with either he would first make a key of his a dormant one.
# The unchanged set may be signed by any key; it changes nothing (see may_rotate).
rotation_allowed() {
    local old="$1" new="$2" signer="$3"
    [[ ",$new," == *",$signer,"* ]] || return 1
    [[ "$new" == "$old" ]] || may_rotate "$old" "$signer"
}

# may_rotate OLD SIGNER → 0 when a manifest of SIGNER may touch what the box remembers about its
# keys: the set and the version it came with. The version counts as much as the set: with a very
# high one the thief of the active key would make every later rotation look outdated.
may_rotate() {
    [[ "$1" != *,* || "$2" != "$(active_key "$1")" ]]
}

if [[ "${GXP_UPDATER_LIBRARY_ONLY:-}" == "1" ]]; then
    return 0 2>/dev/null || exit 0
fi

# ---------------------------------------------------------------- configuration checks (exit non-zero, nothing touched)
# fail_config [--code CODE] MESSAGE — logs, exits 2. Once the exchange directory
# is known, the error is also MIRRORED to the app as
# outcome `config-failed` with CODE in `message` (a box whose
# `.env` lacks a compose variable must not fail silently). Mirror only — the
# updater's own state is never rewritten by a configuration error, and the
# request at hand stays open: neither its time nor its version is reported.
fail_config() {
    local code=""
    if [[ "${1:-}" == "--code" ]]; then
        code="$2"
        shift 2
    fi
    log "configuration error: $*"
    if [[ -n "$code" ]]; then
        CURRENT_IMAGE="${STATE_IMAGE:-unknown}" REQUESTED_AT="" ATTEMPTED_VERSION="" \
            mirror_state config-failed false "$code" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    fi
    exit 2
}

[[ $EUID -eq 0 ]] || fail_config "must run as root (the volume mountpoint is root-only)"
[[ "$GXP_CHANNEL" == "int" || "$GXP_CHANNEL" == "stable" ]] || fail_config "GXP_CHANNEL must be int or stable"
[[ "$GXP_COMPOSE_PROJECT" =~ $RE_IDENT ]] || fail_config "GXP_COMPOSE_PROJECT"
[[ "$GXP_HEALTH_TIMEOUT" =~ $RE_INT && "$GXP_HEALTH_HOLD" =~ $RE_INT && "$GXP_KEEP_BACKUPS" =~ $RE_INT ]] || fail_config "timeouts"
(( GXP_KEEP_BACKUPS <= MAX_BACKUPS )) || fail_config "GXP_KEEP_BACKUPS must be $MAX_BACKUPS at most"
[[ "$GXP_PULL_TIMEOUT" =~ $RE_INT && "$GXP_DUMP_TIMEOUT" =~ $RE_INT && "$GXP_RESTORE_TIMEOUT" =~ $RE_INT ]] || fail_config "step timeouts"
[[ "$GXP_DB_USER" =~ $RE_IDENT && "$GXP_DB_NAME" =~ $RE_IDENT ]] || fail_config "database names"
[[ -f "$GXP_COMPOSE_DIR/compose.yaml" ]] || fail_config "no compose.yaml in GXP_COMPOSE_DIR"
[[ "$GXP_STATE_FILE" == /* && ! -L "$GXP_STATE_FILE" && ( ! -e "$GXP_STATE_FILE" || -f "$GXP_STATE_FILE" ) ]] || fail_config "GXP_STATE_FILE"
# the test seams are never honoured under systemd
if [[ -n "$GXP_REHEARSAL_AFTER_DUMP" || -n "$GXP_REHEARSAL_LOCAL_IMAGE" ]]; then
    [[ -z "${INVOCATION_ID:-}" ]] || fail_config "rehearsal seams are refused under systemd"
fi
if [[ -n "$GXP_REHEARSAL_AFTER_DUMP" ]]; then
    [[ ! -L "$GXP_REHEARSAL_AFTER_DUMP" && -f "$GXP_REHEARSAL_AFTER_DUMP" ]] || fail_config "GXP_REHEARSAL_AFTER_DUMP is not a regular file"
    [[ "$(stat -c %u -- "$GXP_REHEARSAL_AFTER_DUMP")" == "0" ]] || fail_config "GXP_REHEARSAL_AFTER_DUMP must be root-owned"
    hook_mode="$(stat -c %a -- "$GXP_REHEARSAL_AFTER_DUMP")"
    [[ ! "${hook_mode: -2:1}" =~ [2367] && ! "${hook_mode: -1}" =~ [2367] ]] || fail_config "GXP_REHEARSAL_AFTER_DUMP must not be group/world-writable"
fi
for tool in docker openssl base64 flock date stat mktemp timeout dd sync df sha256sum ln truncate; do
    command -v -- "$tool" >/dev/null 2>&1 || fail_config "missing tool: $tool"
done

# ---------------------------------------------------------------- 0  one run at a time
mkdir -p -- "$(dirname -- "$GXP_LOCK_FILE")"
exec 9<> "$GXP_LOCK_FILE"
if ! flock -n 9; then
    exit 0
fi
SAID="$(head -c 4096 <&9)"

# ---------------------------------------------------------------- the updater's own state
# beside the lock, in memory: on a full disk no run could begin otherwise
rm -rf -- "$GXP_LOCK_FILE".work.*          # of runs that were killed
WORK="$(mktemp -d -- "$GXP_LOCK_FILE.work.XXXXXX")"
export TMPDIR="$WORK"
at_exit() {
    printf '%s' "$SAYS" > "$GXP_LOCK_FILE" || true
    rm -rf -- "$WORK"
}
trap at_exit EXIT

# what the updater's OWN previous state says (root 0600 — the exchange mirror is
# never read back: the app could have replaced it). Tolerant: an
# unreadable value is "not known".
LAST_REQUESTED_AT=""
CURRENT_IMAGE=""
STATE_IMAGE=""
CURRENT_IMAGE_ID=""
ROLLED_BACK_VERSION=""
CURRENT_VERSION=""
PREVIOUS_IMAGE=""
TRUSTED_KEYS=""
TRUSTED_KEYS_VERSION=""
FILE_KEYS="" NEW_KEYS=""
RUNNING_BACKUP=""   # the dump of an attempt that was cut off
PHASE="" RESUMES=0 NEW_IMAGE="" NEW_IMAGE_ID="" HISTORY_BEFORE="" BACKUP_CLOCK="" FAILURE="" HEALTH_MESSAGE=""
REQUEST_ID=""       # of a request that lies there unchanged, whatever it is
ATTEMPT_AT="" REQUESTED_AT="" ATTEMPTED_VERSION="" BACKUP_FILE=""
cut_off=0
# own FIELD REGEX → its value, or nothing
own() {
    local value
    value="$(optional_string_field "$GXP_STATE_FILE" "$1" 2>/dev/null || true)"
    [[ ! "$value" =~ $2 ]] || printf '%s' "$value"
}
if [[ -f "$GXP_STATE_FILE" ]]; then
    release_backups
    if [[ "$(optional_string_field "$GXP_STATE_FILE" outcome 2>/dev/null || true)" == in-progress ]]; then
        cut_off=1
        RUNNING_BACKUP="$(own backupFile "$RE_BACKUP")"
        PHASE="$(own phase "$RE_PHASE")"
        RESUMES="$(number_field "$GXP_STATE_FILE" resumes || printf 0)"
        ATTEMPT_AT="$(own lastAttemptAt "$RE_INSTANT")"
        ATTEMPTED_VERSION="$(own attemptedVersion "$RE_VERSION")"
        NEW_IMAGE="$(own newImage "$RE_ARTIFACT")"
        NEW_IMAGE_ID="$(own newImageId "$RE_IMAGE_ID")"
        HISTORY_BEFORE="$(own historyBefore "$RE_SHA256")"
        BACKUP_CLOCK="$(own backupClock "$RE_BACKUP_CLOCK")"
        FAILURE="$(own failure "$RE_CODE")"
    fi
    LAST_REQUESTED_AT="$(optional_string_field "$GXP_STATE_FILE" lastRequestedAt 2>/dev/null || true)"
    [[ "$LAST_REQUESTED_AT" =~ $RE_INSTANT ]] && to_epoch "$LAST_REQUESTED_AT" >/dev/null || LAST_REQUESTED_AT=""
    CURRENT_VERSION="$(optional_string_field "$GXP_STATE_FILE" currentVersion 2>/dev/null || true)"
    [[ "$CURRENT_VERSION" =~ $RE_VERSION ]] || CURRENT_VERSION=""
    STATE_IMAGE="$(optional_string_field "$GXP_STATE_FILE" currentImage 2>/dev/null || true)"
    [[ "$STATE_IMAGE" =~ $RE_ARTIFACT ]] || STATE_IMAGE=""
    ROLLED_BACK_VERSION="$(optional_string_field "$GXP_STATE_FILE" rolledBackVersion 2>/dev/null || true)"
    [[ "$ROLLED_BACK_VERSION" =~ $RE_VERSION ]] || ROLLED_BACK_VERSION=""
    PREVIOUS_IMAGE="$(optional_string_field "$GXP_STATE_FILE" previousImage 2>/dev/null || true)"
    [[ "$PREVIOUS_IMAGE" =~ $RE_ARTIFACT ]] || PREVIOUS_IMAGE=""
    # the rotated trust set: both lines or neither. Whether OpenSSL can read the keys is asked before they are used, not
    # here: a set dropped because that fails for a moment would be lost with the next write, and a stolen key trusted again
    TRUSTED_KEYS="$(optional_string_field "$GXP_STATE_FILE" trustedKeys 2>/dev/null || true)"
    TRUSTED_KEYS_VERSION="$(optional_string_field "$GXP_STATE_FILE" trustedKeysVersion 2>/dev/null || true)"
    if [[ -z "$TRUSTED_KEYS" || -z "$TRUSTED_KEYS_VERSION" ]] || ! [[ "$TRUSTED_KEYS_VERSION" =~ $RE_VERSION && "$TRUSTED_KEYS" =~ $RE_KEY_SET ]]; then
        TRUSTED_KEYS=""
        TRUSTED_KEYS_VERSION=""
    fi
fi

prune_backups "$RUNNING_BACKUP"

# where the app gets to see the state. The staging directory for the mirror is
# the volume's parent, which Docker owns as root; without a safe one nothing is
# mirrored, but only a request makes that an error.
EXCHANGE="$(docker volume inspect -f '{{.Mountpoint}}' -- "${GXP_COMPOSE_PROJECT}_gxp-updates" 2>/dev/null || true)"
EXCHANGE_STAGE=""
exchange_error=""
if [[ -z "$EXCHANGE" || -L "$EXCHANGE" || ! -d "$EXCHANGE" ]]; then
    exchange_error=missing
else
    EXCHANGE_STAGE="$(dirname -- "$EXCHANGE")"
    stage_mode="$(stat -c %a -- "$EXCHANGE_STAGE")"
    if [[ -L "$EXCHANGE_STAGE" || ! -d "$EXCHANGE_STAGE" || "$(stat -c %u -- "$EXCHANGE_STAGE")" != "0" ]]; then
        exchange_error="exchange parent directory is not a root-owned directory"
    elif [[ "${stage_mode: -2:1}" =~ [2367] || "${stage_mode: -1}" =~ [2367] ]]; then
        exchange_error="exchange parent directory is group/world-writable"
    elif [[ "$(stat -c %d -- "$EXCHANGE_STAGE")" != "$(stat -c %d -- "$EXCHANGE")" ]]; then
        exchange_error="exchange directory is a separate mount — cannot rename into it"
    fi
fi
[[ -z "$exchange_error" ]] || EXCHANGE=""

# ---------------------------------------------------------------- an attempt that was cut off comes first, whatever else is missing
if [[ $cut_off -eq 1 ]]; then
    CURRENT_IMAGE="$STATE_IMAGE"
    BACKUP_FILE="$RUNNING_BACKUP"
    resume_attempt
fi
drop_spares                                # of a run that was killed right after its last write
refresh_mirror "$WORK/mirror.json"

# ---------------------------------------------------------------- 1  the trust set, then the request
[[ -r "$GXP_PUBLIC_KEYS" ]] || fail_config "public key set not readable"
FILE_KEYS="$(pem_tokens "$GXP_PUBLIC_KEYS")" || fail_config "public key set is not 1..$MAX_KEYS distinct Ed25519 PUBLIC KEY blocks"
[[ -z "$TRUSTED_KEYS" ]] || valid_key_set "$TRUSTED_KEYS" || fail_config "the rotated keys in $GXP_STATE_FILE cannot be read"
# the effective trust set: a rotation the shadow remembers beats the installed file
# (a retired key stays retired even after install.sh copied an older resource again)
EFFECTIVE_KEYS="${TRUSTED_KEYS:-$FILE_KEYS}"
if [[ "$exchange_error" == "missing" ]]; then
    log_lasting "volume ${GXP_COMPOSE_PROJECT}_gxp-updates not found — nothing to do"
    exit 0
fi
[[ -z "$exchange_error" ]] || fail_config "$exchange_error"
DESIRED="$EXCHANGE/$DESIRED_FILE"
if [[ ! -e "$DESIRED" && ! -L "$DESIRED" ]]; then
    exit 0
fi

# ---------------------------------------------------------------- 2  the desired file (hostile), read exactly once
ATTEMPT_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
REQUESTED_AT=""
ATTEMPTED_VERSION=""

# a handled request ends here, before anything else is asked or written: known
# by its requestedAt alone, and only equality counts. The state repeats the
# very text of the request, so the app finds its own again.
SNAPSHOT="$WORK/desired.json"
snapshot_ok=1
snapshot_file "$DESIRED" "$SNAPSHOT" || snapshot_ok=0
REQUEST_ID="$(if [[ $snapshot_ok -eq 1 ]]; then cat -- "$SNAPSHOT"; else stat -c '%F %i %s %Y' -- "$DESIRED" 2>/dev/null; fi | sha256sum | cut -c1-12 || true)"
if [[ $snapshot_ok -eq 1 ]]; then
    REQUESTED_AT="$(checked "$SNAPSHOT" requestedAt "$RE_INSTANT" || true)"
    if [[ -n "$REQUESTED_AT" ]] && ! to_epoch "$REQUESTED_AT" >/dev/null; then
        REQUESTED_AT=""
    fi
    if [[ -n "$REQUESTED_AT" && "$REQUESTED_AT" == "$LAST_REQUESTED_AT" ]]; then
        exit 0
    fi
fi

# the effective image right now = what a rollback returns to; read before any state is written
CURRENT_IMAGE="$(compose config 2>/dev/null | app_image_of_config || true)"
[[ "$CURRENT_IMAGE" =~ $RE_ARTIFACT ]] || fail_config --code compose-config "cannot read the app image from compose (is every variable compose.yaml requires in $GXP_COMPOSE_DIR/.env?)"
[[ $snapshot_ok -eq 1 ]] || finish malformed false ""

ATTEMPTED_VERSION="$(checked "$SNAPSHOT" version "$RE_VERSION" || true)"
desired_ok=1
[[ "$(line_count "$SNAPSHOT")" == "12" ]] || desired_ok=0
[[ "$(number_field "$SNAPSHOT" schemaVersion || true)" == "1" ]] || desired_ok=0
[[ -n "$REQUESTED_AT" && -n "$ATTEMPTED_VERSION" ]] || desired_ok=0
checked "$SNAPSHOT" artifactRef "$RE_ARTIFACT" >/dev/null || desired_ok=0
checked "$SNAPSHOT" sha256 "$RE_SHA256" >/dev/null || desired_ok=0
REQUESTED_BY="$(checked "$SNAPSHOT" requestedBy "$RE_CODE" || true)"
[[ "$REQUESTED_BY" == "auto" || "$REQUESTED_BY" == "manual" ]] || desired_ok=0
APPLY_NOT_BEFORE="$(checked "$SNAPSHOT" applyNotBefore "$RE_INSTANT" || true)"
NOT_BEFORE_EPOCH=""
if [[ -n "$APPLY_NOT_BEFORE" ]]; then
    NOT_BEFORE_EPOCH="$(to_epoch "$APPLY_NOT_BEFORE")" || desired_ok=0
else
    desired_ok=0
fi
APPLY_WINDOW="$(number_field "$SNAPSHOT" applyWindowSeconds || true)"
[[ -n "$APPLY_WINDOW" && "$APPLY_WINDOW" -ge 1 && "$APPLY_WINDOW" -le 86400 ]] || desired_ok=0
MANIFEST_B64="$(checked "$SNAPSHOT" manifest "$RE_BASE64" || true)"
SIGNATURE_B64="$(checked "$SNAPSHOT" signature "$RE_BASE64" || true)"
[[ -n "$MANIFEST_B64" && -n "$SIGNATURE_B64" ]] || desired_ok=0
if [[ $desired_ok -ne 1 ]]; then
    finish malformed false ""
fi

# the window: outside it the app's reconcile job moves the time
NOW_EPOCH="$(date -u +%s)"
if (( NOW_EPOCH < NOT_BEFORE_EPOCH || NOW_EPOCH >= NOT_BEFORE_EPOCH + APPLY_WINDOW )); then
    exit 0
fi

# ---------------------------------------------------------------- 3  verify with OpenSSL (the trust root)
if ! printf '%s' "$MANIFEST_B64" | base64 -d > "$WORK/manifest.json" 2>/dev/null; then
    finish malformed false ""
fi
if ! printf '%s' "$SIGNATURE_B64" | base64 -d > "$WORK/manifest.sig" 2>/dev/null; then
    finish malformed false ""
fi
if [[ "$(stat -c %s -- "$WORK/manifest.sig")" != "64" ]]; then
    finish invalid-signature false ""
fi
SIGNER=""
if ! verify_any "$WORK/manifest.json" "$WORK/manifest.sig" "$EFFECTIVE_KEYS"; then
    finish invalid-signature false ""
fi

# ---------------------------------------------------------------- 4  the verified manifest is the only source of truth
manifest_ok=1
lines="$(line_count "$WORK/manifest.json")"
[[ "$lines" == "8" || "$lines" == "9" || "$lines" == "10" ]] || manifest_ok=0
[[ "$(number_field "$WORK/manifest.json" schemaVersion || true)" == "1" ]] || manifest_ok=0
CHANNEL="$(checked "$WORK/manifest.json" channel "$RE_CHANNEL" || true)"
VERSION="$(checked "$WORK/manifest.json" version "$RE_VERSION" || true)"
ARTIFACT="$(checked "$WORK/manifest.json" artifactRef "$RE_ARTIFACT" || true)"
SHA="$(checked "$WORK/manifest.json" sha256 "$RE_SHA256" || true)"
checked "$WORK/manifest.json" publishedAt "$RE_INSTANT" >/dev/null || manifest_ok=0
# the optional lines: minimumFromVersion, trustedKeys — exactly (lines − 8) of them must be present
optional_lines=0
MINIMUM=""
if raw_field "$WORK/manifest.json" minimumFromVersion >/dev/null 2>&1; then
    optional_lines=$((optional_lines + 1))
    MINIMUM="$(checked "$WORK/manifest.json" minimumFromVersion "$RE_VERSION")" || manifest_ok=0
fi
keys_ok=1
if raw_field "$WORK/manifest.json" trustedKeys >/dev/null 2>&1; then
    optional_lines=$((optional_lines + 1))
    NEW_KEYS="$(checked "$WORK/manifest.json" trustedKeys "$RE_KEY_SET" || true)"
    # a set must parse, must contain the key that signed this very manifest (retiring one's own signer is a
    # mistake), and a changed set must be signed by a dormant key of the current one
    if ! [[ -n "$NEW_KEYS" ]] || ! valid_key_set "$NEW_KEYS"; then
        manifest_ok=0
    elif ! rotation_allowed "$EFFECTIVE_KEYS" "$NEW_KEYS" "$SIGNER"; then
        keys_ok=0
    fi
fi
[[ "$optional_lines" == "$((lines - 8))" ]] || manifest_ok=0
[[ -n "$CHANNEL" && -n "$VERSION" && -n "$ARTIFACT" && -n "$SHA" ]] || manifest_ok=0
if [[ $manifest_ok -ne 1 ]]; then
    finish malformed false ""
fi
[[ $keys_ok -eq 1 ]] || finish malformed false keys-refused
ATTEMPTED_VERSION="$VERSION"
if [[ "$CHANNEL" != "$GXP_CHANNEL" ]]; then
    finish wrong-channel false ""
fi
if [[ -n "$CURRENT_VERSION" ]] && ! is_newer "$VERSION" "$CURRENT_VERSION"; then
    finish downgrade-refused false ""
fi
if [[ -n "$MINIMUM" ]] && { [[ -z "$CURRENT_VERSION" ]] || ! version_le "$MINIMUM" "$CURRENT_VERSION"; }; then
    finish minimum-from-version-not-met false ""
fi
# the app does not ask for it again by itself either, unless it could not read
# state.json; a person may
if [[ "$REQUESTED_BY" == "auto" && "$VERSION" == "$ROLLED_BACK_VERSION" ]]; then
    finish already-rolled-back false ""
fi
# rotation: a set signed by a dormant key and NEWER than the remembered one replaces it — persisted with the next
# state write, whatever the outcome of the apply (trust is not tied to the swap succeeding). Another set that is not
# newer (a replay, or a rotation signed with too low a version) ends the attempt: nobody may take it for done.
if [[ -n "$NEW_KEYS" ]] && may_rotate "$EFFECTIVE_KEYS" "$SIGNER"; then
    if [[ -z "$TRUSTED_KEYS_VERSION" ]] || ! version_le "$VERSION" "$TRUSTED_KEYS_VERSION"; then
        TRUSTED_KEYS="$NEW_KEYS"
        TRUSTED_KEYS_VERSION="$VERSION"
        log "trust set rotated by version=$VERSION keys=$(( $(printf '%s' "$NEW_KEYS" | tr -cd ',' | wc -c) + 1 ))"
    elif [[ "$NEW_KEYS" != "$EFFECTIVE_KEYS" ]]; then
        finish malformed false keys-outdated
    fi
fi
# a ref that already carries a digest must carry THIS one
PINNED="$(pinned_ref "$ARTIFACT" "$SHA")" || finish artifact-mismatch false ""

# ---------------------------------------------------------------- 5  in-progress, before any side effect
PREVIOUS_IMAGE="$CURRENT_IMAGE"
BACKUP_FILE=""
enter prepare
log "applying version=$VERSION"
{ reserve "$GXP_STATE_FILE" && reserve "$GXP_COMPOSE_DIR/.env"; } 2>/dev/null || finish disk-full false ""

# ---------------------------------------------------------------- 6  room for the image and the dump
mkdir -p -m 0700 -- "$GXP_BACKUP_DIR" 2>/dev/null && chown root:root -- "$GXP_BACKUP_DIR" && chmod 0700 -- "$GXP_BACKUP_DIR" \
    || finish backup-failed false ""
# the exchange volume lies where Docker keeps its data
enough_space "$EXCHANGE" && enough_space "$GXP_BACKUP_DIR" || finish disk-full false ""

# ---------------------------------------------------------------- 7  pull by digest and pin
# Production: the manifest's sha256 is the REGISTRY MANIFEST DIGEST; pulling
# `ref@sha256:<digest>` makes Docker itself refuse anything else, and the
# digest-pinned ref is what .env carries from now on. The local image ID
# (config digest under graphdriver, manifest digest under containerd — the
# store decides) is recorded in the updater's own state, never compared.
if [[ -n "$GXP_REHEARSAL_LOCAL_IMAGE" ]]; then
    # REHEARSAL ONLY (refused under systemd): a local tag has no registry
    # digest, so sha256 is compared against the local image ID instead.
    PINNED="$ARTIFACT"
    docker image inspect -- "$PINNED" >/dev/null 2>&1 || finish pull-failed false ""
    IMAGE_ID="$(docker image inspect -f '{{.Id}}' -- "$PINNED" 2>/dev/null || true)"
    [[ "$IMAGE_ID" == "sha256:$SHA" ]] || finish artifact-mismatch false ""
else
    if ! pull_image "$PINNED"; then                            # bounded by GXP_PULL_TIMEOUT
        # offline (or timed out): the digest-pinned ref may already be known locally
        if ! docker image inspect -- "$PINNED" >/dev/null 2>&1; then
            [[ -z "$PULL_ERROR" ]] || log "the registry refuses the download: the login in ${DOCKER_CONFIG:-the Docker configuration} is missing, wrong or expired (docker login)"
            finish pull-failed false "$PULL_ERROR"
        fi
    fi
    IMAGE_ID="$(docker image inspect -f '{{.Id}}' -- "$PINNED" 2>/dev/null || true)"
    [[ "$IMAGE_ID" =~ $RE_IMAGE_ID ]] || finish artifact-mismatch false ""
fi
NEW_IMAGE="$PINNED"
NEW_IMAGE_ID="$IMAGE_ID"
log "image id=$IMAGE_ID"

# ---------------------------------------------------------------- 8  dump, as late as possible: what changes after it is lost in a restore
HISTORY_BEFORE="$(schema_history)" || finish backup-failed false ""
BACKUP_CLOCK="$(boot_clock)"
BACKUP_FILE="pre-update-$VERSION-$(date -u +%Y%m%dT%H%M%SZ).dump"
if ! [[ "$BACKUP_FILE" =~ $RE_BACKUP ]] || ! dump_database "$GXP_BACKUP_DIR/$BACKUP_FILE"; then
    BACKUP_FILE=""
    finish backup-failed false ""
fi
prune_backups "$BACKUP_FILE"
if [[ -n "$GXP_REHEARSAL_AFTER_DUMP" ]]; then
    bash -- "$GXP_REHEARSAL_AFTER_DUMP" || true
fi

# ---------------------------------------------------------------- 9  swap
enter swap && has_spare "$GXP_STATE_FILE" && has_spare "$GXP_COMPOSE_DIR/.env" && keep_backup \
    || finish disk-full false ""                                       # from now on no run deletes this dump
set_image "$NEW_IMAGE" || finish disk-full false ""
try_new_version                                                        # step 10
roll_back                                                              # steps 11 and 12

#!/usr/bin/env bash
# run-mocked.sh — whole runs of gxp-updater.sh with a mocked `docker`: what it
# remembers, what it refuses and what the app reads afterwards. The real
# containers are the rehearsals' part.
#
#   bash backend/updater/test/run-mocked.sh
#
# The script insists on root. As a normal user this runs as root of its own
# user namespace, or through sudo where that is not allowed (GitHub's runners).
set -euo pipefail
export LC_ALL=C

if [[ $EUID -ne 0 ]]; then
    if unshare -r true 2>/dev/null; then exec unshare -r -- bash "$0" "$@"; fi
    exec sudo -n -- bash "$0" "$@"
fi

TEST_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
UPDATER="$TEST_DIR/../gxp-updater.sh"
BACKEND_DIR="$(cd -- "$TEST_DIR/../.." && pwd -P)"
REPO_DIR="$(cd -- "$BACKEND_DIR/.." && pwd -P)"
GXP_UPDATER_LIBRARY_ONLY=1
# shellcheck source=../gxp-updater.sh
source "$UPDATER"
unset GXP_UPDATER_LIBRARY_ONLY
# shellcheck source=desired-lib.sh
source "$TEST_DIR/desired-lib.sh"

ROOT="$(mktemp -d)"
trap 'rm -rf -- "${ROOT:?}"' EXIT
OLD=gxp-backend:old
REF=registry.example.com/gxp-backend
SHA="$(printf 'b%.0s' {1..64})"

failures=0
checks=0
assert_eq() { # LABEL EXPECTED ACTUAL
    checks=$((checks + 1))
    if [[ "$2" != "$3" ]]; then
        printf 'FAIL %s: %s: expected [%s] got [%s]\n' "$CASE" "$1" "$2" "$3"
        failures=$((failures + 1))
    fi
}

# ---------------------------------------------------------------- the mocks
mkdir -p -- "$ROOT/bin"
# An image is healthy unless its reference contains "broken"; one that contains
# "migrates" changes the schema history when it starts, "drops" removes it.
# $BOX/database holds what is asked of the database. Everything that comes out
# of it carries a guest's name on stderr, as an error of PostgreSQL would.
cat > "$ROOT/bin/docker" <<'EOF'
#!/usr/bin/env bash
printf 'docker %s\n' "${*//$'\n'/ }" >> "$BOX/calls"
image="$(sed -n 's/^GXP_IMAGE=//p' "$BOX/compose/.env")"
db="$BOX/database"
broken() { [[ " $BROKEN " == *" $1 "* ]]; }
unhealthy() { [[ "$image" == *broken* ]] || { broken old-image && [[ ! -e "$db/restored" ]]; }; }
[[ "$*" != *' exec '* ]] || echo 'ERROR: Familie Geheim' >&2
case "$*" in
    'volume inspect'*) ! broken volume || exit 1; printf '%s\n' "$BOX/volume/_data" ;;
    'pull '*) ! broken network ;;
    'image inspect -f'*) printf 'sha256:%064d\n' 1 ;;
    'image inspect'*) ! broken network ;;
    'inspect -f {{.State.Restarting}}'*) if unhealthy; then echo true; else echo false; fi ;;
    *' config') ! broken compose || exit 1; printf 'services:\n  app:\n    image: %s\n' "$image" ;;
    *' up -d'*)
        [[ -e "$BOX/state-at-swap" ]] || cp -- "$BOX/own/state.json" "$BOX/state-at-swap"
        touch "$db/app-runs"
        [[ "$image" != *migrates* ]] || echo '2|22|t' >> "$db/history"
        [[ "$image" != *drops* ]] || rm -f -- "$db/history" ;;
    *' stop app') ! broken stop || exit 1; rm -f -- "$db/app-runs" ;;
    *pg_dump*) ! broken database || exit 1; cp -- "$db/history" "$db/dumped"; echo PGDMP Familie Geheim ;;
    *'pg_restore -f /dev/null') cat > /dev/null; ! broken dump ;;
    *' bash -o pipefail -c '*)
        cat > "$db/restore-input"
        [[ ! -e "$db/app-runs" ]] || touch "$db/restored-under-a-running-app"
        echo 'Familie Geheim'
        ! broken restore || exit 3
        ! broken commit || exit 0
        cp -- "$db/dumped" "$db/history"
        touch "$db/restored"
        echo committed ;;
    *pg_terminate_backend*) echo 0 > "$db/sessions" ;;
    *pg_stat_activity*) cat -- "$db/sessions" ;;
    *'version, checksum'*) cat -- "$db/history" ;;
    *psql*) echo t ;;
    *'ps -q app') echo c0ffee ;;
esac
EOF
cat > "$ROOT/bin/df" <<'EOF'
#!/bin/sh
echo Avail
if [ "$BROKEN" = disk ]; then echo 3145727; else echo 3145728; fi
EOF
printf '#!/bin/sh\n' > "$ROOT/bin/sleep"
for tool in sync mv; do
    printf '#!/bin/sh\necho "%s $*" >> "$BOX/calls"\nexec %s "$@"\n' "$tool" "$(command -v "$tool")" > "$ROOT/bin/$tool"
done
chmod 0755 -- "$ROOT/bin/"*

# ---------------------------------------------------------------- the box
CASE=""
new_box() { # NAME — runs 1.0.0, has never seen a request
    CASE="$1"
    BOX="$ROOT/${1// /-}"
    EXCHANGE="$BOX/volume/_data"
    EXCHANGE_STAGE="$BOX/volume"
    mkdir -p -- "$EXCHANGE" "$BOX/compose" "$BOX/database"
    echo '1|11|t' > "$BOX/database/history"
    echo 0 > "$BOX/database/sessions"
    : > "$BOX/compose/compose.yaml"
    printf 'GXP_TLS_HOST=localhost\nGXP_IMAGE=%s\n' "$OLD" > "$BOX/compose/.env"
    GXP_STATE_FILE="$BOX/own/state.json" seed_shadow 1.0.0 "$OLD"
}
run() { # [ENV=VALUE...] → RC, LOG; BROKEN: what fails, see the mocks
    : > "$BOX/calls"
    rm -f -- "$BOX/state-at-swap" "$BOX/database/restored"
    RC=0
    LOG="$(env PATH="$ROOT/bin:$PATH" BOX="$BOX" BROKEN= GXP_CHANNEL=stable GXP_COMPOSE_DIR="$BOX/compose" \
        GXP_BACKUP_DIR="$BOX/backups" GXP_STATE_FILE="$BOX/own/state.json" GXP_LOCK_FILE="$BOX/lock" \
        GXP_PUBLIC_KEYS="$TEST_PUBLIC_KEY" GXP_HEALTH_TIMEOUT=1 GXP_HEALTH_HOLD=0 "$@" timeout 60 bash "$UPDATER" 2>&1)" || RC=$?
    assert_eq "no guest's name in the log" no "$([[ "$LOG" == *Geheim* ]] && echo yes || echo no)"
}
ask() { # VERSION REQUESTED-AT [IMAGE [APPLY-NOT-BEFORE]]
    write_desired "$1" "${3:-$REF:$1}" "$SHA" "${4:-$(utc -60)}" "$2"
}
own() { optional_string_field "$BOX/own/state.json" "$1" || printf 'unreadable'; }
seen() { optional_string_field "$EXCHANGE/state.json" "$1" 2>/dev/null || printf 'unreadable'; }   # by the app
env_image() { sed -n 's/^GXP_IMAGE=//p' "$BOX/compose/.env"; }
calls() { grep -c -- "$1" "$BOX/calls" || true; }
starts() { calls '^docker compose .* up -d'; }
backups() { ls -A -- "$BOX/backups" 2>/dev/null | tr '\n' ' ' | sed 's/ $//'; }
steps() { # what happened to image, database and app, in this order
    sed -nE 's/^docker pull .*/pull/p; s/.* pg_dump .*/dump/p; s/.* pg_restore -f \/dev\/null$/read/p; s/.* up -d .*/start/p
        s/.* stop app$/stop/p; s/.* bash -o pipefail -c .*/restore/p; s/.*pg_terminate_backend.*/terminate/p; s/.*version, checksum.*/history/p' \
        "$BOX/calls" | tr '\n' ' ' | sed 's/ $//'
}
R1=2026-09-01T10:00:00Z R2=2026-09-01T10:00:01Z R3=2026-09-02T10:00:00Z

# ---------------------------------------------------------------- which requests count
new_box "applied once"
ask 1.0.1 $R2
run
assert_eq "outcome" "0 applied" "$RC $(seen outcome)"
assert_eq "lastRequestedAt is the text of the request" $R2 "$(seen lastRequestedAt)"
assert_eq "nothing was rolled back" "" "$(seen rolledBackVersion)"
assert_eq "one start" 1 "$(starts)"
before="$(cat "$BOX/own/state.json")"
run
assert_eq "the same request again: no start" 0 "$(starts)"
assert_eq "…and nothing written" "$before" "$(cat "$BOX/own/state.json")"
run BROKEN=compose
assert_eq "a handled request does not even need a readable compose file" "0 applied" "$RC $(seen outcome)"
ask 1.0.2 $R1
run
assert_eq "a request with an EARLIER time counts: the clock went back" "applied 1.0.2 $R1" \
    "$(seen outcome) $(seen currentVersion) $(seen lastRequestedAt)"

new_box "moved request"
ask 1.0.1 $R1 "" "$(utc 3600)"
run
assert_eq "too early: nothing happens" "0 unreadable" "$(starts) $(seen outcome)"
ask 1.0.1 $R1 "" "$(utc -10800)"
run
assert_eq "too late: nothing happens" "0 unreadable" "$(starts) $(seen outcome)"
ask 1.0.1 $R1
run
assert_eq "same request, new applyNotBefore: runs" "1 applied" "$(starts) $(seen outcome)"
ask 1.0.1 $R1 "" "$(utc -50)"
run
assert_eq "…once, wherever the app moves it to afterwards" 0 "$(starts)"

# ---------------------------------------------------------------- failures before the swap
for failure in "disk disk-full" "network pull-failed" "database backup-failed" "dump backup-failed"; do
    read -r cause outcome <<< "$failure"
    new_box "$cause $outcome"
    ask 1.0.1 $R1
    since="$(date +%s)"
    run BROKEN="$cause"
    assert_eq "outcome" "0 $outcome" "$RC $(seen outcome)"
    assert_eq "attemptedVersion" 1.0.1 "$(seen attemptedVersion)"
    assert_eq "lastRequestedAt" $R1 "$(seen lastRequestedAt)"
    assert_eq "updatedAt is the time of the failure" yes "$( (( $(to_epoch "$(seen updatedAt)") >= since )) && echo yes)"
    assert_eq "never swapped" "0 $OLD" "$(starts) $(env_image)"
    assert_eq "no dump, whole or half, and none named" "" "$(backups)$(seen backupFile)"
    [[ "$cause" != disk ]] || assert_eq "too little space: nothing is even downloaded" "" "$(steps)"
    DESIRED_BY=auto ask 1.0.1 $R2
    run
    assert_eq "a new request tries again" applied "$(seen outcome)"
done
new_box "no backup directory"
ask 1.0.1 $R1
: > "$BOX/file"
run GXP_BACKUP_DIR="$BOX/file/backups"
assert_eq "outcome" "0 backup-failed" "$RC $(seen outcome)"

new_box "schema history unreadable"
rm -f -- "$BOX/database/history"
ask 1.0.1 $R1
run
assert_eq "no swap that could not be judged afterwards" "0 backup-failed" "$(starts) $(seen outcome)"

# ---------------------------------------------------------------- the dump
new_box "dump"
mkdir -p -m 0755 -- "$BOX/backups"
ask 1.0.1 $R1
run
assert_eq "the running app is left alone until the dump is good" "pull history dump read start" "$(steps)"
dump="$(backups)"
assert_eq "one dump, named in the state" "yes $dump" "$([[ "$dump" =~ $RE_BACKUP ]] && echo yes) $(seen backupFile)"
assert_eq "…already when the swap begins" "in-progress $dump" \
    "$(string_field "$BOX/state-at-swap" outcome) $(string_field "$BOX/state-at-swap" backupFile)"
assert_eq "for root only, whatever the directory was before" "700 600" "$(stat -c %a -- "$BOX/backups" "$BOX/backups/$dump" | tr '\n' ' ' | sed 's/ $//')"
assert_eq "without what the box loads again" 1 "$(calls "pg_dump .*--exclude-table-data=transit_\\* --exclude-table-data=surroundings_tile")"

days_ago() { date -u -d "-$1 days" +%Y%m%dT%H%M%SZ; }
new_box "old dumps"
mkdir -p -- "$BOX/backups/pre-update-1.0.0-$(days_ago 90).dump"
cd -- "$BOX/backups"
own_dump() { printf 'pre-update-%s-%s.dump' "$1" "$(days_ago "$2")"; }
touch -- "$(own_dump 1.0.9 29)" "$(own_dump 1.0.8-rc.1 31)" "$(own_dump 1.0.7 1).partial" \
    "$(own_dump 1.0.6 90).bak" "my-$(own_dump 1.0.6 90)" "pre-update-by-hand.dump" "gxp-backup.dump"
ln -s -- "$BOX/compose/.env" "$(own_dump 1.0.5 80)"
expected="$(ls -A | grep -v -e 1.0.8-rc.1 -e 1.0.7)"
run
assert_eq "without any request: too old or half written goes, nobody else's file" "$expected" "$(ls -A)"
rm -rf -- "$BOX/backups/"*
for day in 1 2 3 4 5 6 7; do touch -d "-$((8 - day)) days" -- "$(own_dump 1.0.9 "$day")"; done
expected="$(for day in 5 4 3 2 1; do own_dump 1.0.9 "$day"; echo; done)"
run
assert_eq "the newest five by the time in their name" "$expected" "$(ls -A)"
ask 1.0.1 $R1
run
assert_eq "a new one takes the place of the oldest" "5 0 1" "$(ls -A | wc -l) $(ls -A | grep -c -- "$(days_ago 5 | cut -c1-8)") $(ls -A | grep -c 'pre-update-1.0.1-')"
running="$(own_dump 1.0.1 40)"
touch -- "$running"
sed -i "s/\"outcome\": \".*\"/\"outcome\": \"in-progress\"/; s/\"backupFile\": .*,/\"backupFile\": \"$running\",/" "$BOX/own/state.json"
run GXP_KEEP_BACKUPS=1
assert_eq "never the one of an attempt that was cut off" "$running" "$(ls -A)"
run GXP_KEEP_BACKUPS=6
assert_eq "more than five cannot be configured" 2 "$RC"
cd -- "$ROOT"

# ---------------------------------------------------------------- the way back
new_box "database unchanged"
ask 1.0.1 $R1 "$REF:broken"
run
assert_eq "the old image is enough, once the new app has let go of the database" "rolled-back pull history dump read start stop history start" \
    "$(seen outcome) $(steps)"

new_box "sessions stay open"
echo 3 > "$BOX/database/sessions"
ask 1.0.1 $R1 "$REF:broken"
run
assert_eq "they are ended before anything is compared" "rolled-back start stop terminate history start" \
    "$(seen outcome) $(steps | sed 's/.*read //')"

for image in broken-migrates broken-drops; do
    new_box "$image"
    ask 1.0.1 $R1 "$REF:$image"
    run
    assert_eq "restored at once" "rolled-back-with-restore 1.0.1 $OLD start stop history stop restore history start" \
        "$(seen outcome) $(seen rolledBackVersion) $(env_image) $(steps | sed 's/.*read //')"
    assert_eq "from this attempt's dump" same "$(cmp -s -- "$BOX/database/restore-input" "$BOX/backups/$(seen backupFile)" && echo same)"
done

new_box "old image unhealthy, too"
ask 1.0.1 $R1 "$REF:broken"
run BROKEN=old-image
assert_eq "restored then" "rolled-back-with-restore start stop history start stop restore history start" \
    "$(seen outcome) $(steps | sed 's/.*read //')"
assert_eq "never under a running app" no "$([[ -e "$BOX/database/restored-under-a-running-app" ]] && echo yes || echo no)"

for cause in restore commit; do
    new_box "failure of the $cause"
    ask 1.0.1 $R1 "$REF:broken-migrates"
    run BROKEN="$cause"
    assert_eq "is never called rolled back" "0 rollback-failed restore-failed 1.0.1" \
        "$RC $(seen outcome) $(seen message) $(seen rolledBackVersion)"
    assert_eq "…the old image is started on the untouched database" "$OLD 2" "$(env_image) $(starts)"
    new_box "failure of the $cause, history unchanged"
    ask 1.0.1 $R1 "$REF:broken"
    run BROKEN="old-image $cause"
    assert_eq "is never called rolled back" "rollback-failed restore-failed" "$(seen outcome) $(seen message)"
done
new_box "restore fails, database unreadable"
ask 1.0.1 $R1 "$REF:broken-drops"
run BROKEN=restore
assert_eq "the app is not started: it would set itself up as new" "rollback-failed 1" "$(seen outcome) $(starts)"
new_box "the new app cannot be stopped"
ask 1.0.1 $R1 "$REF:broken-migrates"
run BROKEN=stop
assert_eq "nothing is restored under it" "rollback-failed 0" "$(seen outcome) $(calls 'bash -o pipefail')"

# ---------------------------------------------------------------- a version that was rolled back
new_box "rolled back"
DESIRED_BY=auto ask 1.0.1 $R1 "$REF:broken"
run
assert_eq "outcome" "rolled-back 1.0.1" "$(seen outcome) $(seen rolledBackVersion)"
assert_eq "new version and old one started" 2 "$(starts)"
assert_eq "the old image is back" "$OLD" "$(env_image)"
head -c 40 "$BOX/own/state.json" > "$EXCHANGE/state.json"
DESIRED_BY=auto ask 1.0.1 $R2 "$REF:broken"
run
assert_eq "state.json cut off, the app asks again: refused" "0 already-rolled-back" "$(starts) $(seen outcome)"
assert_eq "…and the app can read which one" "1.0.1 1.0.1 $R2" "$(seen rolledBackVersion) $(seen attemptedVersion) $(seen lastRequestedAt)"
assert_eq "…nothing was downloaded" 0 "$(calls '^docker pull')"
DESIRED_BY=auto ask 1.0.2 $R3
run BROKEN=compose
assert_eq "config-failed keeps the version, leaves the request open" "2 config-failed 1.0.1 $R2" \
    "$RC $(seen outcome) $(seen rolledBackVersion) $(seen lastRequestedAt)"
assert_eq "…and names no attempt" "" "$(seen attemptedVersion)"
run BROKEN=network
assert_eq "the next higher version is tried, the old one stays noted" "pull-failed 1.0.2 1.0.1" \
    "$(seen outcome) $(seen attemptedVersion) $(seen rolledBackVersion)"
DESIRED_BY=manual ask 1.0.1 $R1
run
assert_eq "by hand it is tried again" "1 applied" "$(starts) $(seen outcome)"

# ---------------------------------------------------------------- whose release it is
new_box "other channel"
DESIRED_CHANNEL=int ask 1.0.1 $R1
run
assert_eq "a trusted key is not enough" "0 wrong-channel 1.0.1" "$(starts) $(seen outcome) $(seen attemptedVersion)"
DESIRED_CHANNEL=int ask 1.0.1 $R2
run GXP_CHANNEL=int
assert_eq "the box of that channel installs it" applied "$(seen outcome)"
for channel in "" main; do
    run GXP_CHANNEL="$channel"
    assert_eq "GXP_CHANNEL=[$channel] is refused" 2 "$RC"
done

new_box "no keys"
ask 1.0.1 $R1
run GXP_PUBLIC_KEYS="$BOX/none.pem"
assert_eq "no key file, no update" "2 0" "$RC $(starts)"

# ---------------------------------------------------------------- what the app may put into the exchange directory
for kind in directory fifo symlink huge binary; do
    new_box "desired is $kind"
    D="$EXCHANGE/desired-update.json"
    case "$kind" in
        directory) mkdir -p -- "$D/x" ;;
        fifo) mkfifo -- "$D" ;;
        symlink) ask 1.0.1 $R1; mv -- "$D" "$BOX/elsewhere.json"; ln -s -- "$BOX/elsewhere.json" "$D" ;;
        huge) truncate -s 5G -- "$D" ;;
        binary) head -c 60000 /dev/urandom > "$D"; printf '\n  "version": "$(touch %s/pwned)",\n' "$BOX" >> "$D" ;;
    esac
    run
    assert_eq "outcome" "0 malformed 0" "$RC $(seen outcome) $(starts)"
done
assert_eq "nothing was executed" no "$([[ -e "$BOX/pwned" ]] && echo yes || echo no)"

new_box "state is a directory"
mkdir -p -- "$EXCHANGE/state.json/x"
ask 1.0.1 $R1
run
assert_eq "the run goes on to the end" "0 applied $R1" "$RC $(own outcome) $(own lastRequestedAt)"
assert_eq "…and says so" yes "$([[ "$LOG" == *"could not be written for the app"* ]] && echo yes)"
assert_eq "…leaving nothing behind" _data "$(ls -A -- "$EXCHANGE_STAGE")"
for kind in fifo symlink; do
    new_box "state is $kind"
    printf 'untouched\n' > "$BOX/canary"
    if [[ "$kind" == fifo ]]; then mkfifo -- "$EXCHANGE/state.json"; else ln -s -- "$BOX/canary" "$EXCHANGE/state.json"; fi
    ask 1.0.1 $R1
    run
    assert_eq "replaced, not opened" "applied untouched" "$(seen outcome) $(cat "$BOX/canary")"
done
new_box "forged state"
ask 1.0.1 $R1
run
sed 's/1\.0\.1/0.0.1/; s/"lastRequestedAt": ".*"/"lastRequestedAt": null/' "$BOX/own/state.json" > "$EXCHANGE/state.json"
run
assert_eq "what the app claims is never read" 0 "$(starts)"
ask 1.0.0 $R2
run
assert_eq "…and does not open the way to an older version" "0 downgrade-refused" "$(starts) $(seen outcome)"

# ---------------------------------------------------------------- the order: own state before keys, volume and request
new_box "no volume"
run BROKEN=volume
assert_eq "nothing to do" 0 "$RC"
new_box "no volume, no keys"
run BROKEN=volume GXP_PUBLIC_KEYS="$BOX/none.pem"
assert_eq "without keys it stops, but after the lock" "2 yes" "$RC $([[ -e "$BOX/lock" ]] && echo yes)"

# ---------------------------------------------------------------- a power cut must not leave an empty file
new_box "synced"
ask 1.0.1 $R1
run
unsynced="$(awk '$1 == "sync" { synced[$NF] = 1 } $1 == "mv" && !synced[$(NF - 1)] { n++ } END { print n + 0 }' "$BOX/calls")"
assert_eq "every file is synced before it is renamed (own and app's state three times, dump, .env)" "0 8" "$unsynced $(calls '^mv ')"

printf 'run-mocked.sh: %d checks, %d failures\n' "$checks" "$failures"
[[ $failures -eq 0 ]]

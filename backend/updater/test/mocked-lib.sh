#!/usr/bin/env bash
# mocked-lib.sh — a box with a mocked `docker`, for run-mocked.sh and
# run-cut-off.sh. Sourced, never run; needs to be root (see there).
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
mkdir -p -- "$ROOT/bin" "$ROOT/tmp"
# An image is healthy unless its reference contains "broken"; one that contains
# "migrates" changes the schema history when it starts, "drops" removes it.
# Its ID is the checksum of its reference; $BOX/images is what `docker image ls` prints.
# $BOX/database holds what is asked of the database, and in `app` the image of the
# running container. Everything that comes out of it carries a guest's name on
# stderr, as an error of PostgreSQL would.
cat > "$ROOT/bin/docker" <<'EOF'
#!/usr/bin/env bash
source "$BOX/../bin/cut-off"
printf 'docker %s\n' "${*//$'\n'/ }" >> "$BOX/calls"
image="${GXP_IMAGE:-$(sed -n 's/^GXP_IMAGE=//p' "$BOX/compose/.env")}"
db="$BOX/database"
runs="$(cat "$db/app" 2>/dev/null)"
unhealthy() { [[ -e "$db/backoff" || "$runs" == *broken* ]] || { broken old-image && [[ ! -e "$db/restored" ]]; }; }
image_id() { printf 'sha256:%s\n' "$(printf '%s' "$1" | sha256sum | cut -c1-64)"; }
commit_restore() {
    [[ -z "$runs" ]] || touch "$db/restored-under-a-running-app"
    cp -- "$db/dumped" "$db/history"
    echo "$(( $(cat "$db/schema") + 1 ))" > "$db/schema"
    touch "$db/restored"
    rm -f -- "$db/restoring"
}
[[ "$*" != *' exec '* ]] || echo 'ERROR: Familie Geheim' >&2
case "$*" in
    *' exec -T db '*)
        ! broken away || exit 1
        ! broken away-after-start || [[ ! -e "$BOX/state-at-swap" ]] || exit 1 ;;
esac
case "$*" in
    'volume inspect'*) ! broken volume || exit 1; printf '%s\n' "$BOX/volume/_data" ;;
    'pull '*)
        if broken login; then echo 'Error response from daemon: Head "https://user:ghp_Geheim@registry.example.com/v2/": denied: denied' >&2; fi
        ! broken network ;;
    'image inspect -f'*) for ref in "${@:6}"; do image_id "$ref"; done ;;
    'image inspect'*) ! broken network ;;
    'image ls'*) cat -- "$BOX/images" 2>/dev/null ;;
    'inspect -f {{.Image}}'*) image_id "$runs" ;;
    'inspect -f {{.State.Restarting}}'*) if unhealthy; then echo "true $runs"; else echo "false $runs"; fi ;;
    *' config') ! broken compose || exit 1; printf 'services:\n  app:\n    image: %s\n' "$image" ;;
    *' up -d '*' app')
        touch "$BOX/swapped-once"
        ! broken fill || fill-disk "$BOX/own"
        ! broken clock-leaps || echo '3 days' > "$BOX/clock"
        [[ -e "$BOX/state-at-swap" ]] || cp -- "$BOX/own/state.json" "$BOX/state-at-swap"
        ! broken up || [[ "$image" == *:old ]] || exit 1
        [[ "$runs" != "$image" ]] || exit 0
        rm -f -- "$db/backoff"
        printf '%s' "$image" > "$db/app"
        "$BOX/../bin/migrate"
        case "$CUT_OFF:$image" in new-app:*:old) ;; new-app:* | old-app:*:old) cut_off ;; esac ;;
    *' stop app') ! broken stop || exit 1; rm -f -- "$db/app" "$db/backoff" ;;
    *pg_dump*)
        ! broken database || exit 1
        rm -f -- "$db/restored"
        cp -- "$db/history" "$db/dumped"
        echo PGDMP Familie Geheim ;;
    *'pg_restore -f /dev/null') cat > /dev/null; ! broken dump ;;
    *' bash -o pipefail -c '*)
        cat > "$db/restore-input"
        echo 'Familie Geheim'
        ! broken restore || exit 3
        [[ ! -e "$db/restoring" ]] || exit 3
        ! broken commit || exit 0
        if [[ "$CUT_OFF" == restoring ]]; then touch "$db/restoring"; cut_off; fi    # it goes on without its client
        if broken late; then touch "$db/restoring"; exit 124; fi
        commit_restore
        ! broken answer || exit 124
        echo committed ;;
    *pg_terminate_backend*) echo 0 > "$db/sessions" ;;
    *pg_stat_activity*) if [[ -e "$db/restoring" ]]; then commit_restore; echo 1; else cat -- "$db/sessions"; fi ;;
    *'version, checksum'*) cat -- "$db/history" ;;
    *pg_namespace*) cat -- "$db/schema" ;;
    *'SELECT 1') echo 1 ;;
    *'curl -fsk'*) [[ -n "$runs" ]] && ! unhealthy ;;
    *psql*) echo t ;;
    *'ps -q app') [[ -z "$runs" ]] || echo c0ffee ;;
esac
EOF
# what the container does when it starts
cat > "$ROOT/bin/migrate" <<'EOF'
#!/usr/bin/env bash
db="$BOX/database"
image="$(cat "$db/app" 2>/dev/null)"
[[ "$image" != *migrates* ]] || grep -q '^2|' "$db/history" || echo '2|22|t' >> "$db/history"
[[ "$image" != *drops* ]] || rm -f -- "$db/history"
EOF
# Sourced by every mock that changes something or asks for it: CUT_OFF=n ends
# the whole run with SIGKILL before the nth of these calls, `env` before the .env
# is replaced, `new-app` and `old-app` when that version has started, `restoring`
# in the middle of the restore.
cat > "$ROOT/bin/cut-off" <<'EOF'
cut_off() { pkill -KILL -s 0; sleep 9; }
broken() { [[ " $BROKEN " == *" $1 "* ]]; }
if [[ "$CUT_OFF" =~ ^[0-9]+$ ]]; then
    step=$(( $(cat "$BOX/step" 2>/dev/null || echo 0) + 1 ))
    echo $step > "$BOX/step"
    [[ $step -ne $CUT_OFF ]] || cut_off
fi
EOF
# fill-disk DIRECTORY — takes every block there; one big file alone leaves some on ext4
cat > "$ROOT/bin/fill-disk" <<'EOF'
#!/usr/bin/env bash
exec 2>/dev/null
cat /dev/zero >> "$1/filler"
n=0
while echo x > "$1/filler.$BASHPID.$n"; do n=$((n + 1)); done
true
EOF
cat > "$ROOT/bin/df" <<'EOF'
#!/bin/sh
echo Avail
if [ "$BROKEN" = disk ]; then echo 3145727; else echo 3145728; fi
EOF
# time goes by without waiting; with $BOX/clock-comes the clock is right after that
cat > "$ROOT/bin/sleep" <<'EOF'
#!/bin/sh
[ ! -e "$BOX/clock-comes" ] || rm -f -- "$BOX/clock-comes" "$BOX/clock"
EOF
# LATER=n: for the age of the dumps it is n days later; $BOX/clock: how wrong the clock is
cat > "$ROOT/bin/date" <<EOF
#!/usr/bin/env bash
if [[ -n "\$LATER" && "\$*" == *' -30 days '* ]]; then set -- -u -d "\$((LATER - 30)) days" "\${@: -1}"; fi
if [[ -e "\$BOX/clock" && "\$*" != *' -d '* ]]; then set -- -u -d "\$(cat "\$BOX/clock")" "\${@: -1}"; fi
exec $(command -v date) "\$@"
EOF
# What takes new space goes into a temporary file first: .env.tmp and .<name>.XXXXXX
# `full`: none is left, `full-after-start`: since this run has started an app,
# `full-from-swap`: since any run has.
for tool in sync mv ln truncate; do
    cat > "$ROOT/bin/$tool" <<EOF
#!/usr/bin/env bash
source "\$BOX/../bin/cut-off"
echo "$tool \$*" >> "\$BOX/calls"
case "\$*" in
    *compose/.env.tmp* | *own/.state.json.* | *compose/..env.spare.*)
        ! broken full || exit 1
        ! broken full-after-start || [[ ! -e "\$BOX/state-at-swap" ]] || exit 1
        ! broken full-from-swap || [[ ! -e "\$BOX/swapped-once" ]] || exit 1
        ! broken no-spare || [[ "\$*" != *.spare.* ]] || exit 1 ;;
esac
case "\$*" in
    *.env)
        [[ "\$CUT_OFF" != env ]] || cut_off
        ! broken env || exit 1
        ! broken env-back || ! grep -qs "^GXP_IMAGE=.*:old" "\$BOX/compose/.env.tmp" "\$BOX/compose/.env.spare" || exit 1 ;;
    *.keep) ! broken mark || exit 1 ;;
    *own/state.json) ! broken state || exit 1 ;;
esac
[[ "$tool" == sync ]] || exec $(command -v "$tool") "\$@"
EOF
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
    echo 2200 > "$BOX/database/schema"
    printf '%s' "$OLD" > "$BOX/database/app"
    : > "$BOX/compose/compose.yaml"
    printf 'GXP_TLS_HOST=localhost\nGXP_IMAGE=%s\n' "$OLD" > "$BOX/compose/.env"
    printf '%s\n' "$(image_line gxp-backend old)" > "$BOX/images"
    GXP_STATE_FILE="$BOX/own/state.json" seed_shadow 1.0.0 "$OLD"
}
image_line() { # REPOSITORY TAG [REFERENCE] — as `docker image ls` prints it
    printf 'sha256:%s %s %s sha256:%s' "$(printf '%s' "${3:-$1:$2}" | sha256sum | cut -c1-64)" "$1" "$2" "$SHA"
}
run() { # [ENV=VALUE...] → RC, LOG; BROKEN: what fails, CUT_OFF: when it is killed, see the mocks
    : > "$BOX/calls"
    rm -f -- "$BOX/state-at-swap" "$BOX/step"
    RC=0
    LOG="$(env PATH="$ROOT/bin:$PATH" BOX="$BOX" BROKEN= CUT_OFF= LATER= TMPDIR="$ROOT/tmp" GXP_CHANNEL=stable GXP_COMPOSE_DIR="$BOX/compose" \
        GXP_BACKUP_DIR="$BOX/backups" GXP_STATE_FILE="$BOX/own/state.json" GXP_LOCK_FILE="$BOX/lock" \
        GXP_PUBLIC_KEYS="$TEST_PUBLIC_KEY" GXP_HEALTH_TIMEOUT=5 GXP_HEALTH_HOLD=0 "$@" setsid -w timeout 60 bash "$UPDATER" 2>&1)" || RC=$?
    assert_eq "no guest's name in the log" no "$([[ "$LOG" == *Geheim* ]] && echo yes || echo no)"
}
ask() { # VERSION REQUESTED-AT [IMAGE [APPLY-NOT-BEFORE]]
    write_desired "$1" "${3:-$REF:$1}" "$SHA" "${4:-$(utc -60)}" "$2"
}
# age_dump SECONDS — the box has been restarted, and the dump of the open attempt is that old
age_dump() {
    local old new
    old="$(own backupFile)"
    new="pre-update-1.0.1-$(date -u -d "@$(( $(date +%s) - $1 ))" +%Y%m%dT%H%M%SZ).dump"
    mv -- "$BOX/backups/$old" "$BOX/backups/$new"
    mv -- "$BOX/backups/$old.keep" "$BOX/backups/$new.keep"
    sed -i "s/$old/$new/; s/\"backupClock\": \"[^ ]*/\"backupClock\": \"00000000-0000-0000-0000-000000000000/" "$BOX/own/state.json"
}
own() { optional_string_field "$BOX/own/state.json" "$1" || printf 'unreadable'; }
seen() { optional_string_field "$EXCHANGE/state.json" "$1" 2>/dev/null || printf 'unreadable'; }   # by the app
env_image() { sed -n 's/^GXP_IMAGE=//p' "$BOX/compose/.env"; }
app_image() { cat -- "$BOX/database/app" 2>/dev/null || printf 'stopped'; }
calls() { grep -c -- "$1" "$BOX/calls" || true; }
starts() { calls '^docker compose .* up -d .* app$'; }
backups() { ls -A -- "$BOX/backups" 2>/dev/null | { grep -v '\.keep$' || true; } | tr '\n' ' ' | sed 's/ $//'; }
steps() { # what happened to image, database and app, in this order
    sed -nE 's/^docker pull .*/pull/p; s/.* pg_dump .*/dump/p; s/.* pg_restore -f \/dev\/null$/read/p; s/.* up -d .* app$/start/p
        s/.* stop app$/stop/p; s/.* bash -o pipefail -c .*/restore/p; s/.*pg_terminate_backend.*/terminate/p; s/.*version, checksum.*/history/p' \
        "$BOX/calls" | tr '\n' ' ' | sed 's/ $//'
}
R1=2026-09-01T10:00:00Z R2=2026-09-01T10:00:01Z R3=2026-09-02T10:00:00Z

verdict() { # NAME
    printf '%s: %d checks, %d failures\n' "$1" "$checks" "$failures"
    [[ $failures -eq 0 ]]
}

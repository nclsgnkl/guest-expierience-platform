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

# shellcheck source=mocked-lib.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/mocked-lib.sh"

# ---------------------------------------------------------------- which requests count
new_box "applied once"
ask 1.0.1 $R2
run
assert_eq "outcome" "0 applied" "$RC $(seen outcome)"
assert_eq "lastRequestedAt is the text of the request" $R2 "$(seen lastRequestedAt)"
assert_eq "nothing was rolled back" "" "$(seen rolledBackVersion)"
assert_eq "one start" 1 "$(starts)"
assert_eq "nothing but the state is left beside it" state.json "$(ls -A -- "$BOX/own")"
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
new_box "login refused"
ask 1.0.1 $R1
run BROKEN="login network" DOCKER_CONFIG=/etc/gxp/docker
assert_eq "the app reads why" "0 pull-failed registry-login" "$RC $(seen outcome) $(seen message)"
assert_eq "the log names the login" yes "$([[ "$LOG" == *"the login in /etc/gxp/docker is missing, wrong or expired"* ]] && echo yes)"
ask 1.0.1 $R2
run BROKEN=login
assert_eq "it does not matter for an image that is there already" "applied" "$(seen outcome)"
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

NOW="$(date +%s)"          # the same second for every name
days_ago() { date -u -d "@$((NOW - $1 * 86400))" +%Y%m%dT%H%M%SZ; }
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
run                                        # the mark it had for the swap goes with the next run
assert_eq "a new one takes the place of the oldest" "5 0 1" "$(ls -A | wc -l) $(ls -A | grep -c -- "$(days_ago 5 | cut -c1-8)") $(ls -A | grep -c 'pre-update-1.0.1-')"
running="$(own_dump 1.0.1 40)"
touch -- "$running"
sed -i "s/\"outcome\": \".*\"/\"outcome\": \"in-progress\"/; s/\"backupFile\": .*,/\"backupFile\": \"$running\",/" "$BOX/own/state.json"
run GXP_KEEP_BACKUPS=1
assert_eq "never the one of an attempt that was cut off" "$running" "$(ls -A)"
run GXP_KEEP_BACKUPS=6
assert_eq "more than five cannot be configured" 2 "$RC"
cd -- "$ROOT"

# ---------------------------------------------------------------- the dump after rollback-failed
dumps() { backups | wc -w; }
# two more dumps, newer than any other, that only the usual limits concern
newer_dumps() { touch -- "$BOX/backups/pre-update-1.0.8-$(days_ago -2).dump" "$BOX/backups/pre-update-1.0.9-$(days_ago -3).dump"; }
fail_twice() { # 1.0.1 and 1.0.2 end in rollback-failed; FIRST and SECOND are their dumps
    ask 1.0.1 $R1 "$REF:broken-migrates"
    run BROKEN=restore
    FIRST="$(own backupFile)"
    echo '1|11|t' > "$BOX/database/history"
    ask 1.0.2 $R2 "$REF:broken-migrates"
    run BROKEN=restore
    SECOND="$(own backupFile)"
    assert_eq "both failed, one dump each" "rollback-failed 1.0.2 $FIRST $SECOND" "$(own outcome) $(own attemptedVersion) $(backups)"
}
new_box "dumps after rollback-failed"
fail_twice
newer_dumps
rm -f -- "$BOX/lock"                       # as after a reboot
run LATER=40 GXP_KEEP_BACKUPS=1
assert_eq "neither age nor number deletes them, only the others" "$FIRST $SECOND" "$(backups)"
ask 1.0.3 $R3
run LATER=40 GXP_KEEP_BACKUPS=1 BROKEN=network
run LATER=40 GXP_KEEP_BACKUPS=1
assert_eq "an attempt that never got to the swap changes nothing" "pull-failed $FIRST $SECOND" "$(own outcome) $(backups)"
ask 1.0.3 $R1
run LATER=40 GXP_KEEP_BACKUPS=1 CUT_OFF=env
run LATER=40 GXP_KEEP_BACKUPS=1
assert_eq "…nor does one that was cut off right before it" "interrupted 3" "$(own outcome) $(dumps)"
run LATER=40 GXP_KEEP_BACKUPS=1
assert_eq "…whose own dump is like any other" "$FIRST $SECOND" "$(backups)"
rm -f -- "$EXCHANGE/desired-update.json"
before="$(cat -- "$BOX/own/state.json")"
for state in empty "cut off" none; do
    case "$state" in
        empty) : > "$BOX/own/state.json" ;;
        "cut off") printf '%s' "${before:0:40}" > "$BOX/own/state.json" ;;
        none) rm -f -- "$BOX/own/state.json" ;;
    esac
    run LATER=40 GXP_KEEP_BACKUPS=1
    assert_eq "own state $state: they stay" "$FIRST $SECOND" "$(backups)"
done
rm -f -- "$BOX/backups/$FIRST"
run LATER=40
assert_eq "deleted by hand: nothing is left of it" "$SECOND $SECOND.keep" "$(ls -A -- "$BOX/backups" | tr '\n' ' ' | sed 's/ $//')"

for case in "good applied" "broken rolled-back" "broken-drops rolled-back-with-restore"; do
    read -r image outcome <<< "$case"
    new_box "rollback-failed, then $outcome"
    fail_twice
    echo '1|11|t' > "$BOX/database/history"
    ask 1.0.3 $R3 "$REF:$image"
    run
    assert_eq "the app was healthy at the end" "$outcome 3" "$(own outcome) $(dumps)"
    run GXP_KEEP_BACKUPS=2
    assert_eq "the usual number counts again" "2 0" "$(dumps) $(backups | grep -c -- "$FIRST")"
    run LATER=40
    assert_eq "…and the usual age" "" "$(backups)"
done
new_box "restored by hand"
fail_twice
rm -f -- "$BOX/backups/"*.keep
run LATER=40
assert_eq "without the mark the usual limits count" "" "$(backups)"
new_box "the dump cannot be marked"
ask 1.0.1 $R1
run BROKEN=mark
assert_eq "nothing is swapped" "0 disk-full 0 $OLD" "$RC $(seen outcome) $(starts) $(env_image)"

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

for case in "broken-migrates history" "broken-drops history history"; do
    read -r image asked <<< "$case"          # a history that is gone is asked for twice: maybe the database was only away
    new_box "$image"
    ask 1.0.1 $R1 "$REF:$image"
    run
    assert_eq "restored at once" "rolled-back-with-restore 1.0.1 $OLD start stop $asked stop restore stop history start" \
        "$(seen outcome) $(seen rolledBackVersion) $(env_image) $(steps | sed 's/.*read //')"
    assert_eq "from this attempt's dump" same "$(cmp -s -- "$BOX/database/restore-input" "$BOX/backups/$(seen backupFile)" && echo same)"
done

new_box "old image unhealthy, too"
ask 1.0.1 $R1 "$REF:broken"
run BROKEN=old-image
assert_eq "restored then" "rolled-back-with-restore start stop history start stop restore stop history start" \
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
new_box "restore reports a timeout, but was committed"
ask 1.0.1 $R1 "$REF:broken"
run BROKEN="old-image answer"
assert_eq "the database decides" "rolled-back-with-restore 1 $OLD" "$(seen outcome) $(calls 'bash -o pipefail') $(app_image)"
new_box "restore is committed after its timeout"
ask 1.0.1 $R1 "$REF:broken-migrates"
run BROKEN=late
assert_eq "it is waited for" "rolled-back-with-restore $OLD no" \
    "$(seen outcome) $(app_image) $([[ -e "$BOX/database/restored-under-a-running-app" ]] && echo yes || echo no)"
new_box "restore fails, database unreadable"
ask 1.0.1 $R1 "$REF:broken-drops"
run BROKEN=restore
assert_eq "the app is not started: it would set itself up as new" "rollback-failed 1" "$(seen outcome) $(starts)"
new_box "the new app cannot be stopped"
ask 1.0.1 $R1 "$REF:broken-migrates"
run BROKEN=stop
assert_eq "nothing is restored under it" "rollback-failed 0" "$(seen outcome) $(calls 'bash -o pipefail')"

# ---------------------------------------------------------------- a start or a write that fails
new_box "the new version is never started"
ask 1.0.1 $R1
run BROKEN=up
assert_eq "the old one, still running and healthy, does not pass for it" "rolled-back $OLD" "$(seen outcome) $(env_image)"
new_box "env cannot be written before the swap"
ask 1.0.1 $R1
run BROKEN=env
assert_eq "a clean end without a swap" "0 disk-full 0 $OLD $OLD" "$RC $(seen outcome) $(starts) $(env_image) $(app_image)"
for image in broken broken-migrates; do
    new_box "env cannot be written on the way back from $image"
    ask 1.0.1 $R1 "$REF:$image"
    run BROKEN=env-back
    assert_eq "the old version runs all the same, and the state says what is wrong" "0 rollback-failed env-not-written $OLD 1.0.1" \
        "$RC $(seen outcome) $(seen message) $(app_image) $(seen rolledBackVersion)"
done
new_box "own state cannot be written"
ask 1.0.1 $R1
run BROKEN=state
assert_eq "nothing begins" "1 0 none $OLD" "$RC $(starts) $(own outcome) $(app_image)"
new_box "no space for the way back"
ask 1.0.1 $R1
run BROKEN=way-back
assert_eq "no swap" "0 disk-full 0 $OLD $OLD" "$RC $(seen outcome) $(starts) $(env_image) $(app_image)"
for case in broken broken-migrates "broken env-back" "broken-migrates env-back"; do
    read -r image env <<< "$case"
    new_box "disk full after the swap to $case"
    DESIRED_BY=auto ask 1.0.1 $R1 "$REF:$image"
    run BROKEN="full-after-start $env"
    assert_eq "the old version is back, and that is noted" "1 $OLD rollback 1.0.1" "$RC $(app_image) $(own phase) $(own rolledBackVersion)"
    run BROKEN=full
    assert_eq "still full: nothing is done" "1 0 0 $OLD" "$RC $(starts) $(calls 'stop app') $(app_image)"
    run
    assert_eq "with space again: only the old version is started" "0 rolled-back 1 $OLD $OLD 1|11|t" \
        "$RC $(seen outcome) $(starts) $(app_image) $(env_image) $(cat "$BOX/database/history")"
    DESIRED_BY=auto ask 1.0.1 $R2 "$REF:$image"
    run
    assert_eq "the app may ask again" "0 already-rolled-back" "$(starts) $(seen outcome)"
done
new_box "disk full after the swap to a good version"
ask 1.0.1 $R1
run BROKEN=full-after-start
assert_eq "it runs, but nobody could note it" "1 swap $REF:1.0.1@sha256:$SHA" "$RC $(own phase) $(app_image)"
run
assert_eq "noted with space again" "0 applied" "$RC $(seen outcome)"

# ---------------------------------------------------------------- old images
images() { # what else lies on the box, in the order of `docker image ls`
    image_line "$REF" "<none>" "$REF:1.0.1@sha256:$SHA"; echo          # the new one, as it is pulled
    image_line "$REF" int "$REF:1.0.1@sha256:$SHA"; echo               # …under a second name
    image_line "$REF" 0.9.9; echo
    image_line "$REF" "<none>" 0.9.8; echo
    image_line gxp-backend old; echo
    image_line registry.example.com/other 0.9.9; echo
    image_line "$REF-other" 0.9.9; echo
    echo "sha256:$SHA <none> <none> <none>"
}
removed() { sed -n 's/^docker image rm -- //p' "$BOX/calls" | tr '\n' ' ' | sed 's/ $//'; }
new_box "old images"
images > "$BOX/images"
ask 1.0.1 $R1
run
assert_eq "applied: what is neither the running nor the previous version goes, and only from this repository" \
    "applied $REF:0.9.9 $REF@sha256:$SHA $REF@sha256:$SHA" "$(seen outcome) $(removed)"
assert_eq "once the state is saved" yes "$([[ "$(grep -n 'image rm' "$BOX/calls" | head -n 1 | cut -d: -f1)" -gt "$(grep -n '^mv .*own/state.json' "$BOX/calls" | tail -n 1 | cut -d: -f1)" ]] && echo yes)"
assert_eq "nothing is forced or pruned" 0 "$(calls 'prune\|image rm.* -f\|--force\|rmi')"
run
assert_eq "a run without a request removes nothing" "" "$(removed)"
new_box "old images after a rollback"
{ images; image_line "$REF" "<none>" "$REF:broken@sha256:$SHA"; echo; } > "$BOX/images"
ask 1.0.1 $R1 "$REF:broken"
run
assert_eq "only the version that failed goes" "rolled-back $REF@sha256:$SHA" "$(seen outcome) $(removed)"
for failure in "network pull-failed" "database backup-failed" "restore rollback-failed"; do
    read -r cause outcome <<< "$failure"
    new_box "old images after $outcome"
    images > "$BOX/images"
    ask 1.0.1 $R1 "$REF:broken-migrates"
    run BROKEN="$cause"
    assert_eq "nothing goes" "$outcome" "$(seen outcome)$(removed)"
done

# ---------------------------------------------------------------- the journal
new_box "quiet"
run
assert_eq "a run without a request says nothing" "0 " "$RC $LOG"
ask 1.0.1 $R1
run
assert_eq "every line is a notice" 0 "$(grep -vc '^<5>gxp-updater: ' <<< "$LOG" || true)"
new_box "no volume, for long"
run BROKEN=volume
assert_eq "said when it begins" 1 "$(grep -c 'not found' <<< "$LOG")"
run BROKEN=volume
assert_eq "…and not again" "" "$LOG"
run
run BROKEN=volume
assert_eq "…until it begins again" 1 "$(grep -c 'not found' <<< "$LOG")"

for kind in "no time" symlink; do
    new_box "malformed, $kind"
    D="$EXCHANGE/desired-update.json"
    ask 1.0.1 $R1
    sed -i 's/"requestedAt": ".*"/"requestedAt": "soon"/' "$D"
    [[ "$kind" != symlink ]] || { rm -- "$D"; ln -s -- "$BOX/compose/.env" "$D"; }
    run
    assert_eq "said once" "0 malformed 1" "$RC $(seen outcome) $(grep -c 'outcome=malformed' <<< "$LOG")"
    run
    assert_eq "…and not again while it lies there unchanged" "0 malformed " "$RC $(seen outcome) $LOG"
    if [[ "$kind" == symlink ]]; then rm -- "$D"; ln -s -- /etc/passwd "$D"; else sed -i 's/soon/later/' "$D"; fi
    run
    assert_eq "another one is said again" 1 "$(grep -c 'outcome=malformed' <<< "$LOG")"
done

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

new_box "minimumFromVersion"
DESIRED_MINIMUM=1.0.1 ask 1.0.2 $R1
run
assert_eq "above the version that runs: refused before anything is loaded" "0 minimum-from-version-not-met 1.0.2 " \
    "$RC $(seen outcome) $(seen attemptedVersion) $(steps)"
DESIRED_MINIMUM=1.0.0 ask 1.0.2 $R2
run
assert_eq "the version that runs is enough" applied "$(seen outcome)"
sed -i 's/"currentVersion": ".*"/"currentVersion": null/' "$BOX/own/state.json"
DESIRED_MINIMUM=1.0.0 ask 1.0.3 $R3
run
assert_eq "nobody knows which one runs: refused" "0 minimum-from-version-not-met" "$(starts) $(seen outcome)"

# ---------------------------------------------------------------- who may change the keys
KEY_X="$ROOT/key-x.pem"             # of the thief, or key 3 of the owner
openssl genpkey -algorithm ed25519 -out "$KEY_X"
openssl pkey -in "$KEY_X" -pubout -out "$ROOT/public-x.pem"
key_set() { # NAME PUBLIC-KEY... → a PEM file with them in this order
    cat -- "${@:2}" > "$ROOT/set-$1.pem"
    printf '%s' "$ROOT/set-$1.pem"
}
P1="$TEST_PUBLIC_KEY_1" P2="$TEST_PUBLIC_KEY_2" PX="$ROOT/public-x.pem"
rotate() { # PRIVATE-KEY SET VERSION REQUESTED-AT
    SIGN_KEY="$1" TRUSTED_KEYS_PEM="$2" ask "$3" "$4"
    run
}
signed_by() { # PRIVATE-KEY VERSION REQUESTED-AT
    SIGN_KEY="$1" ask "$2" "$3"
    run
}
new_box "key 1 is stolen: reorder, then remove"
rotate "$TEST_PRIVATE_KEY" "$(key_set 21 "$P2" "$P1")" 1.0.1 $R1
assert_eq "{1,2} → {2,1}" "malformed " "$(seen outcome) $(own trustedKeys)"
rotate "$TEST_PRIVATE_KEY" "$(key_set 1 "$P1")" 1.0.2 $R2
assert_eq "→ {1}" "malformed " "$(seen outcome) $(own trustedKeys)"
signed_by "$TEST_PRIVATE_KEY_2" 1.0.3 $R3
assert_eq "key 2 still counts" applied "$(seen outcome)"
new_box "key 1 is stolen: add, then remove"
rotate "$TEST_PRIVATE_KEY" "$(key_set 12x "$P1" "$P2" "$PX")" 1.0.1 $R1
assert_eq "{1,2} → {1,2,X}" "malformed " "$(seen outcome) $(own trustedKeys)"
rotate "$KEY_X" "$(key_set 1x "$P1" "$PX")" 1.0.2 $R2
assert_eq "→ {1,X}" "invalid-signature " "$(seen outcome) $(own trustedKeys)"
signed_by "$TEST_PRIVATE_KEY_2" 1.0.3 $R3
assert_eq "key 2 still counts" applied "$(seen outcome)"
new_box "key 1 is stolen: what tools/update/README.md does"
rotate "$TEST_PRIVATE_KEY_2" "$(key_set 32 "$PX" "$P2")" 1.0.1 $R1
assert_eq "key 2 signs {3,2}" "applied $(pem_tokens "$ROOT/set-32.pem")" "$(seen outcome) $(own trustedKeys)"
signed_by "$TEST_PRIVATE_KEY" 1.0.2 $R2
assert_eq "key 1 is out" invalid-signature "$(seen outcome)"
signed_by "$KEY_X" 1.0.2 $R3
assert_eq "key 3 signs from now on" applied "$(seen outcome)"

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
assert_eq "every file is synced before it is renamed (own and app's state three times, the one for the way back, dump, .env)" "0 9" "$unsynced $(calls '^mv ')"
unsaved="$(awk '$1 == "mv" && pending { n++ } $1 == "mv" { pending = "" } $1 == "mv" && $NF ~ /own\/state.json$|\.env$/ { pending = $NF; sub(/\/[^\/]*$/, "", pending) }
    $1 == "sync" && $NF == pending { pending = "" } $1 == "docker" && pending { n++ } END { print n + 0 }' "$BOX/calls")"
assert_eq "own state and .env are there to stay before anything else happens" 0 "$unsaved"

verdict run-mocked.sh

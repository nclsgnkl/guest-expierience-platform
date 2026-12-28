#!/usr/bin/env bash
# run-mocked.sh — whole runs of gxp-updater.sh with a mocked `docker`: what it
# remembers, what it refuses and what the app reads afterwards. The real
# containers are the rehearsals' part.
#
#   bash backend/updater/test/run-mocked.sh
#
# The script insists on root. As a normal user this runs as root of its own
# user namespace, or through sudo where that is not allowed (GitHub's runners); in a mount
# namespace of its own, for the small disk it fills up, and in a time namespace in which
# this machine has just been started: a dump cannot be younger than the start of the box.
set -euo pipefail
export LC_ALL=C

if [[ "${GXP_IN_NAMESPACE:-}" != 1 ]]; then
    # no --fork: unshare would then keep SIGTERM and SIGINT to itself
    own=(--mount --time --boottime "$((600 - $(cut -d. -f1 /proc/uptime)))")
    if [[ $EUID -eq 0 ]]; then exec env GXP_IN_NAMESPACE=1 unshare "${own[@]}" -- bash "$0"; fi
    if unshare -r "${own[@]}" true 2>/dev/null; then exec env GXP_IN_NAMESPACE=1 unshare -r "${own[@]}" -- bash "$0"; fi
    exec sudo -n -- env GXP_IN_NAMESPACE=1 unshare "${own[@]}" -- bash "$0"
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
new_box "in-progress ended by hand"                # what backend/README.md says
ask 1.0.1 $R1 "$REF:broken-migrates"
run BROKEN=away-after-start
rm -f -- "$EXCHANGE/desired-update.json"         # as the app does
assert_eq "it says what it waits for" "in-progress yes" "$(own outcome) $([[ "$LOG" == *"the database does not answer"* ]] && echo yes)"
FIRST="$(own backupFile)"
previous="$(own previousImage)" version="$(own currentVersion)"
assert_eq "the state names what is needed" "$OLD 1.0.0 yes" "$previous $version $([[ -s "$BOX/backups/$FIRST" ]] && echo yes)"
rm -- "$BOX/own/state.json"
sed -i "s/^GXP_IMAGE=.*/GXP_IMAGE=$previous/" "$BOX/compose/.env"
echo '1|11|t' > "$BOX/database/history"           # restored
printf '%s' "$previous" > "$BOX/database/app"
GXP_STATE_FILE="$BOX/own/state.json" seed_shadow "$version" "$previous"          # install.sh
run LATER=40
assert_eq "nothing is taken up again, and the app reads that it is over" "0 0 none none" "$RC $(starts) $(own outcome) $(seen outcome)"
assert_eq "the backup stays while it is marked" "$FIRST" "$(backups)"
ask 1.0.1 $R2
run LATER=40
assert_eq "the next update works" "applied 1.0.1" "$(own outcome) $(own currentVersion)"
run LATER=40
assert_eq "…and releases the backup" "" "$(ls -A -- "$BOX/backups")"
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

# ---------------------------------------------------------------- a dump older than a day
DAY=86400
cut_off_at() { # NAME IMAGE CUT_OFF [BROKEN] — an open attempt
    new_box "$1"
    ask 1.0.1 $R1 "$REF:$2"
    run CUT_OFF="$3" BROKEN="${4:-}"
    assert_eq "cut off" 137 "$RC"
    rm -f -- "$EXCHANGE/desired-update.json"
}
restores() { calls 'bash -o pipefail'; }
for case in "120 new-app" "-60 new-app" "-60 restoring"; do      # seconds short of a day
    read -r short cut <<< "$case"
    cut_off_at "schema changed, a day less $short s, cut off at $cut" broken-migrates "$cut"
    rm -f -- "$BOX/database/restoring"
    age_dump $((DAY - short))
    dump="$(own backupFile)"
    run
    if (( short > 0 )); then
        assert_eq "restored" "0 rolled-back-with-restore 1 $OLD" "$RC $(own outcome) $(restores) $(app_image)"
        continue
    fi
    assert_eq "not restored, and nothing runs on data it does not know" "0 rollback-failed backup-too-old 0 stopped 1.0.1" \
        "$RC $(own outcome) $(own message) $(restores) $(app_image) $(own rolledBackVersion)"
    assert_eq "the database is as it was, and .env names the version of the dump" "2|22|t $OLD" "$(tail -n 1 "$BOX/database/history") $(env_image)"
    before="$(cat -- "$BOX/own/state.json")"
    run LATER=40
    assert_eq "that is the end: nothing happens any more, the dump stays" "0 0 $dump $before" "$(starts) $(restores) $(backups) $(cat -- "$BOX/own/state.json")"
done
cut_off_at "old dump, schema unchanged" broken new-app
age_dump $((3 * DAY))
run
assert_eq "the old version needs no restore" "rolled-back 0 $OLD" "$(own outcome) $(restores) $(app_image)"
cut_off_at "old dump, schema unchanged, old version unhealthy" broken new-app
age_dump $((3 * DAY))
run BROKEN=old-image
assert_eq "not restored; the old version knows the schema and stays on" "rollback-failed backup-too-old 0 $OLD" "$(own outcome) $(own message) $(restores) $(app_image)"
cut_off_at "old dump, good version" good new-app
age_dump $((3 * DAY))
run
assert_eq "applied all the same" "applied 0" "$(own outcome) $(restores)"
for cut in new-app restoring; do
    cut_off_at "old dump, database lost, cut off at $cut" broken-migrates "$cut"
    rm -f -- "$BOX/database/history" "$BOX/database/restoring"
    age_dump $((3 * DAY))
    run
    assert_eq "there is nothing newer to lose" "rolled-back-with-restore 1 $OLD 1|11|t" "$(own outcome) $(restores) $(app_image) $(cat "$BOX/database/history")"
done

# the clock of a box without a battery
new_box "clock leaps during the attempt"
ask 1.0.1 $R1 "$REF:broken-migrates"
run BROKEN=clock-leaps
assert_eq "no dump of a few minutes is refused for that" "rolled-back-with-restore 1" "$(own outcome) $(restores)"
for clock in "3 days" "-3 days"; do
    cut_off_at "clock set by $clock between two runs" broken-migrates new-app
    echo "$clock" > "$BOX/clock"
    run
    assert_eq "without a restart only the uptime counts" "rolled-back-with-restore 1" "$(own outcome) $(restores)"
done
cut_off_at "clock behind after a restart, then set" broken-migrates new-app
age_dump 600
echo '-1 day' > "$BOX/clock"
: > "$BOX/clock-comes"
run
assert_eq "it is waited for" "rolled-back-with-restore 1" "$(own outcome) $(restores)"
cut_off_at "clock behind after a restart, for good" broken-migrates new-app
age_dump 600
echo '-1 day' > "$BOX/clock"
run
assert_eq "an age that nobody knows counts as too old, and that ends it" "0 rollback-failed backup-too-old 0" "$RC $(own outcome) $(own message) $(restores)"
echo "200000.00 1.00" > "$ROOT/uptime"
cut_off_at "without a restart for more than a day" broken-migrates new-app
sed -i -E "s/(\"backupClock\": \"[^ ]+) [0-9]+/\1 $((200000 - DAY - 60))/" "$BOX/own/state.json"
echo '-3 days' > "$BOX/clock"
mount --bind -- "$ROOT/uptime" /proc/uptime
run
assert_eq "too old, whatever the clock says" "rollback-failed backup-too-old 0" "$(own outcome) $(own message) $(restores)"
echo "$((40 * DAY)).00 1.00" > "$ROOT/uptime"
cut_off_at "up for 40 days, dump of a few minutes" broken-migrates new-app
echo "$((40 * DAY + 300)).00 1.00" > "$ROOT/uptime"
run
assert_eq "restored" "0 rolled-back-with-restore 1 $OLD" "$RC $(own outcome) $(restores) $(app_image)"
umount /proc/uptime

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
new_box "no space to be kept for the end"
ask 1.0.1 $R1
run BROKEN=no-spare
assert_eq "no swap" "0 disk-full 0 $OLD $OLD" "$RC $(seen outcome) $(starts) $(env_image) $(app_image)"
for case in "broken rolled-back" "broken-migrates rolled-back-with-restore"; do
    read -r image outcome <<< "$case"
    new_box "disk full after the swap to $image"
    DESIRED_BY=auto ask 1.0.1 $R1 "$REF:$image"
    run BROKEN=full-after-start
    assert_eq "the old version is back, and that is saved all the same" "0 $outcome 1.0.1 $OLD $OLD 1|11|t" \
        "$RC $(own outcome) $(own rolledBackVersion) $(app_image) $(env_image) $(cat "$BOX/database/history")"
    assert_eq "nothing is left beside state and .env" "state.json|.env compose.yaml" \
        "$(ls -A -- "$BOX/own")|$(ls -A -- "$BOX/compose" | tr '\n' ' ' | sed 's/ $//')"
    before="$(cat -- "$BOX/own/state.json")"
    rm -f -- "$BOX/database/restored"
    for broken in "full old-image" old-image; do     # the old version is slow just now
        run BROKEN="$broken"
        assert_eq "it is over: nothing is started, stopped or restored" "0 0 0 0 $before" \
            "$RC $(starts) $(calls 'stop app') $(calls 'bash -o pipefail') $(cat -- "$BOX/own/state.json")"
    done
    DESIRED_BY=auto ask 1.0.1 $R2 "$REF:$image"
    run
    assert_eq "the app may ask again" "0 already-rolled-back" "$(starts) $(seen outcome)"
done
for image in broken broken-migrates; do
    new_box "disk full after the swap to $image, env not to be replaced at all"
    ask 1.0.1 $R1 "$REF:$image"
    run BROKEN="full-after-start env-back"
    assert_eq "the old version runs, and the state says what is wrong" "0 rollback-failed env-not-written $OLD 1.0.1" \
        "$RC $(own outcome) $(own message) $(app_image) $(own rolledBackVersion)"
done
new_box "disk full after the swap to a good version"
ask 1.0.1 $R1
run BROKEN=full-after-start
assert_eq "it runs, and that is saved" "0 applied 1.0.1 $REF:1.0.1@sha256:$SHA" "$RC $(own outcome) $(own currentVersion) $(app_image)"
before="$(cat -- "$BOX/own/state.json")"
touch -- "$BOX/database/backoff"
echo 'a stay entered since' >> "$BOX/database/history"
for broken in full ""; do
    run BROKEN="$broken"
    assert_eq "unhealthy when there is space again: nothing entered since is restored away" "0 0 0 $before a stay entered since" \
        "$RC $(calls 'stop app') $(calls 'bash -o pipefail') $(cat -- "$BOX/own/state.json") $(tail -n 1 "$BOX/database/history")"
done
new_box "cut off, then the disk is full at the end of every run"
ask 1.0.1 $R1
run CUT_OFF=new-app
assert_eq "cut off" "137 swap" "$RC $(own phase)"
for _ in 1 2 3 4; do run BROKEN=full-after-start; done
assert_eq "a healthy version is not rolled back for that" "0 applied $REF:1.0.1@sha256:$SHA" "$RC $(own outcome) $(app_image)"
new_box "spares of another attempt"
for file in own/state.json compose/.env; do
    for spare in spare spare.old; do
        echo '  "outcome": "in-progress", "phase": "rollback", GXP_IMAGE=foreign' > "$BOX/$file.$spare"
    done
done
ask 1.0.1 $R1
run BROKEN=full-after-start
assert_eq "what they held counts for nothing" "0 applied 1.0.1 $REF:1.0.1@sha256:$SHA 0" \
    "$RC $(own outcome) $(own currentVersion) $(env_image) $(cat -- "$BOX/own/state.json" "$BOX/compose/.env" | grep -c foreign || true)"

# with a file system that really has no block left, not with a mock that says so: ext4 as on a
# box where root may mount one, else a tmpfs
small_disk() { # DIRECTORY
    truncate -s 8M -- "$ROOT/small.img"
    if mkfs.ext4 -q -F -m 0 -- "$ROOT/small.img" 2>/dev/null && mount -o loop -- "$ROOT/small.img" "$1" 2>/dev/null; then
        echo ext4
    else
        mount -t tmpfs -o size=1m small "$1" && echo tmpfs
    fi
}
for case in "good applied" "broken rolled-back" "broken-migrates rolled-back-with-restore"; do
    read -r image outcome <<< "$case"
    new_box "a disk that is really full, $outcome"
    mkdir -- "$BOX/disk"
    kind="$(small_disk "$BOX/disk")"
    for dir in own compose volume; do
        cp -a -- "$BOX/$dir" "$BOX/disk/"
        mount --bind -- "$BOX/disk/$dir" "$BOX/$dir"
    done
    chmod 0640 -- "$BOX/compose/.env"
    keys="$(pem_tokens "$TEST_PUBLIC_KEY_2"),$(pem_tokens "$TEST_PUBLIC_KEY_1")"
    sed -i "s|\"trustedKeys\": .*|\"trustedKeys\": \"$keys\",|; s/\"trustedKeysVersion\": .*/\"trustedKeysVersion\": \"1.0.0\",/" "$BOX/own/state.json"
    ask 1.0.1 $R1 "$REF:$image"
    run BROKEN=fill TMPDIR="$BOX/own"
    assert_eq "there was no block left on the $kind" yes "$([[ "$LOG" == *"state.json written into the space kept for it"* ]] && echo yes)"
    expected="$OLD"
    [[ "$outcome" != applied ]] || expected="$REF:$image@sha256:$SHA"
    assert_eq "saved, with the rotated keys" "0 $outcome $expected $expected $keys 25" \
        "$RC $(own outcome) $(own currentImage) $(env_image) $(own trustedKeys) $(line_count "$BOX/own/state.json")"
    assert_eq ".env is whole, with its mode" "640 GXP_TLS_HOST=localhost GXP_IMAGE=$expected" "$(stat -c %a "$BOX/compose/.env") $(tr '\n' ' ' < "$BOX/compose/.env" | sed 's/ $//')"
    "$ROOT/bin/fill-disk" "$BOX/own"
    run TMPDIR="$BOX/own"
    assert_eq "still full: a run gets through and changes nothing" "0 0 $outcome" "$RC $(starts) $(own outcome)"
    rm -- "$BOX/own/filler"*
    run
    assert_eq "the app is told when there is space again" "$outcome" "$(seen outcome)"
    umount -- "$BOX/own" "$BOX/compose" "$BOX/volume" "$BOX/disk"
done
echo "full disk: tested on $kind"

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
new_box "build numbers"
GXP_STATE_FILE="$BOX/other/state.json" seed_shadow 1.0.0-9 "$REF:1.0.0-9"
mv -f -- "$BOX/other/state.json" "$BOX/own/state.json"
sed -i "s|^GXP_IMAGE=.*|GXP_IMAGE=$REF:1.0.0-9|" "$BOX/compose/.env"
printf '%s' "$REF:1.0.0-9" > "$BOX/database/app"
{ image_line "$REF" 1.0.0-8; echo; image_line "$REF" 1.0.0-9; echo; } > "$BOX/images"
DESIRED_CHANNEL=int DESIRED_MINIMUM=1.0.0-10 ask 1.0.0-11 $R1
run GXP_CHANNEL=int
assert_eq "build 9 does not reach the minimum 10" "0 minimum-from-version-not-met" "$(starts) $(seen outcome)"
DESIRED_CHANNEL=int DESIRED_MINIMUM=1.0.0-9 ask 1.0.0-10 $R2
run GXP_CHANNEL=int
assert_eq "10 follows 9" "applied 1.0.0-10" "$(seen outcome) $(seen currentVersion)"
assert_eq "the dump names it" "yes $(backups)" "$([[ "$(backups)" =~ ^pre-update-1\.0\.0-10-[0-9]{8}T[0-9]{6}Z\.dump$ ]] && echo yes) $(seen backupFile)"
assert_eq "only the image from before the previous one goes" "$REF:1.0.0-8 $REF@sha256:$SHA" "$(removed)"
run LATER=40 GXP_CHANNEL=int
assert_eq "its dump gets too old like any other" "" "$(backups)"
DESIRED_CHANNEL=int ask 1.0.0-9 $R3
run GXP_CHANNEL=int
assert_eq "9 does not follow 10" "0 downgrade-refused 1.0.0-10" "$(starts) $(seen outcome) $(seen currentVersion)"
for case in "stable 1.0.0-24 downgrade-refused" "stable 1.0.0 downgrade-refused" "stable 1.0.1-1 applied" "stable 1.1.0-1 applied" \
    "int 1.0.0-24 applied" "int 1.0.0 applied" "int 1.0.0-22 downgrade-refused"; do
    read -r channel version outcome <<< "$case"
    new_box "1.0.0-23 on $channel, then $version"
    sed -i 's/"currentVersion": .*/"currentVersion": "1.0.0-23",/' "$BOX/own/state.json"
    DESIRED_CHANNEL="$channel" ask "$version" $R1          # by hand
    run GXP_CHANNEL="$channel"
    assert_eq "outcome" "$outcome" "$(seen outcome)"
    [[ "$outcome" == applied ]] || assert_eq "nothing is even downloaded" "" "$(steps)"
done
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

NOWHERE="$REF:gone"
new_box "key 1 is stolen: the unchanged keys with a very high version"
SIGN_KEY="$TEST_PRIVATE_KEY" TRUSTED_KEYS_PEM="$TEST_PUBLIC_KEY" ask 999999999.0.0 $R1 "$NOWHERE"
run BROKEN=network
assert_eq "the image does not exist, and nothing is remembered about keys" "pull-failed  " "$(seen outcome) $(own trustedKeys) $(own trustedKeysVersion)"
rotate "$TEST_PRIVATE_KEY_2" "$ROOT/set-32.pem" 1.0.1 $R2
assert_eq "key 2 locks key 1 out all the same" "applied $(pem_tokens "$ROOT/set-32.pem") 1.0.1" "$(seen outcome) $(own trustedKeys) $(own trustedKeysVersion)"
signed_by "$TEST_PRIVATE_KEY" 1.0.2 $R3
assert_eq "key 1 is out" invalid-signature "$(seen outcome)"
for cause in "none applied" "disk disk-full" "database backup-failed" "up rolled-back"; do
    read -r broken outcome <<< "$cause"
    new_box "key 1 signs the unchanged keys, $outcome"
    SIGN_KEY="$TEST_PRIVATE_KEY" TRUSTED_KEYS_PEM="$TEST_PUBLIC_KEY" ask 1.0.1 $R1
    run BROKEN="$broken"
    assert_eq "nothing is remembered about keys" "$outcome  " "$(seen outcome) $(own trustedKeys) $(own trustedKeysVersion)"
done
new_box "key 1 is stolen: other channel, damaged and repeated lines"
DESIRED_CHANNEL=int SIGN_KEY="$TEST_PRIVATE_KEY" TRUSTED_KEYS_PEM="$TEST_PUBLIC_KEY" ask 999999999.0.0 $R1
run
assert_eq "wrong channel" "wrong-channel  " "$(seen outcome) $(own trustedKeys) $(own trustedKeysVersion)"
sign_edited() { # SED-SCRIPT REQUESTED-AT — a manifest changed before key 1 signs it
    local d="$EXCHANGE/desired-update.json" m="$ROOT/edited.json"
    SIGN_KEY="$TEST_PRIVATE_KEY" TRUSTED_KEYS_PEM="$TEST_PUBLIC_KEY" ask 999999999.0.0 "$2" "$NOWHERE"
    string_field "$d" manifest | base64 -d | sed "$1" > "$m"
    openssl pkeyutl -sign -rawin -inkey "$TEST_PRIVATE_KEY" -in "$m" -out "$m.sig"
    sed -i "s|\"manifest\": .*|\"manifest\": \"$(base64 -w0 < "$m")\",|; s|\"signature\": .*|\"signature\": \"$(base64 -w0 < "$m.sig")\"|" "$d"
}
for edit in 's/"sha256": .*/"sha256": "0",/' 's/"publishedAt": .*/"publishedAt": "soon",/' '/"trustedKeys"/{p}' 's/"trustedKeys": "/&AAAA/' \
    's/"trustedKeys": "[^,]*,/"trustedKeys": "/'; do
    sign_edited "$edit" $R2
    run BROKEN=network
    assert_eq "[$edit]" "malformed  " "$(seen outcome) $(own trustedKeys) $(own trustedKeysVersion)"
    sed -i 's/"lastRequestedAt": .*/"lastRequestedAt": null,/' "$BOX/own/state.json"
done
assert_eq "a refused change of keys has a reason of its own" "keys-refused 1" "$(seen message) $(grep -c 'were NOT taken' <<< "$LOG")"

new_box "key 2 signs new keys with a version that is too low"
SIGN_KEY="$TEST_PRIVATE_KEY_2" TRUSTED_KEYS_PEM="$ROOT/set-32.pem" ask 1.0.5 $R1
run BROKEN=network
SET_32="$(pem_tokens "$ROOT/set-32.pem")"
assert_eq "rotated, though the download failed" "pull-failed $SET_32 1.0.5" "$(seen outcome) $(own trustedKeys) $(own trustedKeysVersion)"
for version in 1.0.4 1.0.5; do
    rotate "$TEST_PRIVATE_KEY_2" "$(key_set 2 "$P2")" $version "2026-09-0${version##*.}T10:00:00Z"
    assert_eq "$version is not newer than the last change: nobody can take it for done" \
        "malformed keys-outdated 0 $SET_32 1.0.5 1" \
        "$(seen outcome) $(seen message) $(starts) $(own trustedKeys) $(own trustedKeysVersion) $(grep -c 'were NOT taken' <<< "$LOG")"
done
rotate "$TEST_PRIVATE_KEY_2" "$ROOT/set-32.pem" 1.0.4 $R2
assert_eq "the keys it has already are no change" "applied $SET_32 1.0.5" "$(seen outcome) $(own trustedKeys) $(own trustedKeysVersion)"
rotate "$TEST_PRIVATE_KEY_2" "$(key_set 2 "$P2")" 1.0.3 $R3
assert_eq "not newer than what runs: the log names the keys, too" "downgrade-refused $SET_32 1" \
    "$(seen outcome) $(own trustedKeys) $(grep -c 'were NOT taken' <<< "$LOG")"
new_box "key 2 signs new keys on stable, only the number of the build is higher"
sed -i 's/"currentVersion": .*/"currentVersion": "1.0.0-23",/' "$BOX/own/state.json"
rotate "$TEST_PRIVATE_KEY_2" "$ROOT/set-32.pem" 1.0.0-24 $R1
assert_eq "not taken, and the log says so" "downgrade-refused  1" "$(seen outcome) $(own trustedKeys) $(grep -c 'were NOT taken' <<< "$LOG")"
rotate "$TEST_PRIVATE_KEY_2" "$ROOT/set-32.pem" 1.0.1-1 $R2
assert_eq "a new patch version brings them" "applied $SET_32 1.0.1-1" "$(seen outcome) $(own trustedKeys) $(own trustedKeysVersion)"
new_box "the rotated keys cannot be checked"
rotate "$TEST_PRIVATE_KEY_2" "$ROOT/set-32.pem" 1.0.1 $R1
printf '#!/bin/sh\nexit 1\n' > "$BOX/openssl"
chmod 0755 -- "$BOX/openssl"
before="$(cat -- "$BOX/own/state.json")"
signed_by "$TEST_PRIVATE_KEY" 1.0.2 $R2
ask 1.0.2 $R3
run PATH="$BOX:$ROOT/bin:$PATH"
assert_eq "they are not forgotten for that" "2 $SET_32 1.0.1" "$RC $(own trustedKeys) $(own trustedKeysVersion)"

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
assert_eq "every file is synced before it is renamed (own and app's state three times, the two spares, dump, .env)" "0 10" "$unsynced $(calls '^mv ')"
unsaved="$(awk '$1 == "mv" && pending { n++ } $1 == "mv" { pending = "" } $1 == "mv" && $NF ~ /own\/state.json$|\.env$/ { pending = $NF; sub(/\/[^\/]*$/, "", pending) }
    $1 == "sync" && $NF == pending { pending = "" } $1 == "docker" && pending { n++ } END { print n + 0 }' "$BOX/calls")"
assert_eq "own state and .env are there to stay before anything else happens" 0 "$unsaved"

verdict run-mocked.sh

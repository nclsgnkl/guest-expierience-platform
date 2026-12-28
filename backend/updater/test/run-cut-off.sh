#!/usr/bin/env bash
# run-cut-off.sh — attempts that are killed with SIGKILL before every single step
# that changes or asks for something, and what the next runs make of them. With a
# mocked `docker`; the real containers are part of rehearse-rollback.sh (D, E).
#
#   bash backend/updater/test/run-cut-off.sh
#
# Takes some minutes. Runs as root the way run-mocked.sh does.
set -euo pipefail
export LC_ALL=C

if [[ $EUID -ne 0 ]]; then
    if unshare -r true 2>/dev/null; then exec unshare -r -- bash "$0" "$@"; fi
    exec sudo -n -- bash "$0" "$@"
fi

# shellcheck source=mocked-lib.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/mocked-lib.sh"

# the app drops the request as soon as it reads in-progress
app_reads_state() { [[ "$(seen outcome)" != in-progress ]] || rm -f -- "$EXCHANGE/desired-update.json"; }
# the power is back: Docker starts what ran, too early, so that it ends up in its restart back-off
reboot() {
    echo 0 > "$BOX/database/sessions"
    rm -f -- "$BOX/database/restoring"
    [[ "$(app_image)" != stopped ]] || return 0
    BOX="$BOX" "$ROOT/bin/migrate"
    touch "$BOX/database/backoff"
}
# copy_box NAME — the box as it is now, under another name
copy_box() {
    local from="$BOX"
    CASE="$1"
    BOX="$ROOT/${1// /-}"
    EXCHANGE="$BOX/volume/_data"
    EXCHANGE_STAGE="$BOX/volume"
    cp -a -- "$from" "$BOX"
}
drop_box() { rm -rf -- "${BOX:?}"; }

# ended OUTCOME — how every attempt has to look in the end; `interrupted` is as good while nothing was swapped
ended() {
    local outcome image="$OLD" history='1|11|t'
    outcome="$(own outcome)"
    if [[ "$outcome" == interrupted ]]; then
        assert_eq "interrupted only if nothing was swapped" "no 1.0.0 false" \
            "$([[ -e "$BOX/swapped" ]] && echo yes || echo no) $(own currentVersion) $(bool_field "$BOX/own/state.json" rolledBack)"
    else
        assert_eq "outcome" "$1" "$outcome"
        [[ "$1" != applied ]] || image="$REF:good@sha256:$SHA"
        [[ "$1" == applied ]] || assert_eq "the version is not tried again" 1.0.1 "$(own rolledBackVersion)"
    fi
    assert_eq "exit code" 0 "$RC"
    assert_eq ".env, running image and state agree" "$image $image $image" "$(env_image) $(app_image) $(own currentImage)"
    assert_eq "the app reads the same" "$outcome $R1 1.0.1" "$(seen outcome) $(seen lastRequestedAt) $(seen attemptedVersion)"
    assert_eq "the database is the one from before" "$history" "$(cat "$BOX/database/history")"
    assert_eq "never restored under a running app" no "$([[ -e "$BOX/database/restored-under-a-running-app" ]] && echo yes || echo no)"
    assert_eq "nothing left of the attempt" "" "$(own phase)$(own newImage)$(own historyBefore)$(own failure)"
    assert_eq "…nor of what it kept space with" "" "$(find "$BOX/own" "$BOX/compose" -name '*.spare*' ! -name '*.spare.??????')"
}
# after a run: has anything been swapped?
note_swap() { [[ "$(env_image) $(app_image)" == "$OLD $OLD" && "$(starts)" == 0 ]] || touch "$BOX/swapped"; }

# every_step OUTCOME BROKEN AFTERWARDS — from the box as it is: killed before step 1, 2, 3 …
# until a run gets through. AFTERWARDS: reboot, or `true` when only the updater was killed.
# The first box of each phase, for swap the first one with the new .env, is kept as
# $ROOT/<case>-in-<phase>.
every_step() {
    local outcome="$1" broken="$2" afterwards="$3" start="$BOX" name="$CASE" step phase before
    for (( step = 1; step < 300; step++ )); do
        BOX="$start"
        copy_box "$name step $step"
        run CUT_OFF="$step" BROKEN="$broken"
        note_swap
        if [[ $RC -ne 137 ]]; then
            ended "$outcome"
            assert_eq "killed at every step before" yes "$( (( step > 10 )) && echo yes)"
            drop_box
            break
        fi
        phase="$(own phase 2>/dev/null)"
        [[ "$phase" != swap || "$(env_image)" != "$OLD" ]] || phase=""
        if [[ -n "$phase" && "$phase" != unreadable && ! -e "$ROOT/$name-in-$phase" ]]; then
            cp -a -- "$BOX" "$ROOT/$name-in-$phase"
        fi
        app_reads_state
        "$afterwards"
        run BROKEN="$broken"
        note_swap
        ended "$outcome"
        if (( step % 5 == 0 )); then
            before="$(cat -- "$BOX/own/state.json")"
            run BROKEN="$broken"
            assert_eq "the run after that leaves it alone" "0 $before" "$(starts) $(cat -- "$BOX/own/state.json")"
            run LATER=40
            assert_eq "…and the usual limits count for its dump" "" "$(backups)"
        fi
        drop_box
    done
    BOX="$start"
    CASE="$name"
}

# ---------------------------------------------------------------- all of them at the same time
sweep() { # NAME IMAGE OUTCOME BROKEN PHASE...
    local phase name="$1"
    new_box "$1"
    ask 1.0.1 $R1 "$REF:$2"
    every_step "$3" "$4" reboot
    # killed for the second time, anywhere on the way on from each phase
    for phase in "${@:5}"; do
        in_background "$name-in-$phase" again "$3" "$4"
    done
    wait
}
again() { # NAME OUTCOME BROKEN
    BOX="$ROOT/$1" CASE="$1"
    app_reads_state 2>/dev/null
    every_step "$2" "$3" true
}
in_background() { # NAME COMMAND ARGUMENT... — with its own counts in $ROOT/NAME.counts
    (
        checks=0 failures=0
        trap - EXIT
        "$2" "$1" "${@:3}"
        echo "$checks $failures" > "$ROOT/$1.counts"
    ) &
}
in_background good sweep good applied "" swap
in_background unhealthy sweep broken rolled-back "" swap rollback
in_background migrates sweep broken-migrates rolled-back-with-restore "" swap rollback restore restored
in_background data sweep broken rolled-back-with-restore old-image
# the same with a disk that is full from the first start of the new version on
in_background full-good sweep good applied full-from-swap swap
in_background full-migrates sweep broken-migrates rolled-back-with-restore full-from-swap
# a dump that is too old by the time the attempt goes on: killed at every step of its end
refused() { # NAME
    local step killed
    new_box "$1"
    ask 1.0.1 $R1 "$REF:broken-migrates"
    run CUT_OFF=new-app
    app_reads_state
    age_dump 90000
    local start="$BOX"
    for (( step = 1; step < 300; step++ )); do
        BOX="$start"
        copy_box "$1 step $step"
        run CUT_OFF="$step"
        killed="$RC"
        [[ $killed -ne 137 ]] || run
        assert_eq "the same end, nothing restored, nothing running" "0 rollback-failed backup-too-old stopped $OLD 2|22|t 2" \
            "$RC $(own outcome) $(own message) $(app_image) $(env_image) $(tail -n 1 "$BOX/database/history") $(ls "$BOX/backups" | wc -l)"
        drop_box
        [[ $killed -eq 137 ]] || break
    done
    assert_eq "killed at every step before" yes "$( (( step > 10 )) && echo yes)"
}
in_background too-old refused
wait
for name in too-old good good-in-swap unhealthy unhealthy-in-swap unhealthy-in-rollback \
    migrates migrates-in-swap migrates-in-rollback migrates-in-restore migrates-in-restored data \
    full-good full-good-in-swap full-migrates; do
    read -r c f < "$ROOT/$name.counts" || { c=0 f=1; echo "FAIL $name did not get through"; }
    checks=$((checks + c)) failures=$((failures + f))
done

# ---------------------------------------------------------------- one case each, from the boxes kept above
from() { # KEPT-BOX NAME
    BOX="$ROOT/$1"
    copy_box "$2"
    app_reads_state 2>/dev/null
}
DUMP='^pre-update-1\.0\.1-[^ ]*\.dump$'

from migrates-in-restore "nothing but docker and the database"
run BROKEN="volume network" GXP_PUBLIC_KEYS="$BOX/none.pem"
assert_eq "gets to its end" "0 rolled-back-with-restore $OLD" "$RC $(own outcome) $(app_image)"
assert_eq "…and still knows why" container-restarting "$(own message)"
assert_eq "…which the app could not be told" in-progress "$(seen outcome)"
run GXP_PUBLIC_KEYS="$BOX/none.pem"
assert_eq "…but is as soon as there is a way" "rolled-back-with-restore 15" "$(seen outcome) $(line_count "$EXCHANGE/state.json")"

new_box "cut off between state and env"
ask 1.0.1 $R1 "$REF:good"
run CUT_OFF=env
assert_eq "killed there" "137 swap $OLD" "$RC $(own phase) $(env_image)"
run
assert_eq "nothing was swapped, and nothing is now with a dump of unknown age" "interrupted 0" "$(own outcome) $(starts)"

from good-in-swap "the new version is healthy already"
run CUT_OFF=new-app
run
assert_eq "it is not stopped again" "applied 0 $REF:good@sha256:$SHA" "$(own outcome) $(calls 'stop app') $(app_image)"

from migrates-in-restore "the old version runs again already"
run CUT_OFF=old-app
run
assert_eq "what has changed since is not restored away" "rolled-back-with-restore 0 $OLD" "$(own outcome) $(calls 'bash -o pipefail') $(app_image)"

for phase in swap rollback restore restored; do
    from "migrates-in-$phase" "database away in $phase"
    before="$(app_image)"
    for round in 1 2 3; do
        run BROKEN=away GXP_KEEP_BACKUPS=1
        assert_eq "said when it begins, not by every run" "$(( round == 1 ? 2 : 0 ))" "$(grep -c . <<< "$LOG" || true)"
        assert_eq "nothing is decided and nothing given up" "0 in-progress $phase 0 $before" "$RC $(own outcome) $(own phase) $(starts) $(app_image)"
        assert_eq "the dump stays" yes "$([[ "$(backups)" =~ $DUMP ]] && echo yes)"
    done
    assert_eq "waiting is no attempt" 0 "$(number_field "$BOX/own/state.json" resumes)"
    run
    assert_eq "it goes on when the database is back" rolled-back-with-restore "$(own outcome)"
    assert_eq "…and the lock file does not remember it" "" "$(run; cat -- "$BOX/lock")"
done
new_box "database away once the new version runs"
ask 1.0.1 $R1 "$REF:good"
run BROKEN=away-after-start
assert_eq "no version can be judged" "0 in-progress swap" "$RC $(own outcome) $(own phase)"
run
assert_eq "it is healthy with the database" applied "$(own outcome)"

for phase in swap rollback restored; do
    from "migrates-in-$phase" "database empty in $phase"
    rm -f -- "$BOX/database/history"
    run
    assert_eq "the dump is restored, whatever comes next" "rolled-back-with-restore $OLD 1|11|t" "$(own outcome) $(app_image) $(cat "$BOX/database/history")"
    from "migrates-in-$phase" "database empty in $phase and the restore fails"
    rm -f -- "$BOX/database/history"
    run BROKEN=restore
    assert_eq "no app sets itself up over it" "rollback-failed stopped" "$(own outcome) $(app_image)"
done

for scenario in "broken-migrates " "broken old-image"; do
    read -r image broken <<< "$scenario"
    new_box "cut off while restoring after $image"
    ask 1.0.1 $R1 "$REF:$image"
    run CUT_OFF=restoring BROKEN="$broken"
    assert_eq "killed in the middle" "137 restore" "$RC $(own phase)"
    app_reads_state
    run BROKEN="$broken"
    assert_eq "the old one is waited for, then a new one begins" "0 1 no" \
        "$RC $(calls 'bash -o pipefail') $([[ "$LOG" == *"reports no success"* ]] && echo yes || echo no)"
    ended rolled-back-with-restore
done

new_box "the new version takes the box down each time"
ask 1.0.1 $R1 "$REF:good"
for (( runs = 1; runs < 30; runs++ )); do
    run CUT_OFF=new-app
    [[ $RC -eq 137 ]] || break
    reboot
    app_reads_state
    rm -f -- "$BOX/database/app"      # so that the next run starts it again
done
assert_eq "ends with the old version, after the first attempt and three more" "5 rolled-back cut-off-too-often $OLD" \
    "$runs $(own outcome) $(own message) $(app_image)"

new_box "the restore takes the box down each time"
ask 1.0.1 $R1 "$REF:broken-migrates"
for (( runs = 1; runs < 30; runs++ )); do
    run CUT_OFF=restoring
    [[ $RC -eq 137 ]] || break
    reboot
    app_reads_state
done
assert_eq "ends, too, and says so" "12 rollback-failed cut-off-too-often $OLD 1.0.1" \
    "$runs $(own outcome) $(own message) $(app_image) $(own rolledBackVersion)"
run LATER=40
assert_eq "…and keeps the dump" yes "$([[ "$(backups)" =~ $DUMP ]] && echo yes)"
new_box "the old version takes the box down each time"
ask 1.0.1 $R1 "$REF:broken-migrates"
for (( runs = 1; runs < 30; runs++ )); do
    run CUT_OFF=old-app
    [[ $RC -eq 137 && "$(own outcome)" == in-progress ]] || break
    app_reads_state
    rm -f -- "$BOX/database/app"
done
assert_eq "the state ends, even if the last start is what cuts it off" "12 137 rollback-failed" "$runs $RC $(own outcome)"

from migrates-in-rollback "own state cannot be written any more"
before="$(app_image)"
run BROKEN=state
assert_eq "uncounted, nothing is done" "1 0 0 $before" "$RC $(starts) $(calls 'stop app') $(app_image)"
from migrates-in-rollback "own state without a phase"
sed -i '/"phase"/d' "$BOX/own/state.json"
run
assert_eq "something runs, and nobody claims it was not swapped" "0 rollback-failed state-unusable 1" "$RC $(own outcome) $(own message) $(starts)"
run LATER=40
assert_eq "the dump stays" yes "$([[ "$(backups)" =~ $DUMP ]] && echo yes)"
from migrates-in-swap "own state lost after the swap"
rm -f -- "$BOX/own/state.json"
run LATER=40
assert_eq "the dump stays" yes "$([[ "$(backups)" =~ $DUMP ]] && echo yes)"

verdict run-cut-off.sh

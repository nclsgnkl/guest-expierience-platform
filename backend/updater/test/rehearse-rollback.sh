#!/usr/bin/env bash
# rehearse-rollback.sh — the rollback ladder, rehearsed against a real
# compose unit.
#
#   sudo backend/updater/test/rehearse-rollback.sh A|B|C|D|E|all
#
# A  a derived image whose entrypoint never becomes ready (`sleep infinity`)
#    → health-timeout → the previous image is restarted and is healthy
#    → outcome rolled-back, rolledBack true, message health-timeout, the
#    marker intact, exactly TWO app starts (new image, old image).
# B  a second tag of the good image, and a hook (GXP_REHEARSAL_AFTER_DUMP)
#    that plants a `success = false` row in flyway_schema_history AFTER the
#    dump → the new image refuses (flyway-failed) → the schema history is
#    not the one from before → the dump is restored at once (a table
#    `leftover_v999` planted after the dump must be GONE) → the old image
#    boots → outcome rolled-back-with-restore, message flyway-failed, marker
#    intact, the planted row gone, TWO app starts.
# C  the image of A, and a hook that does what a migration would: a succeeded
#    row, a new table, existing data rewritten. → restored: the data is there,
#    timetable and map tiles are empty, the app is ready. Then the same with a
#    dump cut off at 30 and 70 % → rollback-failed, the database untouched, the
#    old image started. Last the restore alone, cut off at many more places.
# D  `kill -9` and a power cut right after the new version was started, the request
#    gone. A good version → the next run says applied. The migration and the image
#    of C → the next run restores: the data is there, the app is ready.
# E  `kill -9` in the middle of the restore of a large table, once for the updater
#    alone and once together with the database → the next run restores again: the
#    data is there, the app is ready.
#
# Throwaway compose project, cleaned up afterwards (see rehearsal-lib.sh);
# the derived image is removed as well.
# shellcheck source=rehearsal-lib.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/rehearsal-lib.sh"

scenario="${1:-all}"
case "$scenario" in
    A|B|C|D|E|all) ;;
    *) echo "usage: rehearse-rollback.sh A|B|C|D|E|all" >&2; exit 2 ;;
esac

schema_owner() {
    sql "SELECT pg_get_userbyid(nspowner), nspacl FROM pg_namespace WHERE nspname = 'public'"
}

scenario_a() {
    say "scenario A — an image that never becomes ready"
    prepare_project
    mkdir -p -- "$WORK/context-a"
    printf 'FROM %s\nENTRYPOINT ["sleep","infinity"]\n' "$BASE_IMAGE" > "$WORK/context-a/Dockerfile"
    docker build -q -t gxp-rehearsal:a -- "$WORK/context-a" >/dev/null
    DERIVED_IMAGES+=(gxp-rehearsal:a)
    ID="$(image_id gxp-rehearsal:a)"
    create_marker
    REQUESTED="$(utc 0)"
    write_desired 9.9.9 gxp-rehearsal:a "$ID" "$(utc -60)" "$REQUESTED"
    sleep 1
    T0="$(date +%s)"
    GXP_HEALTH_TIMEOUT=40 run_updater
    assert_eq "updater exit code" 0 "$UPDATER_RC"
    assert_eq "state.outcome" rolled-back "$(state outcome)"
    assert_eq "state.rolledBack" true "$(state_bool rolledBack)"
    assert_eq "state.message" health-timeout "$(state message)"
    assert_eq "state.attemptedVersion" 9.9.9 "$(state attemptedVersion)"
    assert_eq "state.rolledBackVersion" 9.9.9 "$(state rolledBackVersion)"
    assert_eq "state.currentImage (the old one)" "$BASE_IMAGE" "$(state currentImage)"
    assert_eq "state.previousImage" "$BASE_IMAGE" "$(state previousImage)"
    assert_eq "state.currentVersion (unknown before the first applied update)" "" "$(state currentVersion)"
    assert_eq ".env GXP_IMAGE back to the old image" "$BASE_IMAGE" "$(env_image)"
    assert_eq "running container image" "$BASE_IMAGE" "$(docker inspect -f '{{.Config.Image}}' -- "$(compose ps -q app)")"
    assert_eq "/api/system/ready (old image serving)" 200 "$(ready_status)"
    assert_eq "marker intact" written-before-the-update "$(marker)"
    assert_eq "app starts (new image, then the old one)" 2 "$(app_starts "$T0")"
    assert_ok "the image that failed is gone" bash -c '! docker image inspect gxp-rehearsal:a'
    assert_ok "...the running one is not" docker image inspect "$BASE_IMAGE"
    assert_eq "dump was taken" 1 "$(find "$BACKUPS" -maxdepth 1 -type f -name 'pre-update-9.9.9-*.dump' | wc -l)"
    say "the hold rule on the host: the same request again → no second attempt"
    before="$(cat "$EXCHANGE/state.json")"
    write_desired 9.9.9 gxp-rehearsal:a "$ID" "$(utc -60)" "$REQUESTED"   # the app dropped it when it started
    run_updater
    assert_eq "state unchanged" "$before" "$(cat "$EXCHANGE/state.json")"
    assert_eq "still two app starts" 2 "$(app_starts "$T0")"
    say "state.json cut off, so the app asks for the same version again → refused, state.json is whole again"
    truncate -s 40 -- "$EXCHANGE/state.json"
    DESIRED_BY=auto write_desired 9.9.9 gxp-rehearsal:a "$ID" "$(utc -60)" "$(utc 5)"
    run_updater
    assert_eq "state.outcome" already-rolled-back "$(state outcome)"
    assert_eq "state.rolledBackVersion" 9.9.9 "$(state rolledBackVersion)"
    assert_eq "still two app starts" 2 "$(app_starts "$T0")"
    cleanup
}

scenario_b() {
    say "scenario B — a failed migration row planted after the dump"
    prepare_project
    TAG="gxp-rehearsal:b"
    tag_base "$TAG"
    ID="$(image_id "$TAG")"
    create_marker
    cat > "$WORK/after-dump.sh" <<EOF
#!/usr/bin/env bash
# rehearsal hook: plant a failed migration AFTER the dump (scenario B)
set -euo pipefail
docker compose --project-directory "$COMPOSE_DIR" --project-name "$PROJECT" exec -T db psql -U gxp -d gxp -tAc \\
  "INSERT INTO flyway_schema_history (installed_rank, version, description, type, script, checksum, installed_by, installed_on, execution_time, success) VALUES (999, '999', 'rehearsal', 'SQL', 'V999__rehearsal.sql', 0, 'gxp', now(), 0, false)" >/dev/null
# and an object a SUCCEEDED migration would have created: not in the dump, must not survive the restore
docker compose --project-directory "$COMPOSE_DIR" --project-name "$PROJECT" exec -T db psql -U gxp -d gxp -tAc \\
  "CREATE TABLE leftover_v999(v int)" >/dev/null
EOF
    write_desired 9.9.9 "$TAG" "$ID" "$(utc -60)" "$(utc 0)"
    sleep 1
    T0="$(date +%s)"
    owner="$(schema_owner)"
    GXP_HEALTH_TIMEOUT=120 run_updater GXP_REHEARSAL_AFTER_DUMP="$WORK/after-dump.sh"
    assert_eq "updater exit code" 0 "$UPDATER_RC"
    assert_eq "state.outcome" rolled-back-with-restore "$(state outcome)"
    assert_eq "state.rolledBack" true "$(state_bool rolledBack)"
    assert_eq "state.message (why the new image failed)" flyway-failed "$(state message)"
    assert_eq "updater log names the one failed boot" 1 "$(printf '%s\n' "$UPDATER_LOG" | grep -c 'unhealthy (flyway-failed)')"
    assert_eq "state.currentImage (the old one)" "$BASE_IMAGE" "$(state currentImage)"
    assert_eq ".env GXP_IMAGE back to the old image" "$BASE_IMAGE" "$(env_image)"
    assert_eq "running container image" "$BASE_IMAGE" "$(docker inspect -f '{{.Config.Image}}' -- "$(compose ps -q app)")"
    assert_eq "/api/system/ready (old image serving on the restored database)" 200 "$(ready_status)"
    assert_eq "marker intact (it was in the dump)" written-before-the-update "$(marker)"
    assert_eq "planted row gone" 0 "$(sql "SELECT count(*) FROM flyway_schema_history WHERE installed_rank = 999")"
    assert_eq "leftover table (created after the dump) is gone" 0 "$(sql "SELECT count(*) FROM pg_tables WHERE tablename = 'leftover_v999'")"
    assert_eq "public schema has its owner and rights again" "$owner" "$(schema_owner)"
    assert_eq "newest flyway row succeeded" t "$(sql 'SELECT success FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 1')"
    assert_eq "app starts (new image, old image after the restore)" 2 "$(app_starts "$T0")"
    cleanup
}

# everything the restore could touch, as one checksum (pg_dump names a random token in its \restrict lines)
database_sum() {
    compose exec -T db pg_dump -U gxp -d gxp | grep -v '^.\(un\)\?restrict ' | sha256sum
}

create_guests() { # NUMBER
    sql "CREATE TABLE rehearsal_guest(id int PRIMARY KEY, name text);
         INSERT INTO rehearsal_guest SELECT g, 'Familie Geheim ' || sha512(g::text::bytea)::text FROM generate_series(1, $1) g" >/dev/null
}
guests() {
    sql "SELECT count(*), sum(hashtextextended(name, id)) FROM rehearsal_guest"
}
migrations() {
    sql 'SELECT version, checksum, success FROM flyway_schema_history ORDER BY 1'
}

# hook_migration SUCCESS — writes $WORK/after-dump.sh: what a migration of the new release
# would do; with CUT_PERCENT it then cuts the dump off there
hook_migration() {
    cat > "$WORK/after-dump.sh" <<EOF
#!/usr/bin/env bash
# rehearsal hook, see hook_migration
set -euo pipefail
docker compose --project-directory "$COMPOSE_DIR" --project-name "$PROJECT" exec -T db psql -v ON_ERROR_STOP=1 -U gxp -d gxp -tAc \\
  "INSERT INTO flyway_schema_history (installed_rank, version, description, type, script, checksum, installed_by, execution_time, success)
       SELECT max(installed_rank) + 900, max(installed_rank) + 900, 'rehearsal', 'SQL', 'rehearsal.sql', 1, 'gxp', 0, $1 FROM flyway_schema_history;
   CREATE TABLE IF NOT EXISTS leftover_v999(v int);
   INSERT INTO leftover_v999 VALUES (7);
   UPDATE rehearsal_marker SET v = 'rewritten by the migration'" >/dev/null
if [[ -n "\${CUT_PERCENT:-}" ]]; then
    dump="\$(ls -t "$BACKUPS"/pre-update-*.dump | head -n 1)"
    truncate -s "\$(( \$(stat -c %s "\$dump") * CUT_PERCENT / 100 ))" "\$dump"
fi
EOF
}

scenario_c() {
    say "scenario C — a migration that succeeded, an image that never becomes ready"
    prepare_project
    mkdir -p -- "$WORK/context-c"
    printf 'FROM %s\nENTRYPOINT ["sleep","infinity"]\n' "$BASE_IMAGE" > "$WORK/context-c/Dockerfile"
    docker build -q -t gxp-rehearsal-kept:c -- "$WORK/context-c" >/dev/null
    docker tag gxp-rehearsal-kept:c gxp-rehearsal:c        # this name goes with the first rollback
    DERIVED_IMAGES+=(gxp-rehearsal:c gxp-rehearsal-kept:c)
    ID="$(image_id gxp-rehearsal:c)"
    create_marker
    create_guests 100000      # most of the dump, so that it is cut off in the middle of them
    sql "INSERT INTO transit_stop_index (stop_id, name, search, station, parent) SELECT g, 'stop', 'stop', true, '' FROM generate_series(1, 1000) g;
         INSERT INTO surroundings_tile (z, x, y, data) VALUES (1, 1, 1, 'tile')" >/dev/null
    guests="$(guests)"
    history="$(migrations)"
    hook_migration true
    write_desired 9.9.9 gxp-rehearsal:c "$ID" "$(utc -60)" "$(utc 0)"
    sleep 1
    T0="$(date +%s)"
    GXP_HEALTH_TIMEOUT=40 run_updater GXP_REHEARSAL_AFTER_DUMP="$WORK/after-dump.sh"
    assert_eq "updater exit code" 0 "$UPDATER_RC"
    assert_eq "state.outcome" rolled-back-with-restore "$(state outcome)"
    assert_eq "state.message (why the new image failed)" health-timeout "$(state message)"
    assert_eq "app starts (new image, old image after the restore)" 2 "$(app_starts "$T0")"
    assert_eq "running container image" "$BASE_IMAGE" "$(docker inspect -f '{{.Config.Image}}' -- "$(compose ps -q app)")"
    assert_eq "/api/system/ready" 200 "$(ready_status)"
    assert_eq "marker as before the update" written-before-the-update "$(marker)"
    assert_eq "every guest is back" "$guests" "$(guests)"
    assert_eq "schema history as before" "$history" "$(migrations)"
    assert_eq "the migration's table is gone" "" "$(sql "SELECT to_regclass('leftover_v999')")"
    assert_eq "timetable and map tiles are left to the app" "0 0" \
        "$(sql "SELECT (SELECT count(*) FROM transit_stop_index) || ' ' || (SELECT count(*) FROM surroundings_tile)")"

    docker tag gxp-rehearsal-kept:c gxp-rehearsal:c
    for percent in 30 70; do
        say "...the dump cut off at $percent %"
        write_desired 9.9.9 gxp-rehearsal:c "$ID" "$(utc -60)" "$(utc "$percent")"
        cat > "$WORK/cut.sh" <<EOF
CUT_PERCENT=$percent bash "$WORK/after-dump.sh"
docker compose --project-directory "$COMPOSE_DIR" --project-name "$PROJECT" exec -T db psql -U gxp -d gxp -tAc "SELECT count(*) FROM leftover_v999" > "$WORK/planted"
EOF
        T0="$(date +%s)"
        GXP_HEALTH_TIMEOUT=40 run_updater GXP_REHEARSAL_AFTER_DUMP="$WORK/cut.sh"
        assert_eq "updater exit code" 0 "$UPDATER_RC"
        assert_eq "state.outcome" rollback-failed "$(state outcome)"
        assert_eq "state.message" restore-failed "$(state message)"
        assert_ok "its dump is marked as kept" test -f "$BACKUPS/$(state backupFile).keep"
        assert_eq "every guest is there" "$guests" "$(guests)"
        assert_eq "the database is as the migration left it" "rewritten by the migration $(cat "$WORK/planted")" \
            "$(marker) $(sql 'SELECT count(*) FROM leftover_v999')"
        assert_eq "the old image is started" "2 $BASE_IMAGE" "$(app_starts "$T0") $(docker inspect -f '{{.Config.Image}}' -- "$(compose ps -q app)")"
    done

    say "...the restore alone, cut off anywhere"
    compose stop app >/dev/null 2>&1
    GXP_COMPOSE_DIR="$COMPOSE_DIR" GXP_COMPOSE_PROJECT="$PROJECT"
    assert_ok "dump" dump_database "$WORK/whole.dump"
    sql "CREATE TABLE after_the_dump(v int); UPDATE rehearsal_marker SET v = 'after the dump'" >/dev/null
    before="$(database_sum)"
    size="$(stat -c %s -- "$WORK/whole.dump")"
    restored=""
    for cut in 0 4 $(seq $((size / 12)) $((size / 12)) $((size - 1))) $((size - 300)) $((size - 40)) $((size - 4)) $((size - 1)); do
        head -c "$cut" -- "$WORK/whole.dump" > "$WORK/cut.dump"
        if restore_database "$WORK/cut.dump"; then restored="$restored $cut"; fi
    done
    assert_eq "no cut dump counts as restored" "" "$restored"
    assert_eq "not a byte of the database has changed" "$before" "$(database_sum)"
    assert_ok "the whole one is restored" restore_database "$WORK/whole.dump"
    assert_eq "...and what came after it is gone" "" "$(sql "SELECT to_regclass('after_the_dump')")"

    say "...the restore by hand, as backend/README.md has it"
    by_hand="$(sed -n '/^restore_dump() {$/,/^}$/p' "$BACKEND_DIR/README.md" | sed 's/sudo //')"
    assert_ok "found there" test -n "$by_hand"
    dumped="$(database_sum)"
    restore_by_hand() { (cd -- "$COMPOSE_DIR" && export COMPOSE_PROJECT_NAME="$PROJECT" && eval "$by_hand" && restore_dump) < "$1"; }
    sql "CREATE TABLE after_the_dump(v int); UPDATE rehearsal_marker SET v = 'after the dump'" >/dev/null
    before="$(database_sum)"
    restored=""
    for cut in 0 $((size / 10)) $((size / 2)) $((size * 9 / 10)) $((size - 40)) $((size - 1)); do
        head -c "$cut" -- "$WORK/whole.dump" > "$WORK/cut.dump"
        if restore_by_hand "$WORK/cut.dump" 2>/dev/null; then restored="$restored $cut"; fi
    done
    assert_eq "no cut dump counts as restored" "" "$restored"
    assert_eq "not a byte of the database has changed" "$before" "$(database_sum)"
    assert_ok "the whole one is restored" restore_by_hand "$WORK/whole.dump"
    assert_eq "...to the same database as the updater's own restore" "$dumped" "$(database_sum)"
    assert_eq "no guest's name in PostgreSQL's log" 0 "$(compose logs db 2>&1 | grep -c Geheim || true)"
    cleanup
}

# the next run after one that was killed: no request, no keys, nothing but the state
resume_updater() {
    rm -f -- "$EXCHANGE/desired-update.json"
    GXP_HEALTH_TIMEOUT=180 run_updater GXP_PUBLIC_KEYS="$WORK/none.pem"
    assert_eq "updater exit code" 0 "$UPDATER_RC"
}
assert_restored() { # GUESTS HISTORY
    assert_eq "state.outcome" rolled-back-with-restore "$(state outcome)"
    assert_eq "state.rolledBackVersion" 9.9.9 "$(state rolledBackVersion)"
    assert_eq ".env GXP_IMAGE back to the old image" "$BASE_IMAGE" "$(env_image)"
    assert_eq "running container image" "$BASE_IMAGE" "$(docker inspect -f '{{.Config.Image}}' -- "$(compose ps -q app)")"
    assert_eq "/api/system/ready" 200 "$(ready_status)"
    assert_eq "marker as before the update" written-before-the-update "$(marker)"
    assert_eq "every guest is back" "$1" "$(guests)"
    assert_eq "schema history as before" "$2" "$(migrations)"
    assert_eq "the migration's table is gone" "" "$(sql "SELECT to_regclass('leftover_v999')")"
    assert_eq "no guest's name in PostgreSQL's log" 0 "$(compose logs db 2>&1 | grep -c Geheim || true)"
}

new_app_runs() {
    local id
    id="$(compose ps -q --status running app 2>/dev/null)"
    [[ -n "$id" && "$(docker inspect -f '{{.Config.Image}}' -- "$id" 2>/dev/null)" == "$NEW" ]]
}

scenario_d() {
    say "scenario D — kill -9 and a power cut after the swap, a good version"
    prepare_project
    NEW=gxp-rehearsal:d
    tag_base "$NEW"
    create_marker
    create_guests 1000
    guests="$(guests)"
    history="$(migrations)"
    write_desired 9.9.8 "$NEW" "$(image_id "$NEW")" "$(utc -60)" "$(utc 0)"
    cut_off_updater new_app_runs
    assert_eq "shadow.phase" swap "$(shadow phase)"
    assert_eq "the app reads" in-progress "$(state outcome)"
    power_cut
    resume_updater
    assert_eq "state.outcome" applied "$(state outcome)"
    assert_eq "state.currentVersion" 9.9.8 "$(state currentVersion)"
    assert_eq "running container image" "$NEW $NEW" "$(env_image) $(docker inspect -f '{{.Config.Image}}' -- "$(compose ps -q app)")"
    assert_eq "/api/system/ready" 200 "$(ready_status)"
    assert_eq "every guest is there" "$guests" "$(guests)"
    cleanup

    say "...a version that migrates and never becomes ready"
    prepare_project
    mkdir -p -- "$WORK/context-d"
    printf 'FROM %s\nENTRYPOINT ["sleep","infinity"]\n' "$BASE_IMAGE" > "$WORK/context-d/Dockerfile"
    NEW=gxp-rehearsal:d-broken
    docker build -q -t "$NEW" -- "$WORK/context-d" >/dev/null
    DERIVED_IMAGES+=("$NEW")
    create_marker
    create_guests 1000
    hook_migration true
    write_desired 9.9.9 "$NEW" "$(image_id "$NEW")" "$(utc -60)" "$(utc 0)"
    cut_off_updater new_app_runs GXP_REHEARSAL_AFTER_DUMP="$WORK/after-dump.sh"
    assert_eq "shadow.phase" swap "$(shadow phase)"
    assert_eq "the migration has been there" "rewritten by the migration" "$(marker)"
    power_cut
    rm -f -- "$EXCHANGE/desired-update.json"
    GXP_HEALTH_TIMEOUT=60 run_updater
    assert_eq "updater exit code" 0 "$UPDATER_RC"
    assert_eq "state.message (why the new image failed)" health-timeout "$(state message)"
    assert_restored "$guests" "$history"
    cleanup
}

restore_runs() {
    [[ "$(sql "SELECT count(*) FROM pg_stat_activity WHERE state = 'active' AND query LIKE 'COPY public.rehearsal_guest % FROM stdin%' AND pid <> pg_backend_pid()" 2>/dev/null)" == 1 ]]
}

scenario_e() {
    say "scenario E — kill -9 in the middle of the restore"
    prepare_project
    NEW=gxp-rehearsal:e
    tag_base "$NEW"
    create_marker
    create_guests 2000000     # some seconds of COPY
    guests="$(guests)"
    history="$(migrations)"
    hook_migration false      # refused by the new version at once
    local what offset=0
    for what in true power_cut; do
        say "...then: $what"
        offset=$((offset + 1))
        DESIRED_BY=manual write_desired 9.9.9 "$NEW" "$(image_id "$NEW")" "$(utc -60)" "$(utc $offset)"
        cut_off_updater restore_runs GXP_REHEARSAL_AFTER_DUMP="$WORK/after-dump.sh"
        assert_eq "shadow.phase" restore "$(shadow phase)"
        assert_eq "no app runs" "" "$(compose ps -q --status running app)"
        "$what"
        resume_updater
        assert_restored "$guests" "$history"
    done
    cleanup
}

trap cleanup EXIT
case "$scenario" in
    A) scenario_a ;;
    B) scenario_b ;;
    C) scenario_c ;;
    D) scenario_d ;;
    E) scenario_e ;;
    all) scenario_a; scenario_b; scenario_c; scenario_d; scenario_e ;;
esac
trap - EXIT
verdict "rehearse-rollback $scenario"

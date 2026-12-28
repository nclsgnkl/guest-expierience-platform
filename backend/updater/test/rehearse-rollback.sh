#!/usr/bin/env bash
# rehearse-rollback.sh — the rollback ladder, rehearsed against a real
# compose unit.
#
#   sudo backend/updater/test/rehearse-rollback.sh A|B|C|all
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
#
# Throwaway compose project, cleaned up afterwards (see rehearsal-lib.sh);
# the derived image is removed as well.
# shellcheck source=rehearsal-lib.sh
source "$(dirname -- "${BASH_SOURCE[0]}")/rehearsal-lib.sh"

scenario="${1:-all}"
case "$scenario" in
    A|B|C|all) ;;
    *) echo "usage: rehearse-rollback.sh A|B|C|all" >&2; exit 2 ;;
esac

schema_owner() {
    sql "SELECT pg_get_userbyid(nspowner), nspacl FROM pg_namespace WHERE nspname = 'public'"
}

scenario_a() {
    say "scenario A — an image that never becomes ready"
    prepare_project
    mkdir -p -- "$WORK/context-a"
    printf 'FROM %s\nENTRYPOINT ["sleep","infinity"]\n' "$BASE_IMAGE" > "$WORK/context-a/Dockerfile"
    docker build -q -t gxp-backend:rehearsal-a -- "$WORK/context-a" >/dev/null
    DERIVED_IMAGES+=(gxp-backend:rehearsal-a)
    ID="$(image_id gxp-backend:rehearsal-a)"
    create_marker
    REQUESTED="$(utc 0)"
    write_desired 9.9.9 gxp-backend:rehearsal-a "$ID" "$(utc -60)" "$REQUESTED"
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
    assert_eq "dump was taken" 1 "$(find "$BACKUPS" -maxdepth 1 -type f -name 'pre-update-9.9.9-*.dump' | wc -l)"
    say "the hold rule on the host: the same request again → no second attempt"
    before="$(cat "$EXCHANGE/state.json")"
    write_desired 9.9.9 gxp-backend:rehearsal-a "$ID" "$(utc -60)" "$REQUESTED"   # the app dropped it when it started
    run_updater
    assert_eq "state unchanged" "$before" "$(cat "$EXCHANGE/state.json")"
    assert_eq "still two app starts" 2 "$(app_starts "$T0")"
    say "state.json cut off, so the app asks for the same version again → refused, state.json is whole again"
    truncate -s 40 -- "$EXCHANGE/state.json"
    DESIRED_BY=auto write_desired 9.9.9 gxp-backend:rehearsal-a "$ID" "$(utc -60)" "$(utc 5)"
    run_updater
    assert_eq "state.outcome" already-rolled-back "$(state outcome)"
    assert_eq "state.rolledBackVersion" 9.9.9 "$(state rolledBackVersion)"
    assert_eq "still two app starts" 2 "$(app_starts "$T0")"
    cleanup
}

scenario_b() {
    say "scenario B — a failed migration row planted after the dump"
    prepare_project
    TAG="gxp-backend:rehearsal-b"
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
    assert_eq "updater log names the one failed boot" 1 "$(printf '%s\n' "$UPDATER_LOG" | grep -c 'flyway-failed')"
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

scenario_c() {
    say "scenario C — a migration that succeeded, an image that never becomes ready"
    prepare_project
    mkdir -p -- "$WORK/context-c"
    printf 'FROM %s\nENTRYPOINT ["sleep","infinity"]\n' "$BASE_IMAGE" > "$WORK/context-c/Dockerfile"
    docker build -q -t gxp-backend:rehearsal-c -- "$WORK/context-c" >/dev/null
    DERIVED_IMAGES+=(gxp-backend:rehearsal-c)
    ID="$(image_id gxp-backend:rehearsal-c)"
    create_marker
    # most of the dump, so that it is cut off in the middle of the guests
    sql "CREATE TABLE rehearsal_guest(id int PRIMARY KEY, name text);
         INSERT INTO rehearsal_guest SELECT g, 'Familie Geheim ' || sha512(g::text::bytea)::text FROM generate_series(1, 100000) g;
         INSERT INTO transit_stop_index (stop_id, name, search, station, parent) SELECT g, 'stop', 'stop', true, '' FROM generate_series(1, 1000) g;
         INSERT INTO surroundings_tile (z, x, y, data) VALUES (1, 1, 1, 'tile')" >/dev/null
    guests="$(sql "SELECT count(*), md5(string_agg(name, ',' ORDER BY id)) FROM rehearsal_guest")"
    history="$(sql 'SELECT version, checksum, success FROM flyway_schema_history ORDER BY 1')"
    cat > "$WORK/after-dump.sh" <<EOF
#!/usr/bin/env bash
# rehearsal hook: what a migration of the new release would do; then cut the dump off at CUT_PERCENT
set -euo pipefail
docker compose --project-directory "$COMPOSE_DIR" --project-name "$PROJECT" exec -T db psql -v ON_ERROR_STOP=1 -U gxp -d gxp -tAc \\
  "INSERT INTO flyway_schema_history (installed_rank, version, description, type, script, checksum, installed_by, execution_time, success)
       SELECT max(installed_rank) + 900, max(installed_rank) + 900, 'rehearsal', 'SQL', 'rehearsal.sql', 1, 'gxp', 0, true FROM flyway_schema_history;
   CREATE TABLE IF NOT EXISTS leftover_v999(v int);
   INSERT INTO leftover_v999 VALUES (7);
   UPDATE rehearsal_marker SET v = 'rewritten by the migration'" >/dev/null
if [[ -n "\${CUT_PERCENT:-}" ]]; then
    dump="\$(ls -t "$BACKUPS"/pre-update-*.dump | head -n 1)"
    truncate -s "\$(( \$(stat -c %s "\$dump") * CUT_PERCENT / 100 ))" "\$dump"
fi
EOF
    write_desired 9.9.9 gxp-backend:rehearsal-c "$ID" "$(utc -60)" "$(utc 0)"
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
    assert_eq "every guest is back" "$guests" "$(sql "SELECT count(*), md5(string_agg(name, ',' ORDER BY id)) FROM rehearsal_guest")"
    assert_eq "schema history as before" "$history" "$(sql 'SELECT version, checksum, success FROM flyway_schema_history ORDER BY 1')"
    assert_eq "the migration's table is gone" "" "$(sql "SELECT to_regclass('leftover_v999')")"
    assert_eq "timetable and map tiles are left to the app" "0 0" \
        "$(sql "SELECT (SELECT count(*) FROM transit_stop_index) || ' ' || (SELECT count(*) FROM surroundings_tile)")"

    for percent in 30 70; do
        say "...the dump cut off at $percent %"
        write_desired 9.9.9 gxp-backend:rehearsal-c "$ID" "$(utc -60)" "$(utc "$percent")"
        cat > "$WORK/cut.sh" <<EOF
CUT_PERCENT=$percent bash "$WORK/after-dump.sh"
docker compose --project-directory "$COMPOSE_DIR" --project-name "$PROJECT" exec -T db psql -U gxp -d gxp -tAc "SELECT count(*) FROM leftover_v999" > "$WORK/planted"
EOF
        T0="$(date +%s)"
        GXP_HEALTH_TIMEOUT=40 run_updater GXP_REHEARSAL_AFTER_DUMP="$WORK/cut.sh"
        assert_eq "updater exit code" 0 "$UPDATER_RC"
        assert_eq "state.outcome" rollback-failed "$(state outcome)"
        assert_eq "state.message" restore-failed "$(state message)"
        assert_eq "every guest is there" "$guests" "$(sql "SELECT count(*), md5(string_agg(name, ',' ORDER BY id)) FROM rehearsal_guest")"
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
    assert_eq "no guest's name in PostgreSQL's log" 0 "$(compose logs db 2>&1 | grep -c Geheim || true)"
    cleanup
}

trap cleanup EXIT
case "$scenario" in
    A) scenario_a ;;
    B) scenario_b ;;
    C) scenario_c ;;
    all) scenario_a; scenario_b; scenario_c ;;
esac
trap - EXIT
verdict "rehearse-rollback $scenario"

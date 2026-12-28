#!/usr/bin/env bash
# desired-lib.sh — the test keys and what the app would write: a signed
# desired-update.json. Sourced after gxp-updater.sh; needs BACKEND_DIR,
# REPO_DIR and EXCHANGE.
TEST_PRIVATE_KEY="$BACKEND_DIR/app/src/test/resources/update/test-signing-private-key.pem"
TEST_PRIVATE_KEY_2="$BACKEND_DIR/app/src/test/resources/update/test-signing-private-key-2.pem"   # the dormant test key
TEST_PUBLIC_KEY_1="$BACKEND_DIR/app/src/test/resources/update/test-signing-public-key.pem"
TEST_PUBLIC_KEY_2="$BACKEND_DIR/app/src/test/resources/update/test-signing-public-key-2.pem"
TEST_PUBLIC_KEY="$BACKEND_DIR/app/src/test/resources/update/test-signing-public-keys.pem"   # the two-key TEST set
SIGN="$REPO_DIR/tools/update/sign-manifest.sh"

# write_desired VERSION ARTIFACT SHA APPLY_NOT_BEFORE REQUESTED_AT — signs with the TEST key
# (SIGN_KEY overrides; TRUSTED_KEYS_PEM adds a rotation line), writes atomically.
# DESIRED_CHANNEL (stable), DESIRED_BY (manual) and DESIRED_MINIMUM (none) set what their names say.
write_desired() {
    local version="$1" artifact="$2" sha="$3" not_before="$4" requested="$5" channel="${DESIRED_CHANNEL:-stable}" out
    local -a extra=()
    [[ -z "${TRUSTED_KEYS_PEM:-}" ]] || extra=(--trusted-keys "$TRUSTED_KEYS_PEM")
    [[ -z "${DESIRED_MINIMUM:-}" ]] || extra+=(--minimum-from-version "$DESIRED_MINIMUM")
    out="$(mktemp -d)"
    "$SIGN" "${SIGN_KEY:-$TEST_PRIVATE_KEY}" "$out" --channel "$channel" --version "$version" --artifact-ref "$artifact" \
        --sha256 "$sha" --published-at "$requested" "${extra[@]}" >/dev/null
    {
        printf '{\n'
        printf '  "schemaVersion": 1,\n'
        printf '  "version": "%s",\n' "$version"
        printf '  "artifactRef": "%s",\n' "$artifact"
        printf '  "sha256": "%s",\n' "$sha"
        printf '  "requestedAt": "%s",\n' "$requested"
        printf '  "requestedBy": "%s",\n' "${DESIRED_BY:-manual}"
        printf '  "applyNotBefore": "%s",\n' "$not_before"
        printf '  "applyWindowSeconds": 7200,\n'
        printf '  "manifest": "%s",\n' "$(base64 -w0 < "$out/$channel.json")"
        printf '  "signature": "%s"\n' "$(cat "$out/$channel.json.sig")"
        printf '}\n'
    } | place_file "$EXCHANGE" desired-update.json 0644 "$(dirname -- "$EXCHANGE")"
    rm -rf -- "$out"
}

utc() { # OFFSET-SECONDS → instant
    date -u -d "@$(( $(date -u +%s) + $1 ))" +%Y-%m-%dT%H:%M:%SZ
}

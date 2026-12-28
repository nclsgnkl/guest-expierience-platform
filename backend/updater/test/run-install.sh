#!/usr/bin/env bash
# run-install.sh — install.sh against the directories of a real box, but with a mocked
# `docker` and `systemctl`: what it refuses, and that a second run loses nothing. The
# real units are the part of rehearse-systemd.sh.
#
#   bash backend/updater/test/run-install.sh
#
# Runs in a mount namespace of its own: /etc, /var/lib, /usr/local/lib and /run are
# empty copies there, the ones of this machine stay as they are. As a normal user in a
# user namespace, too, or through sudo where that is not allowed (GitHub's runners).
set -euo pipefail
export LC_ALL=C

if [[ "${GXP_IN_NAMESPACE:-}" != 1 ]]; then
    if [[ $EUID -eq 0 ]]; then exec env GXP_IN_NAMESPACE=1 unshare -m -- bash "$0"; fi
    if unshare -rm true 2>/dev/null; then exec env GXP_IN_NAMESPACE=1 unshare -rm -- bash "$0"; fi
    exec sudo -n -- env GXP_IN_NAMESPACE=1 unshare -m -- bash "$0"
fi
[[ "$(readlink /proc/self/ns/mnt)" != "$(readlink /proc/$PPID/ns/mnt)" ]] || { echo "no mount namespace of its own" >&2; exit 2; }

TEST_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
UPDATER_DIR="$(cd -- "$TEST_DIR/.." && pwd -P)"
TEST_KEYS="$(cd -- "$UPDATER_DIR/../app/src/test/resources/update" && pwd -P)"
ROOT="$(mktemp -d)"
trap 'rm -rf -- "${ROOT:?}"' EXIT
mount --make-rprivate /
mkdir -p -- "$ROOT/etc"
for f in passwd group nsswitch.conf ld.so.cache ld.so.conf ld.so.conf.d alternatives ssl/openssl.cnf; do
    [[ ! -e "/etc/$f" ]] || (cd /etc && cp -rL --parents -- "$f" "$ROOT/etc/" 2>/dev/null) || true
done
mkdir -p -- "$ROOT/etc/systemd/system" "$ROOT/var-lib" "$ROOT/local-lib" "$ROOT/run/lock" "$ROOT/bin" "$ROOT/opt"
mount --bind "$ROOT/etc" /etc
mount --bind "$ROOT/var-lib" /var/lib
mount --bind "$ROOT/local-lib" /usr/local/lib
mount --bind "$ROOT/run" /run
mount --bind "$ROOT/opt" /opt

GXP_UPDATER_LIBRARY_ONLY=1
# shellcheck source=../gxp-updater.sh
source "$UPDATER_DIR/gxp-updater.sh"
unset GXP_UPDATER_LIBRARY_ONLY

CASE="" checks=0 failures=0
assert_eq() { # LABEL EXPECTED ACTUAL
    checks=$((checks + 1))
    if [[ "$2" != "$3" ]]; then
        printf 'FAIL %s: %s: expected [%s] got [%s]\n' "$CASE" "$1" "$2" "$3"
        failures=$((failures + 1))
    fi
}

# ---------------------------------------------------------------- the box
IMAGE=ghcr.io/example/gxp-backend@sha256:$(printf 'a%.0s' {1..64})
BOX=/opt/gxp/backend STATE=/var/lib/gxp-updater/state.json
export MOCK="$ROOT/mock"           # files that say what is wrong; `calls`: what systemctl was told
mkdir -p -- "$BOX" "$MOCK"
: > "$BOX/compose.yaml"
cat > "$ROOT/bin/docker" <<'EOF'
#!/usr/bin/env bash
M="$(dirname -- "$0")/../mock"
[[ "$DOCKER_CONFIG" == /etc/gxp/docker && -z "${GXP_IMAGE:-}" ]] || { echo "not as the updater calls it" >&2; exit 9; }
case "$*" in
    *' config')
        . /opt/gxp/backend/.env
        [[ -n "${GXP_DB_PASSWORD:-}" ]] || { echo 'required variable GXP_DB_PASSWORD is missing a value' >&2; exit 1; }
        printf 'services:\n  app:\n    environment:\n      GXP_DB_PASSWORD: %s\n' "$GXP_DB_PASSWORD"
        [[ -e "$M/old-compose" ]] || printf '      GXP_UPDATE_CHANNEL: %s\n' "${GXP_UPDATE_CHANNEL:-stable}"
        printf '    image: %s\n  db:\n    image: postgres\n' "$GXP_IMAGE" ;;
    'volume inspect'*) [[ ! -e "$M/no-volume" ]] ;;
    'manifest inspect'*) if [[ -e "$M/registry" ]]; then cat -- "$M/registry" >&2; exit 1; fi; echo '{}' ;;
    *) exit 9 ;;
esac
EOF
cat > "$ROOT/bin/systemctl" <<'EOF'
#!/usr/bin/env bash
M="$(dirname -- "$0")/../mock"
[[ "$1" != cat ]] || { [[ ! -e "$M/no-docker-unit" ]]; exit; }
echo "$*" >> "$M/calls"
EOF
chmod 0755 -- "$ROOT/bin/"*
env_file() { printf 'GXP_DB_PASSWORD=geheim\nGXP_IMAGE=%s\n%s\n' "$IMAGE" "${1-GXP_UPDATE_CHANNEL=int}" > "$BOX/.env"; }

release() { # NAME CHANNEL PUBLIC-KEY... — a copy of this directory with keys for one channel
    local dir="$ROOT/$1/backend"
    mkdir -p -- "$dir/updater" "$dir/app/src/main/resources/update"
    cp -- "$UPDATER_DIR"/{install.sh,gxp-updater.sh,gxp-updater.service,gxp-updater.timer,updater.conf.example} "$dir/updater/"
    cat -- "${@:3}" > "$dir/app/src/main/resources/update/$2-public-keys.pem"
}
KEY_1="$TEST_KEYS/test-signing-public-key.pem" KEY_2="$TEST_KEYS/test-signing-public-key-2.pem" KEY_3="$ROOT/key-3.pem"
openssl genpkey -algorithm ed25519 | openssl pkey -pubout > "$KEY_3"
release now int "$KEY_1" "$KEY_2"
release rotated int "$KEY_3" "$KEY_2"
release one-key int "$KEY_1"

install_from() { # RELEASE ARGUMENT... → RC, OUT
    : > "$MOCK/calls"
    RC=0
    OUT="$(PATH="$ROOT/bin:$PATH" timeout 90 bash "$ROOT/$1/backend/updater/install.sh" "${@:2}" 2>&1)" || RC=$?
    assert_eq "no password in what it says" no "$([[ "$OUT" == *geheim* ]] && echo yes || echo no)"
}
everything() { find /etc/gxp /etc/systemd/system /usr/local/lib /var/lib -type f -exec sha256sum {} + 2>/dev/null | sort; find /etc /usr/local/lib /var/lib -printf '%p %m %u\n' | sort; }
refused() { # WORDS ARGUMENT... — by the release `now`, and nothing has changed
    local before
    before="$(everything)"
    install_from "${RELEASE:-now}" "${@:2}"
    assert_eq "refused" "1 yes" "$RC $([[ "$OUT" == *"$1"* ]] && echo yes || echo "$OUT")"
    assert_eq "nothing changed" "$before" "$(everything)"
    assert_eq "systemd left alone" "" "$(cat -- "$MOCK/calls")"
}
INT=(--channel int --current-version 1.0.0-5)
own() { optional_string_field "$STATE" "$1"; }

# ---------------------------------------------------------------- what has to be there first
env_file
for arguments in "" "--channel int" "--current-version 1.0.0-5" "--channel main --current-version 1.0.0-5" "--channel" \
    "--uninstall --channel int" "--channel int --current-version 1.0.0-5 --force"; do
    CASE="arguments [$arguments]"
    install_from now $arguments
    assert_eq "usage" "2 yes" "$RC $([[ "$OUT" == usage:* ]] && echo yes)"
done
CASE="no version";       refused "is not a version" --channel int --current-version latest
CASE="leading zero";     refused "is not a version" --channel int --current-version 1.0.0-05
CASE="no keys";          env_file ""; refused "stable-public-keys.pem is missing" --channel stable --current-version 1.0.0-5; env_file
CASE="one key";          RELEASE=one-key refused "key 1 (active) and key 2 (offline)" "${INT[@]}"
CASE="other channel";    env_file GXP_UPDATE_CHANNEL=stable; refused "Set GXP_UPDATE_CHANNEL=int" "${INT[@]}"
CASE="no channel";       env_file ""; refused "Set GXP_UPDATE_CHANNEL=int" "${INT[@]}"
CASE="incomplete .env";  echo "GXP_IMAGE=$IMAGE" > "$BOX/.env"; refused "GXP_DB_PASSWORD is missing" "${INT[@]}"; env_file
CASE="old compose.yaml"; : > "$MOCK/old-compose"; refused "copy the one of this release" "${INT[@]}"; rm -- "$MOCK/old-compose"
CASE="no volume";        : > "$MOCK/no-volume"; refused "docker compose up -d --no-build" "${INT[@]}"; rm -- "$MOCK/no-volume"
CASE="no docker unit";   : > "$MOCK/no-docker-unit"; refused "no docker.service" "${INT[@]}"; rm -- "$MOCK/no-docker-unit"
CASE="no login";         echo 'Get "https://ghcr.io/v2/": denied' > "$MOCK/registry"
refused "sudo docker --config /etc/gxp/docker login ghcr.io" "${INT[@]}"; rm -- "$MOCK/registry"
CASE="no compose.yaml";  mv -- "$BOX/compose.yaml" "$ROOT/"; refused "set GXP_COMPOSE_DIR there" "${INT[@]}"; mv -- "$ROOT/compose.yaml" "$BOX/"

# ---------------------------------------------------------------- the first time
CASE="first time"
mkdir -p -m 0700 -- /etc/gxp/docker                 # as `docker login` leaves it
echo '{"auths":{}}' > /etc/gxp/docker/config.json
echo 'dial tcp: lookup ghcr.io: no such host' > "$MOCK/registry"
install_from now "${INT[@]}"
assert_eq "installed, though the registry does not answer" "0 yes" "$RC $([[ "$OUT" == *WARNING* ]] && echo yes || echo "$OUT")"
rm -- "$MOCK/registry"
assert_eq "channel" GXP_CHANNEL=int "$(grep '^GXP_CHANNEL' /etc/gxp/updater.conf)"
assert_eq "keys of this channel" same "$(cmp -s /etc/gxp/update-signing-public-keys.pem "$ROOT/now/backend/app/src/main/resources/update/int-public-keys.pem" && echo same)"
assert_eq "state" "none 1.0.0-5 $IMAGE" "$(own outcome) $(own currentVersion) $(own currentImage)"
assert_eq "only root reads login, configuration, state and backups" "700 600 600 700 600 700" \
    "$(stat -c %a /etc/gxp/docker /etc/gxp/docker/config.json /etc/gxp/updater.conf /var/lib/gxp-updater "$STATE" /var/lib/gxp/backups | tr '\n' ' ' | sed 's/ $//')"
assert_eq "timer on" yes "$([[ "$(tr '\n' ';' < "$MOCK/calls")" == "daemon-reload;enable gxp-updater.timer;restart gxp-updater.timer;" ]] && echo yes || cat -- "$MOCK/calls")"
assert_eq "both keys are named" 2 "$(grep -c 'It trusts key [12], SHA-256 [0-9a-f]\{64\}$' <<< "$OUT")"

# ---------------------------------------------------------------- again, with everything a box collects
CASE="again"
T2="$(pem_tokens "$KEY_2")" T3="$(pem_tokens "$KEY_3")"
sed -i "s/\"currentVersion\": .*/\"currentVersion\": \"1.0.9\",/; s/\"rolledBackVersion\": .*/\"rolledBackVersion\": \"1.0.10\"/" "$STATE"
sed -i 's/^GXP_KEEP_BACKUPS=.*/GXP_KEEP_BACKUPS=3/' /etc/gxp/updater.conf
echo dump > /var/lib/gxp/backups/pre-update-1.0.9-20260901T100000Z.dump
echo old > /usr/local/lib/gxp/gxp-updater.sh
kept() { cat -- "$STATE" /etc/gxp/updater.conf /etc/gxp/docker/config.json /var/lib/gxp/backups/*; }
before="$(kept)"
install_from now "${INT[@]}"
assert_eq "state, configuration, login and backups are as before" "0 $before" "$RC $(kept)"
assert_eq "the script is the new one" same "$(cmp -s /usr/local/lib/gxp/gxp-updater.sh "$UPDATER_DIR/gxp-updater.sh" && echo same)"
CASE="other keys"
RELEASE=rotated refused "add --replace-key" "${INT[@]}"
CASE="the keys the box has rotated to"
sed -i "s|\"trustedKeys\": .*|\"trustedKeys\": \"$T3,$T2\",|; s/\"trustedKeysVersion\": .*/\"trustedKeysVersion\": \"1.0.8\",/" "$STATE"
before="$(cat -- "$STATE")"
install_from rotated "${INT[@]}"
assert_eq "no change of trust, no question" "0 $before" "$RC $(cat -- "$STATE")"
CASE="older keys after a rotation"
RELEASE=now refused "add --replace-key" "${INT[@]}"
install_from now "${INT[@]}" --replace-key
assert_eq "on purpose only" "0 ||1.0.9" "$RC $(own trustedKeys)|$(own trustedKeysVersion)|$(own currentVersion)"
CASE="other channel, installed already"
release stable stable "$KEY_1" "$KEY_2"
env_file GXP_UPDATE_CHANNEL=stable
RELEASE=stable refused "installed for the channel int" --channel stable --current-version 1.0.0-5
env_file

# ---------------------------------------------------------------- not under a running attempt
sed -i 's/^LOCK_WAIT=.*/LOCK_WAIT=1/' "$ROOT/now/backend/updater/install.sh"
exec 8> /run/lock/gxp-updater.lock
flock 8
CASE="install during a run";   refused "An update is running right now" "${INT[@]}"
CASE="uninstall during a run"; refused "An update is running right now" --uninstall
exec 8>&-
CASE="uninstall, attempt cut off"
sed -i 's/"outcome": ".*"/"outcome": "in-progress"/' "$STATE"
refused "only the updater knows how to finish it" --uninstall

CASE="attempt ended by hand, as in backend/README.md"
refused "backend/README.md" --uninstall
dump=/var/lib/gxp/backups/pre-update-1.0.10-20260902T100000Z.dump
touch "$dump" "$dump.keep"
rm -- "$STATE"
install_from now --channel int --current-version 1.0.9
assert_eq "installs again, with the version it is told" "0 none 1.0.9 $IMAGE" "$RC $(own outcome) $(own currentVersion) $(own currentImage)"
assert_eq "the marked backup is still there" 2 "$(ls "$dump" "$dump.keep" | wc -l)"
assert_eq "the timer runs again" 1 "$(grep -c '^restart gxp-updater.timer$' "$MOCK/calls")"
sed -i "s|\"trustedKeys\": .*|\"trustedKeys\": \"$T3,$T2\",|; s/\"trustedKeysVersion\": .*/\"trustedKeysVersion\": \"1.0.9\",/" "$STATE"
rm -- "$STATE"
RELEASE=rotated refused "add --replace-key" --channel int --current-version 1.0.9
install_from rotated --channel int --current-version 1.0.9 --replace-key
assert_eq "after a change of keys the new ones, on purpose" "0 same" \
    "$RC $(cmp -s /etc/gxp/update-signing-public-keys.pem "$ROOT/rotated/backend/app/src/main/resources/update/int-public-keys.pem" && echo same)"
rm -- "$dump" "$dump.keep"

CASE="uninstall"
touch "$STATE.spare" "$STATE.spare.old" "$BOX/.env.spare" "$BOX/.env.spare.old"
install_from now --uninstall
assert_eq "says where the backups are" "0 yes" "$RC $([[ "$OUT" == *"still in /var/lib/gxp/backups"* ]] && echo yes || echo "$OUT")"
assert_eq "nothing else is left" /var/lib/gxp/backups/pre-update-1.0.9-20260901T100000Z.dump \
    "$(find /etc/gxp /etc/systemd/system /usr/local/lib /var/lib "$BOX" -type f ! -name compose.yaml ! -name .env 2>/dev/null)"
install_from now --uninstall
assert_eq "twice does no harm" 0 "$RC"

printf 'run-install.sh: %d checks, %d failures\n' "$checks" "$failures"
[[ $failures -eq 0 ]]

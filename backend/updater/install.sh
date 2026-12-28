#!/usr/bin/env bash
# install.sh — installs the host-side updater, or replaces it by the one beside this script.
#
#   sudo bash backend/updater/install.sh --channel int|stable --current-version MAJOR.MINOR.PATCH-BUILD [--replace-key]
#   sudo bash backend/updater/install.sh --uninstall
#
# --channel          the releases this box installs: the only place where that is decided. Takes
#                    <channel>-public-keys.pem of this release, and .env must name the same channel.
#                    To change it, --uninstall first.
# --current-version  the version that runs now, whole (1.0.0 alone is higher than every 1.0.0-<n>),
#                    so that no older one is accepted from the first day on. Counts only the first
#                    time; later the updater knows better.
# --replace-key      take the keys of this release although the box trusts others; also forgets
#                    a rotation. Without it a different set is refused: the keys decide what may
#                    be installed here.
# --uninstall        removes the units, the script, the keys, the configuration, the state and
#                    the login for the registry. The database backups stay.
#
# Everything is checked before anything is changed. Can be run again at any time: configuration,
# state (with rotated keys), backups and login stay. Holds the updater's own lock meanwhile, so
# no attempt runs on files that are being replaced; one that was cut off is taken up by the new
# script.
set -euo pipefail
export LC_ALL=C

HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
KEY_DIR="$HERE/../app/src/main/resources/update"
LIB_DIR=/usr/local/lib/gxp
ETC_DIR=/etc/gxp
UNIT_DIR=/etc/systemd/system
HOST_KEY="$ETC_DIR/update-signing-public-keys.pem"
CONF="$ETC_DIR/updater.conf"
LOGIN_DIR="$ETC_DIR/docker"       # DOCKER_CONFIG in gxp-updater.service
LOCK_WAIT=60                      # a run without a request takes a second or two

usage() {
    echo "usage: install.sh --channel int|stable --current-version MAJOR.MINOR.PATCH-BUILD [--replace-key]" >&2
    echo "       install.sh --uninstall" >&2
    exit 2
}
# stop MESSAGE... — one line each
stop() {
    echo "STOPPED, nothing was changed." >&2
    printf '  %s\n' "$@" >&2
    exit 1
}

replace_key=0
uninstall=0
channel=""
current_version=""
while [[ $# -gt 0 ]]; do
    case "$1" in
        --channel) [[ $# -ge 2 ]] || usage; channel="$2"; shift 2 ;;
        --current-version) [[ $# -ge 2 ]] || usage; current_version="$2"; shift 2 ;;
        --replace-key) replace_key=1; shift ;;
        --uninstall) uninstall=1; shift ;;
        *) usage ;;
    esac
done
if [[ $uninstall -eq 1 ]]; then
    [[ -z "$channel$current_version" && $replace_key -eq 0 ]] || usage
else
    [[ "$channel" == int || "$channel" == stable ]] || usage
    [[ -n "$current_version" ]] || usage
fi
[[ $EUID -eq 0 ]] || stop "This needs root: put sudo in front of it."

# conf_value KEY DEFAULT → what the installed configuration says (EnvironmentFile syntax: maybe in quotes)
conf_value() {
    local value
    value="$(sed -n "s/^$1=//p" -- "$CONF" 2>/dev/null | tail -n 1 | sed "s/^[\"']//; s/[\"']\$//")"
    printf '%s' "${value:-$2}"
}
state_file="$(conf_value GXP_STATE_FILE /var/lib/gxp-updater/state.json)"
backup_dir="$(conf_value GXP_BACKUP_DIR /var/lib/gxp/backups)"

# take_lock — from here on no run of the updater does anything
take_lock() {
    local lock
    lock="$(conf_value GXP_LOCK_FILE /run/lock/gxp-updater.lock)"
    mkdir -p -- "$(dirname -- "$lock")"
    exec 9<> "$lock"
    flock -w "$LOCK_WAIT" 9 || stop "An update is running right now. Wait until it has ended, then run this again." \
        "Watch it: journalctl -u gxp-updater -f"
}

# ---------------------------------------------------------------- --uninstall
if [[ $uninstall -eq 1 ]]; then
    take_lock
    if grep -qs '^  "outcome": "in-progress",$' -- "$state_file"; then
        stop "An update was cut off, and only the updater knows how to finish it." \
            "Wait until it has: journalctl -u gxp-updater -f" \
            "It does so only while the timer runs: systemctl start gxp-updater.timer" \
            "If it never does: backend/README.md, \"When \`in-progress\` does not end\"."
    fi
    compose_dir="$(conf_value GXP_COMPOSE_DIR /opt/gxp/backend)"
    systemctl disable --now gxp-updater.timer >/dev/null 2>&1 || true
    systemctl stop gxp-updater.service >/dev/null 2>&1 || true
    rm -f -- "$UNIT_DIR/gxp-updater.timer" "$UNIT_DIR/gxp-updater.service"
    systemctl daemon-reload
    systemctl reset-failed gxp-updater.service >/dev/null 2>&1 || true
    rm -f -- "$LIB_DIR/gxp-updater.sh" "$HOST_KEY" "$CONF" "$state_file"
    rm -f -- {"$state_file","$compose_dir/.env"}.spare{,.old}     # of an attempt that was cut off
    rm -rf -- "$LOGIN_DIR"
    rmdir -- "$LIB_DIR" "$ETC_DIR" "$(dirname -- "$state_file")" 2>/dev/null || true
    echo "Uninstalled. The app goes on running with the version it has."
    echo "The database backups are still in $backup_dir. They hold guest names and the WiFi password."
    exit 0
fi

# ---------------------------------------------------------------- the release beside this script
SOURCE_KEY="$KEY_DIR/$channel-public-keys.pem"
for f in gxp-updater.sh gxp-updater.service gxp-updater.timer updater.conf.example; do
    [[ -f "$HERE/$f" ]] || stop "$HERE/$f is missing: copy the whole directory backend/updater."
done
[[ -f "$SOURCE_KEY" ]] || stop "This release has no keys for the channel $channel:" "$SOURCE_KEY is missing." \
    "Copy it, too; if the repository has none yet: tools/update/README.md, \"Signing keys\"."
missing=""
for tool in docker openssl base64 flock timeout systemctl awk sha256sum; do
    command -v -- "$tool" >/dev/null 2>&1 || missing="$missing $tool"
done
[[ -z "$missing" ]] || stop "These commands are missing on this box:$missing"
systemctl cat docker.service >/dev/null 2>&1 || stop "There is no docker.service on this box, and the updater needs it (Docker as a snap or without root is not enough)."

GXP_UPDATER_LIBRARY_ONLY=1 source "$HERE/gxp-updater.sh"
[[ "$current_version" =~ $RE_VERSION ]] || stop "--current-version $current_version is not a version like 1.0.0-23."
source_keys="$(pem_tokens "$SOURCE_KEY")" && [[ "$source_keys" == *,* ]] \
    || stop "$SOURCE_KEY must hold two to four different Ed25519 public keys: key 1 (active) and key 2 (offline)."

# ---------------------------------------------------------------- the installed updater
installed_channel="$(conf_value GXP_CHANNEL "")"
[[ -z "$installed_channel" || "$installed_channel" == "$channel" ]] \
    || stop "The updater is installed for the channel $installed_channel." "To change to $channel: --uninstall, then install again."

# ---------------------------------------------------------------- the deployment
compose_dir="$(conf_value GXP_COMPOSE_DIR /opt/gxp/backend)"
project="$(conf_value GXP_COMPOSE_PROJECT gxp)"
[[ -f "$compose_dir/compose.yaml" ]] || stop "There is no compose.yaml in $compose_dir." \
    "If the app lies elsewhere: copy $HERE/updater.conf.example to $CONF, set GXP_COMPOSE_DIR there, run this again."
[[ "$compose_dir" != /home/* && "$compose_dir" != /root/* ]] \
    || stop "The updater cannot see $compose_dir (ProtectHome=yes). Move the deployment, for example to /opt/gxp/backend."
# as the updater will see it: root, and nothing in the environment
docker_as_updater() { timeout -k 10 60 env -i PATH="$PATH" HOME=/root DOCKER_CONFIG="$LOGIN_DIR" docker "$@"; }
if ! config="$(docker_as_updater compose --project-directory "$compose_dir" --project-name "$project" config 2>&1)"; then
    # the output of a failure: messages, no configuration
    stop "docker compose cannot read $compose_dir. Every variable it requires must be in $compose_dir/.env. It says:" "$config"
fi
image="$(app_image_of_config <<< "$config")"
[[ "$image" =~ $RE_ARTIFACT ]] || stop "There is no usable image for the app in $compose_dir (GXP_IMAGE in .env)."
app_channel="$(sed -n 's/^      GXP_UPDATE_CHANNEL: *//p' <<< "$config" | tr -d "\"'")"
unset config                      # it holds the passwords
[[ -n "$app_channel" ]] || stop "$compose_dir/compose.yaml does not know the update channel yet: copy the one of this release, then docker compose up -d --no-build."
[[ "$app_channel" == "$channel" ]] || stop "The app is set to the channel $app_channel, not $channel." \
    "Set GXP_UPDATE_CHANNEL=$channel in $compose_dir/.env, then docker compose up -d --no-build."
docker_as_updater volume inspect -- "${project}_gxp-updates" >/dev/null 2>&1 \
    || stop "The volume ${project}_gxp-updates is missing: the app has not been started with this compose.yaml yet." \
        "In $compose_dir: docker compose up -d --no-build"
# whether the login does, asked for the image that runs; one without a registry in its name was built here
registry="${image%%/*}"
if [[ "$image" == */* && "$registry" == *[.:]* ]]; then
    if ! answer="$(docker_as_updater manifest inspect -- "$image" 2>&1 >/dev/null)"; then
        ! login_refused "$answer" || stop "$registry does not let this box download $(repository_of "$image")." \
            "The login is missing, wrong or expired. Log in again (a classic token with read:packages as the password):" \
            "sudo docker --config $LOGIN_DIR login $registry -u <GitHub user>" \
            "If the image is public, delete $LOGIN_DIR/config.json instead."
        echo "WARNING: could not ask $registry whether this box may download updates. If there is internet, check the login." >&2
    fi
fi

take_lock
# ---------------------------------------------------------------- the keys: never a silent change
rotated_keys="$(optional_string_field "$state_file" trustedKeys 2>/dev/null || true)"
if [[ -f "$HOST_KEY" && $replace_key -eq 0 && "$source_keys" != "$rotated_keys" ]] && ! cmp -s -- "$HOST_KEY" "$SOURCE_KEY"; then
    stop "This box trusts other keys than this release brings:" "$HOST_KEY" "$SOURCE_KEY" \
        "The keys decide which releases it installs. If the change is intended, add --replace-key."
fi

# ---------------------------------------------------------------- from here on things change
install -d -m 0755 -o root -g root -- "$LIB_DIR" "$ETC_DIR"
install -d -m 0700 -o root -g root -- "$LOGIN_DIR" "$backup_dir" "$(dirname -- "$state_file")"
if [[ -f "$LOGIN_DIR/config.json" ]]; then
    chown root:root -- "$LOGIN_DIR/config.json"
    chmod 0600 -- "$LOGIN_DIR/config.json"
fi
if [[ $replace_key -eq 1 && -n "$rotated_keys" ]]; then
    # it would go on beating the file
    sed -i 's/^  "trustedKeys": ".*",$/  "trustedKeys": null,/; s/^  "trustedKeysVersion": ".*",$/  "trustedKeysVersion": null,/' -- "$state_file"
    rotated_keys=""
    echo "Forgot the rotated keys (--replace-key)."
fi
install -m 0644 -o root -g root -- "$SOURCE_KEY" "$HOST_KEY"
if [[ ! -f "$CONF" ]]; then
    install -m 0600 -o root -g root -- "$HERE/updater.conf.example" "$CONF"
fi
if [[ -z "$installed_channel" ]]; then
    grep -q '^GXP_CHANNEL=' -- "$CONF" || echo GXP_CHANNEL= >> "$CONF"
    sed -i "s/^GXP_CHANNEL=.*/GXP_CHANNEL=$channel/" -- "$CONF"
fi
if [[ -e "$state_file" ]]; then
    echo "The updater keeps its state in $state_file; --current-version does not count any more."
else
    GXP_STATE_FILE="$state_file" seed_shadow "$current_version" "$image"
fi
install -m 0755 -o root -g root -- "$HERE/gxp-updater.sh" "$LIB_DIR/gxp-updater.sh"
install -m 0644 -o root -g root -- "$HERE/gxp-updater.service" "$UNIT_DIR/gxp-updater.service"
install -m 0644 -o root -g root -- "$HERE/gxp-updater.timer" "$UNIT_DIR/gxp-updater.timer"
systemctl daemon-reload
systemctl enable gxp-updater.timer
exec 9>&-
systemctl restart gxp-updater.timer          # not only started: with changed times it would go on with the old ones

echo "Installed for the channel $channel. The updater looks for a request of the app every 30 seconds."
IFS=, read -r -a tokens <<< "${rotated_keys:-$source_keys}"
for i in "${!tokens[@]}"; do
    echo "It trusts key $((i + 1)), SHA-256 $(printf '%s' "${tokens[i]}" | base64 -d | sha256sum | cut -d' ' -f1)"
done

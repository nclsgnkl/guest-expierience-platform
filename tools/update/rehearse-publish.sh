#!/usr/bin/env bash
# Rehearses publish-manifest.sh with the test keys against a git repository in a temporary
# directory. Needs no secrets, no network and no Docker.
#
#   bash tools/update/rehearse-publish.sh
set -euo pipefail
export LC_ALL=C

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
keys="$root/backend/app/src/test/resources/update"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
export GIT_CONFIG_GLOBAL="$work/gitconfig" GIT_CONFIG_NOSYSTEM=1
git config --global user.name rehearsal
git config --global user.email rehearsal@localhost
git config --global init.defaultBranch main
unset GITHUB_STEP_SUMMARY

GXP_UPDATER_LIBRARY_ONLY=1
# shellcheck source=../../backend/updater/gxp-updater.sh
source "$root/backend/updater/gxp-updater.sh"

# a source repository of its own, so that the rehearsal can change compose.yaml
source_repo="$work/source"
mkdir -p "$source_repo/tools/update" "$source_repo/backend/updater/test"
cp "$root"/tools/update/*.sh "$source_repo/tools/update/"
cp "$root/backend/updater/gxp-updater.sh" "$source_repo/backend/updater/"
cp "$root/backend/compose.yaml" "$source_repo/backend/"
git init --quiet "$source_repo"
commit_source() { git -C "$source_repo" add -A; git -C "$source_repo" commit --quiet -m source; }
commit_source

store="$work/store.git"
git init --quiet --bare "$store"
digest="$(printf rehearsal | sha256sum | cut -d' ' -f1)"
image="ghcr.io/example/gxp-backend@sha256:$digest"

publish() { # KEY VERSION
    bash "$source_repo/tools/update/publish-manifest.sh" "$1" "$keys/test-signing-public-keys.pem" "$store" "$2" "$image" \
        > "$work/output" 2>&1
}
head_of_store() { git -C "$store" rev-parse --verify --quiet HEAD || echo empty; }
problem() { echo "FAIL $1"; cat "$work/output"; exit 1; }

goes_out() { # LABEL KEY VERSION
    publish "$2" "$3" || problem "$1: was refused"
    rm -rf -- "$work/box"
    git clone --quiet "$store" "$work/box"
    local manifest="$work/box/manifest/int.json"
    base64 -d "$manifest.sig" > "$work/signature"
    verify_any "$manifest" "$work/signature" "$(pem_tokens "$keys/test-signing-public-keys.pem")" || problem "$1: signature"
    [[ "$(line_count "$manifest")" == 8 ]] || problem "$1: layout"
    [[ "$(checked "$manifest" channel "$RE_CHANNEL")" == int ]] || problem "$1: channel"
    [[ "$(checked "$manifest" version "$RE_VERSION")" == "$3" ]] || problem "$1: version"
    [[ "$(pinned_ref "$(checked "$manifest" artifactRef "$RE_ARTIFACT")" "$(checked "$manifest" sha256 "$RE_SHA256")")" == "$image" ]] ||
        problem "$1: digest"
    [[ "$(git -C "$store" show --format= --name-only HEAD | sort | xargs)" == "manifest/int.json manifest/int.json.sig" ]] ||
        problem "$1: not one commit with both files"
    echo "ok   $1"
}
is_refused() { # LABEL KEY VERSION MESSAGE
    local before
    before="$(head_of_store)"
    if publish "$2" "$3"; then problem "$1: was published"; fi
    grep -qF -- "$4" "$work/output" || problem "$1: failed for another reason than '$4'"
    [[ "$(head_of_store)" == "$before" ]] || problem "$1: changed the repository"
    echo "ok   $1"
}
says() { grep -qF -- "$1" "$work/output" || problem "the summary lacks '$1'"; }
warns_not() { if grep -qF 'Warning' "$work/output"; then problem "unexpected warning"; fi; }

key="$keys/test-signing-private-key.pem"
foreign="$work/foreign.pem"
openssl genpkey -algorithm ed25519 -out "$foreign"

is_refused "a foreign key, nothing published yet" "$foreign" 1.0.0-8 "the signing key is not in"
goes_out "the first manifest, into an empty repository" "$key" 1.0.0-9
says "no earlier release to compare with"

goes_out "a higher version (10 after 9)" "$key" 1.0.0-10
warns_not
is_refused "the same version" "$key" 1.0.0-10 "1.0.0-10 is already published"
is_refused "a lower version" "$key" 1.0.0-9 "1.0.0-10 is already published"
says "raise the version in backend/app/pom.xml"
is_refused "a foreign key" "$foreign" 1.0.0-11 "the signing key is not in"

echo '# changed' >> "$source_repo/backend/updater/test/only-a-test.sh"
commit_source
goes_out "the second key of the set" "$keys/test-signing-private-key-2.pem" 1.0.0-11
warns_not

echo '# changed' >> "$source_repo/backend/compose.yaml"
commit_source
# this release never gets out, so the warning is due at the next one
printf '#!/bin/sh\necho rejected-by-hook >&2\nexit 1\n' > "$store/hooks/pre-receive"
chmod +x "$store/hooks/pre-receive"
is_refused "a rejected push" "$key" 1.0.0-12 "rejected-by-hook"
rm "$store/hooks/pre-receive"
git -C "$source_repo" commit --quiet --allow-empty -m later
goes_out "the release after a failed one" "$key" 1.0.0-13
says '- `backend/compose.yaml`'

git clone --quiet "$store" "$work/damaged"
echo '{}' > "$work/damaged/manifest/int.json"
git -C "$work/damaged" commit --quiet -am damaged
git -C "$work/damaged" push --quiet origin HEAD
is_refused "an unreadable published manifest" "$key" 1.0.0-14 "no readable version"

# ---------------------------------------------------------------- the commands of README.md
# block TEXT — the code block of the README with TEXT in it, without its indent
block() {
    awk -v text="$1" '/^ *```bash$/ { inside = 1; code = ""; found = 0; next }
        /^ *```$/ { if (inside && found) { printf "%s", code; exit } inside = 0; next }
        inside { code = code $0 "\n"; if (index($0, text)) found = 1 }' "$root/tools/update/README.md"
}
export HOME="$work/home"          # the owner's computer and, for ssh, the box
mkdir -p "$HOME/gxp-release"
rm -rf -- "$work/store.git"
git init --quiet --bare "$work/store.git"
mkdir -p "$source_repo/backend/app/src/main/resources/update"
owner_keys="$source_repo/backend/app/src/main/resources/update/int-public-keys.pem"
cat "$keys/test-signing-public-key-2.pem" "$keys/test-signing-public-key.pem" > "$owner_keys"
commit_source
released="$(git -C "$source_repo" rev-parse HEAD)"
git -C "$source_repo" commit --quiet --allow-empty -m "after the release"
git clone --quiet "$source_repo" "$work/checkout"
publish "$key" 1.0.0-15 || problem "README: the release before"
git clone --quiet "$store" "$HOME/gxp-int-manifest"
gh() {
    if [[ "$*" == *contents/manifest/int.json* ]]; then git -C "$store" show HEAD:manifest/int.json
    else git -C "$store" log -1 --format=%B -- manifest/int.json; fi
}
ssh() { HOME="$HOME" bash -c "$2"; }
sudo() { "$@"; }
export -f gh ssh sudo
export store
copy_files() { # LABEL [WHY-NOT] — section 7, step 3
    rm -rf -- "$HOME/gxp-release"
    mkdir "$HOME/gxp-release"
    echo before > "$HOME/gxp-release/marker"
    (cd "$work/checkout" && bash -c "$(block 'git archive' | sed 's/^box=.*/box=box/')") > "$work/output" 2>&1 || problem "$1: failed"
    if [[ -z "${2:-}" ]]; then
        cmp -s "$owner_keys" "$HOME/gxp-release/backend/app/src/main/resources/update/int-public-keys.pem" || problem "$1: the files are not there"
        [[ ! -e "$HOME/gxp-release/marker" ]] || problem "$1: the old files are still there"
    else
        [[ -e "$HOME/gxp-release/marker" ]] || problem "$1: the box was emptied"
        says "STOP, nothing was copied: $2"
    fi
    echo "ok   $1"
}
sign_block="$(block 'new keys"' | sed "s|<version>|1.0.0-16|; s|<commit>|${released::12}|; s|<digest>|$digest|; s|<signing-private-key-2.pem>|$keys/test-signing-private-key-2.pem|")"
(cd "$work/checkout" && bash -euc "$sign_block") > "$work/output" 2>&1 || problem "README, key 1 is stolen, step 4: failed"
[[ "$(git -C "$store" log -1 --format='%(trailers:key=Source,valueonly)' | xargs)" == "$released" ]] || problem "README, key 1 is stolen, step 4: no source"
echo "ok   README, key 1 is stolen, step 4: the commit names its source"
copy_files "README, section 7, step 3: after that"
git -C "$HOME/gxp-int-manifest" revert --no-edit HEAD > /dev/null
git -C "$HOME/gxp-int-manifest" push --quiet
copy_files "README, section 7, step 3: no source, nothing is emptied" "the newest commit"
publish "$key" 1.0.66 || problem "README: a release with the old scheme"
copy_files "README, section 7, step 3: a version without the number of a build, nothing is emptied" "the version"

check="$(cd "$work/checkout" && version=1.0.0-16 bash -c "$(block 'STOP: still the old keys')")"
new="test-signing-public-key-2.pem test-signing-public-key.pem"
old="test-signing-public-key.pem test-signing-public-key-2.pem"
for case in "$new|1.0.0-16|GO ON: new keys, and 1.0.0-16 runs" "$new|1.0.0-15|STOP: new keys, but 1.0.0-16 does not run" \
    "$old|1.0.0-16|STOP: still the old keys" "|1.0.0-16|STOP: still the old keys" "|1.0.0-15|STOP: still the old keys"; do
    IFS='|' read -r files running expected <<< "$case"
    TRUSTED_KEYS=""
    for file in $files; do TRUSTED_KEYS+="${TRUSTED_KEYS:+,}$(pem_tokens "$keys/$file")"; done
    CURRENT_VERSION="$running" CURRENT_IMAGE="$image" state_json applied false "" 2026-09-01T10:00:00Z 1 > "$work/state.json"
    answer="$(bash -c "${check//\/var\/lib\/gxp-updater/$work}")"
    [[ "$answer" == "$expected" ]] || { echo "$answer" > "$work/output"; problem "README, key 1 is stolen, step 5: $expected"; }
done
echo "ok   README, key 1 is stolen, step 5: go on only with the new keys and the new version"

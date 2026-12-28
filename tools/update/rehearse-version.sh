#!/usr/bin/env bash
# Rehearses release-version.sh in git repositories in a temporary directory. Needs no secrets, no
# network and no Docker.
#
#   bash tools/update/rehearse-version.sh
set -euo pipefail
export LC_ALL=C

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
export GIT_CONFIG_GLOBAL="$work/gitconfig" GIT_CONFIG_NOSYSTEM=1
git config --global user.name rehearsal
git config --global user.email rehearsal@localhost
git config --global init.defaultBranch main
git config --global uploadpack.allowFilter true

problem() { echo "FAIL $1"; cat "$work/errors"; exit 1; }
version_of() { bash "$root/tools/update/release-version.sh" "$1" 2> "$work/errors"; }
is() { # LABEL EXPECTED [CHECKOUT]
    local version
    version="$(version_of "${3:-$repo}")" || problem "$1: failed"
    [[ "$version" == "$2" ]] || problem "$1: $version instead of $2"
    echo "ok   $1"
}
fails() { # LABEL MESSAGE [CHECKOUT]
    local version
    if version="$(version_of "${3:-$repo}")"; then problem "$1: answered $version"; fi
    [[ -z "$version" ]] || problem "$1: failed, but printed $version"
    grep -qF -- "$2" "$work/errors" || problem "$1: failed for another reason than '$2'"
    echo "ok   $1"
}
in_repo() { git -C "$repo" "$@" > /dev/null 2>&1; }
other() { in_repo commit --allow-empty -m other; }
pom() { # VERSION
    mkdir -p "$repo/backend/app"
    printf '<project>\n    <artifactId>x</artifactId>\n    <version>%s</version>\n    <dependency>\n        <version>9.9.9</version>\n' \
        "$1" > "$repo/backend/app/pom.xml"
}
set_pom() { pom "$1"; in_repo add -A; in_repo commit -m "pom $1"; }
new_repo() { # NAME
    repo="$work/$1"
    git init --quiet "$repo"
    other
}

new_repo direct
set_pom 1.2.0-SNAPSHOT
is "the commit that brings the version is 1" 1.2.0-1
other
is "the next commit" 1.2.0-2
is "the same commit again" 1.2.0-2
other; other; other
is "several commits in one push" 1.2.0-5
echo '<!-- a dependency -->' >> "$repo/backend/app/pom.xml"
in_repo commit -am dependency
is "the pom changes, but not its version" 1.2.0-6
set_pom 1.2.0
is "without -SNAPSHOT it is the same version" 1.2.0-7
set_pom 1.2.0-SNAPSHOT
is "…and with it again" 1.2.0-8
set_pom 1.3.0-SNAPSHOT
is "raised directly: starts again" 1.3.0-1
other
is "…and goes on" 1.3.0-2
set_pom 1.2.0-SNAPSHOT
is "a version that comes back starts again, too" 1.2.0-1

new_repo merged
set_pom 1.0.0-SNAPSHOT
other
in_repo switch -c feature
other; other; other
in_repo switch main
in_repo merge --no-ff -m merge feature
is "a merge is one, however many commits it brings" 1.0.0-3
in_repo switch -c raise
other
set_pom 1.1.0-SNAPSHOT
other
in_repo switch main
other
in_repo merge --no-ff -m merge raise
is "raised through a merge: the merge is 1" 1.1.0-1
other
is "…and the next one 2" 1.1.0-2
in_repo switch -c late HEAD~2          # from before the merge
other
in_repo switch main
in_repo merge --no-ff -m merge late
is "a branch from before the change is merged after it" 1.1.0-3

git clone --quiet --depth 2 "file://$repo" "$work/shallow" 2> /dev/null
fails "a shallow clone" "shallow clone" "$work/shallow"
git clone --quiet --filter=blob:none "file://$repo" "$work/partial" 2> /dev/null
is "a clone without old files, as in CI" 1.1.0-3 "$work/partial"
rm -rf -- "$work/partial"
git clone --quiet --filter=blob:none "file://$repo" "$work/partial" 2> /dev/null
git -C "$work/partial" remote set-url origin "file://$work/gone"
fails "…that cannot load them" "is the history complete?" "$work/partial"
git clone --quiet --no-local "$repo" "$work/damaged" 2> /dev/null
damaged="$work/damaged/.git/objects"
mkdir "$work/pack"
mv -- "$damaged"/pack/* "$work/pack/"
for pack in "$work/pack/"*.pack; do git -C "$work/damaged" unpack-objects -q < "$pack"; done
lost="$(git -C "$repo" rev-parse HEAD~2)"
rm -f -- "$damaged/${lost::2}/${lost:2}"
fails "a commit is missing" "is the history complete?" "$work/damaged"

new_repo moved
set_pom 1.0.0-SNAPSHOT
other
in_repo mv backend/app/pom.xml backend/pom.xml
in_repo commit -m move
fails "the pom is not there" "no version MAJOR.MINOR.PATCH"
in_repo mv backend/pom.xml backend/app/pom.xml || { mkdir -p "$repo/backend/app"; in_repo mv backend/pom.xml backend/app/pom.xml; }
in_repo commit -m "move back"
is "back again: a new stretch" 1.0.0-1
for version in 1.0-SNAPSHOT 1.0.0-rc1 1.0.1000000000-SNAPSHOT '${revision}'; do
    set_pom "$version"
    fails "unreadable: $version" "no version MAJOR.MINOR.PATCH"
done
set_pom 1.0.0-SNAPSHOT
printf '    <version>2.0.0</version>\n' >> "$repo/backend/app/pom.xml"
in_repo commit -am twice
fails "two versions" "no version MAJOR.MINOR.PATCH"

# ---------------------------------------------------------------- README.md, section 8, "Clean up"
new_repo alpha
in_repo switch -c release/alpha
set_pom 1.0.0-SNAPSHOT
other
git init --quiet --bare "$work/origin.git"
in_repo remote add origin "$work/origin.git"
in_repo push -u origin release/alpha
in_repo switch -c release/probe
other; other
in_repo push -u origin release/probe
is "the second probe" 1.0.0-4
clean_up="$(awk '/^ *```bash$/ { inside = 1; code = ""; next } /^ *```$/ { if (inside && code ~ /--delete release\/probe/) printf "%s", code; inside = 0; next }
    inside { code = code $0 "\n" }' "$root/tools/update/README.md")"
[[ -n "$clean_up" ]] || problem "README, section 8: no commands found"
(cd "$repo" && bash -euc "$clean_up") > "$work/errors" 2>&1 || problem "README, section 8, clean up: failed"
is "README, section 8: the release after the rehearsal is higher than both probes" 1.0.0-5
[[ "$(git -C "$work/origin.git" for-each-ref --format='%(refname:short) %(objectname)')" == "release/alpha $(git -C "$repo" rev-parse HEAD)" ]] ||
    problem "README, section 8, clean up: the probe is still there, or nothing was pushed"
echo "ok   README, section 8: pushed, and the probe is gone"

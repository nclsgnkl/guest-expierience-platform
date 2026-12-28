#!/usr/bin/env bash
# Prints the version of the build of HEAD: MAJOR.MINOR.PATCH from the pom, "-", number of the build.
#
#   release-version.sh [<checkout>]
#
# The number counts the first-parent commits (on a release branch: its merges and pushes) since the
# one that brought this version into the pom, which is 1. So it comes from git alone: the same commit
# always gets the same number. Needs the whole history and fails without it.
set -euo pipefail
export LC_ALL=C

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
checkout="${1:-$root}"
pom=backend/app/pom.xml

GXP_UPDATER_LIBRARY_ONLY=1
# shellcheck source=../../backend/updater/gxp-updater.sh
source "$root/backend/updater/gxp-updater.sh"

fail() { echo "release-version.sh: $1" >&2; exit 1; }
in_checkout() { git -C "$checkout" "$@" || fail "git $1 failed, is the history complete?"; }

# version_at COMMIT → the version in its pom without -SNAPSHOT, nothing when there is none to read
version_at() {
    local entry content
    entry="$(in_checkout ls-tree "$1" -- "$pom")" || exit 1
    [[ -n "$entry" ]] || return 0
    content="$(in_checkout cat-file blob "$1:$pom")" || exit 1
    sed -nE 's|^    <version>([0-9]+\.[0-9]+\.[0-9]+)(-SNAPSHOT)?</version>$|\1|p' <<< "$content"
}

shallow="$(in_checkout rev-parse --is-shallow-repository)"
[[ "$shallow" == false ]] || fail "the history is cut off (shallow clone), so the number would be too low"
version="$(version_at HEAD)"
[[ "$version" =~ $RE_VERSION ]] || fail "no version MAJOR.MINOR.PATCH in $pom"

# only commits that touch the pom can change the version
first=""
commits="$(in_checkout rev-list --first-parent HEAD -- "$pom")"
for commit in $commits; do
    before="$(version_at "$commit")"
    [[ "$before" == "$version" ]] || break
    first="$commit"
done
[[ -n "$first" ]] || fail "no commit brought $version into $pom"
later="$(in_checkout rev-list --count --first-parent "$first..HEAD")"

version+="-$((later + 1))"
[[ "$version" =~ $RE_VERSION ]] || fail "not a version: $version"
echo "$version"

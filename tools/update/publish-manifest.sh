#!/usr/bin/env bash
# Signs the manifest of a release for the int channel and pushes it to the manifest repository.
#
#   publish-manifest.sh <signing-key.pem> <public-keys.pem> <git-url> <version> <image>@sha256:<digest>
#
# <public-keys.pem> is the set the boxes trust. Nothing is pushed when that set does not hold
# the signing key, or when the published version is the same or higher. Manifest and signature
# go out in one commit, never forced: if somebody else pushed meanwhile, the script fails.
# Access to the repository comes from the environment (GIT_SSH_COMMAND).
set -euo pipefail
export LC_ALL=C

fail() { echo "publish-manifest.sh: $1" >&2; exit 1; }

if [[ $# -ne 5 ]]; then
    sed -n '2,9p' "$0" >&2
    exit 2
fi
key="$1" public_keys="$2" target="$3" version="$4" image="$5"
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"

# The box reads and verifies with these functions, so the same ones decide here.
GXP_UPDATER_LIBRARY_ONLY=1
# shellcheck source=../../backend/updater/gxp-updater.sh
source "$root/backend/updater/gxp-updater.sh"

[[ "$version" =~ $RE_VERSION ]] || fail "not a version: $version"
[[ "$image" =~ $RE_ARTIFACT && "$image" == *@sha256:* ]] || fail "not an image with a digest: $image"
trusted="$(pem_tokens "$public_keys")" || fail "no usable public keys in $public_keys"

work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
store="$work/store"
git clone --quiet -- "$target" "$store"

manifest="$store/manifest/int.json"
previous_source=""
if [[ -e "$manifest" ]]; then
    published="$(checked "$manifest" version "$RE_VERSION")" || fail "the published manifest has no readable version"
    if version_le "$version" "$published"; then
        fail "$published is already published, $version is not higher. After a repeated run that is right. Otherwise the number
of the build has fallen (force push, fast-forward to another branch, a new release branch cut from main, an old version in the pom):
raise the version in backend/app/pom.xml, or merge into the release branch with a merge commit"
    fi
    previous_source="$(git -C "$store" log -1 --grep='^Source: [0-9a-f]' --format='%(trailers:key=Source,valueonly)')"
fi

bash "$root/tools/update/sign-manifest.sh" "$key" "$store/manifest" --channel int --version "$version" \
    --artifact-ref "$image" --sha256 "${image##*@sha256:}" --published-at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >/dev/null
base64 -d "$manifest.sig" > "$work/signature"
verify_any "$manifest" "$work/signature" "$trusted" || fail "the signing key is not in $public_keys"

git -C "$store" add -- manifest/int.json manifest/int.json.sig
git -C "$store" -c user.name=gxp-ci -c user.email=gxp-ci@localhost -c commit.gpgsign=false \
    commit --quiet -m "int $version" -m "Source: $(git -C "$root" rev-parse HEAD)"
git -C "$store" push --quiet origin HEAD

# Updates bring only the image. Compared with the last published release, not with the last
# push: a build that failed in between must not hide a change.
{
    echo "Published \`$version\` for int: \`$image\`"
    if ! [[ "$previous_source" =~ ^[0-9a-f]{40}$ ]] || ! changed="$(git -C "$root" diff --name-only "$previous_source" HEAD -- \
        backend/compose.yaml backend/updater ':!backend/updater/test' 2>/dev/null)"; then
        printf '\n**Warning:** no earlier release to compare with. Check by hand that the box has the current %s\n' \
            "\`backend/compose.yaml\` and \`backend/updater/\`."
    elif [[ -n "$changed" ]]; then
        printf '\n**Warning:** changed since the last release; updates do not bring this, copy it to the box by hand:\n\n'
        sed 's/.*/- `&`/' <<< "$changed"
    fi
} >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"

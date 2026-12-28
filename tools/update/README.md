# Setting up the update channel

What only the owner can do, in this order. What the channel does:
`docs/specs/update-channel.md`. Until step 6 CI publishes nothing and stays green.

Do this on your own computer, not on the dev box: whatever runs there with your account
could read the keys. Needs `gh` (signed in), OpenSSL 3 and **bash**. All commands start in a
checkout of this repository, in the same terminal:

```bash
repo=nclsgnkl/guest-expierience-platform
store=nclsgnkl/gxp-int-manifest
keys=~/.gxp/keys/int
```

## 1. Signing keys

```bash
bash tools/update/gen-signing-key.sh "$keys"      # key 1, signs in CI
bash tools/update/gen-signing-key.sh "$keys" 2    # key 2, stays offline
mkdir -p backend/app/src/main/resources/update
cat "$keys/signing-public-key.pem" "$keys/signing-public-key-2.pem" \
  > backend/app/src/main/resources/update/int-public-keys.pem
```

- Commit only `int-public-keys.pem`, key 1 first.
- Move `signing-private-key-2.pem` to a USB stick or a password manager and delete it here.
  It replaces key 1 if that is stolen; without it you have to visit every box.
- `stable` gets two keys of its own the same way (`~/.gxp/keys/stable`,
  `stable-public-keys.pem`), before the first customer box. They never go into CI.

## 2. Repository for the manifest

```bash
gh repo create "$store" --private --add-readme
ssh-keygen -t ed25519 -N '' -C gxp-int-manifest -f "$keys/deploy-key"
gh repo deploy-key add "$keys/deploy-key.pub" --repo "$store" --title gxp-ci --allow-write
```

## 3. Two read tokens

One for CI, one for the box, so that either can be revoked alone:
[gxp-int-ci](https://github.com/settings/personal-access-tokens/new?name=gxp-int-ci&contents=read&expires_in=365),
[gxp-int-box](https://github.com/settings/personal-access-tokens/new?name=gxp-int-box&contents=read&expires_in=365).
Choose **Only select repositories** → `gxp-int-manifest`; the only permission is **Contents:
Read-only** (GitHub adds Metadata). Put both expiry dates into your calendar.

## 4. Environment, secrets, variable

```bash
gh api -X PUT "repos/$repo/environments/int-release" --input - \
  <<< '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}'
gh api -X POST "repos/$repo/environments/int-release/deployment-branch-policies" -f name='release/*'

gh secret set INT_SIGNING_KEY --repo "$repo" --env int-release < "$keys/signing-private-key.pem"
gh secret set INT_MANIFEST_DEPLOY_KEY --repo "$repo" --env int-release < "$keys/deploy-key"
gh secret set INT_MANIFEST_READ_TOKEN --repo "$repo"    # asks for it: paste gxp-int-ci
gh variable set INT_MANIFEST_REPOSITORY --repo "$repo" --body "$store"
rm "$keys/deploy-key"
```

Read from a file or pasted when asked, no secret gets into the shell history. Create the
environment before step 6: otherwise GitHub creates it itself, open to every branch.

**Private repository without a paid plan:** environments with secrets need a public repository
or GitHub Pro. Without either, skip the two `gh api` commands, leave out `--env int-release` and
delete the line `environment: int-release` in `ci.yml`. Then every branch pushed to this
repository can read the signing key by changing the workflow, and with it put any software on
the int box, inside your home network. Making a public repository private without a paid plan
switches the environment's secrets off, too: the job `manifest` then fails.

## 5. Measure GitHub's cache

How long the API still returns the old file after a push. First the token (paste gxp-int-ci,
nothing is shown), then the rest:

```bash
read -rs token
```

```bash
probe="$(mktemp -d)"; gh repo clone "$store" "$probe"
fetch() {
  curl -fsS -H @- -H 'Accept: application/vnd.github.raw+json' 2>/dev/null \
    "https://api.github.com/repos/$store/contents/cache-probe.txt" <<< "Authorization: Bearer $token"
}
for round in 1 2 3 4; do
  fetch > /dev/null   # the box asks all the time, so the old answer is in the cache
  date > "$probe/cache-probe.txt"
  git -C "$probe" add cache-probe.txt
  git -C "$probe" commit -qm "cache probe" && git -C "$probe" push -q
  start=$SECONDS
  until [ "$(fetch)" = "$(cat "$probe/cache-probe.txt")" ]; do sleep 10; done
  echo "round $round: $((SECONDS - start)) s"
done
git -C "$probe" rm -q cache-probe.txt && git -C "$probe" commit -qm "remove cache probe" && git -C "$probe" push -q
unset token
```

The highest value replaces the assumed 60 s in the time calculation of
`docs/specs/update-channel.plan.md`. Up to 5 minutes are fine.

## 6. Switch it on

1. Merge `int-public-keys.pem` into the `release/**` branch.
2. `gh variable set INT_MANIFEST_PUBLISH --repo "$repo" --body true`
3. Push or merge something into the release branch. The job `manifest` must be green and
   `manifest/int.json` must be in the manifest repository.
4. `gh variable set INT_MANIFEST_CHECK --repo "$repo" --body true`: from now on every run starts
   a box that must accept the published manifest.

Off again: `gh variable delete <name> --repo "$repo"`.

## 7. The int box

**Not yet:** `install.sh` does not know `--channel` so far, and the updater is not ready.

1. Install the box as in `backend/README.md`, "From a published image", with a version instead
   of `int` as the tag of `GXP_IMAGE`. The login is only needed while the image is private. It
   takes a **classic** token with `read:packages`, which can read every package of your account.
2. Add to `.env`, in an editor:
   ```
   GXP_UPDATE_CHANNEL=int
   GXP_UPDATE_BASE_URL=https://api.github.com/repos/nclsgnkl/gxp-int-manifest/contents
   GXP_UPDATE_TOKEN=<gxp-int-box>
   ```
   then `docker compose up -d --no-build`.
3. From a checkout of the same version:
   `sudo backend/updater/install.sh --channel int --current-version <version>`
4. Merge something: it must arrive by itself. Measure download and start and correct the time
   calculation in the plan.
5. Try the way back. Create a room first. Push a branch `release/probe` that does not start on
   arm64 only (CI stops it otherwise), once without and once with a database migration. Each time
   the box must return to the old version with the room still there. Push nothing to the other
   release branch meanwhile, and delete `release/probe` afterwards.

## Later

- **A token expires.** CI: every run fails with `token-rejected`; create a new one and repeat its
  `gh secret set`. Box: see `backend/README.md`, "Update channel".
- **The summary of a run warns** about `backend/compose.yaml` or `backend/updater/`: copy them to
  the box by hand, updates do not bring them.
- **Changes to stored data** are always Flyway migrations: by them the box recognises that it has
  to restore the backup when it goes back.
- **Before you hand a box on**, delete its backups: `backend/README.md`, "Update channel".

### Key 1 is stolen or lost

Sign with key 2 until every box has the new set; a box that has not would refuse the new key.

1. Delete the variables `INT_MANIFEST_PUBLISH` and `INT_MANIFEST_CHECK`, and the secret:
   `gh secret delete INT_SIGNING_KEY --repo "$repo" --env int-release`.
2. `bash tools/update/gen-signing-key.sh "$keys" 3`, write the public keys **3 and 2**, in this
   order, into `int-public-keys.pem` and merge it into the release branch.
3. Take version and digest from the summary of that run and sign with key 2:
   ```bash
   version=1.0.<run>
   image=ghcr.io/nclsgnkl/guest-expierience-platform/gxp-backend@sha256:<digest>
   gh repo clone "$store" ~/gxp-int-manifest
   bash tools/update/sign-manifest.sh <signing-private-key-2.pem> ~/gxp-int-manifest/manifest \
     --channel int --version "$version" --artifact-ref "$image" --sha256 "${image##*:}" \
     --published-at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
     --trusted-keys backend/app/src/main/resources/update/int-public-keys.pem
   git -C ~/gxp-int-manifest add manifest
   git -C ~/gxp-int-manifest commit -m "int $version, new keys" && git -C ~/gxp-int-manifest push
   ```
4. When the box runs this version, set `INT_SIGNING_KEY` to key 3 as in step 4 and repeat step 6
   from its second point.

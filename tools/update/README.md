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
ssh-keygen -t ed25519 -N '' -C gxp-int-manifest -f "$keys/deploy-key" &&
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
gh secret set INT_MANIFEST_DEPLOY_KEY --repo "$repo" --env int-release < "$keys/deploy-key" &&
  rm "$keys/deploy-key"
gh variable set INT_MANIFEST_REPOSITORY --repo "$repo" --body "$store"
```

Then this one alone, it asks for the token (paste gxp-int-ci):

```bash
gh secret set INT_MANIFEST_READ_TOKEN --repo "$repo"
```

Read from a file or pasted when asked, no secret gets into the shell history. Create the
environment before step 6: otherwise GitHub creates it itself, open to every branch.

Release branches have only one level: the rule `release/*` does not match `release/a/b`, and the
job `manifest` would fail there.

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
(
  fetch() {
    curl -sS --max-time 20 -H @- -H 'Accept: application/vnd.github.raw+json' "$@" \
      <<< "Authorization: Bearer $token"
  }
  files="https://api.github.com/repos/$store/contents"
  status="$(fetch -o /dev/null -w '%{http_code}' "$files/README.md")"
  if [ "$status" != 200 ]; then
    echo "GitHub answers $status, not 200. 401: token mistyped or expired. 403 or 404: it may not read $store."
    exit 1
  fi
  probe="$(mktemp -d)"
  gh repo clone "$store" "$probe" || exit 1
  for round in 1 2 3 4; do
    fetch -o /dev/null "$files/cache-probe.txt"   # the box asks all the time, so the old answer is in the cache
    echo "$round $(date)" > "$probe/cache-probe.txt"
    git -C "$probe" add cache-probe.txt
    git -C "$probe" commit -qm "cache probe" && git -C "$probe" push -q || exit 1
    start=$SECONDS
    until [ "$(fetch "$files/cache-probe.txt")" = "$(cat "$probe/cache-probe.txt")" ]; do
      if [ $((SECONDS - start)) -ge 600 ]; then echo "round $round: still old after 10 minutes, stopped"; break 2; fi
      sleep 10
    done
    echo "round $round: $((SECONDS - start)) s"
  done
  git -C "$probe" rm -q cache-probe.txt && git -C "$probe" commit -qm "remove cache probe" && git -C "$probe" push -q
)
unset token
```

The highest value replaces the assumed 60 s in the time calculation of
`docs/specs/update-channel.plan.md`. Up to 5 minutes are fine.

## 6. Switch it on

1. Merge `int-public-keys.pem` into the `release/*` branch and into `main`.
2. `gh variable set INT_MANIFEST_PUBLISH --repo "$repo" --body true`
3. Push or merge something into the release branch. The job `manifest` must be green and
   `manifest/int.json` must be in the manifest repository.
4. Only when `main` has the key file, too: `gh variable set INT_MANIFEST_CHECK --repo "$repo" --body true`.
   From now on every run starts a box that must accept the published manifest. Without the current
   keys `main` and its pull requests fail with `no-trusted-keys` or `invalid-signature`.

Off again: `gh variable delete <name> --repo "$repo"`.

## 7. The int box

For a Raspberry Pi with Debian 12 where the app already runs in `/opt/gxp/backend`. Takes about
half an hour; the guest screens are without a connection for a minute or two.

**1. Look first**, on the box:

```bash
cd /opt/gxp/backend
dpkg --print-architecture          # arm64
sudo docker compose version        # v2 or later
openssl version                    # OpenSSL 3
df -h /var/lib/docker              # Avail: at least 6G; every update wants 3G free
sudo docker compose ps             # app and db: healthy
```

**2. Back up the database:** `backend/README.md`, "Backup & restore", the first block. Go on only
after `the dump is complete`. Also keep the two files you are about to change:

```bash
cd /opt/gxp/backend
sudo cp -p compose.yaml compose.yaml.before
sudo cp -p .env .env.before
```

**3. Copy the files** of the published version, on your own computer (`$store` is from the top of
this page). The first image must already have the present form of version, `1.0.0-23` with a `-`:

```bash
box=<user>@<address of the box>
published="$(gh api -H 'Accept: application/vnd.github.raw+json' "repos/$store/contents/manifest/int.json")"
echo "$published"
commit="$(gh api "repos/$store/commits?path=manifest/int.json&per_page=1" --jq '.[0].commit.message' | sed -n 's/^Source: //p')"
git fetch -q origin
release="$(mktemp)"
if ! grep -qE '^  "version": "[0-9.]+-[0-9]+",$' <<< "$published"; then
  echo 'STOP, nothing was copied: the version has no number of the build behind a "-", as 1.0.0-23 has.'
elif [ -z "$commit" ]; then
  echo 'STOP, nothing was copied: the newest commit in the manifest repository has no line "Source: <commit>".'
elif git archive -o "$release" "$commit" backend/compose.yaml backend/updater backend/app/src/main/resources/update; then
  ssh "$box" 'rm -rf ~/gxp-release && mkdir ~/gxp-release && tar x -C ~/gxp-release' < "$release"
else
  echo "STOP, nothing was copied: git cannot read commit $commit."
fi
```

After `STOP` because of the version: do not install this image. It was built before the present form, and `1.0.66`
is higher than every `1.0.0-<n>`: the box would refuse all releases to come. On your own computer:

1. `gh variable delete INT_MANIFEST_CHECK --repo "$repo"`. Without a manifest this check fails, and CI would never
   publish a new one.
2. Delete the directory `manifest` in the manifest repository and merge something into the release branch.
3. When CI has published: `gh variable set INT_MANIFEST_CHECK --repo "$repo" --body true`, and repeat this step.

After `STOP` with no line: `gh run list --branch <release branch>` lists the runs; the summary of the one that built this
`version` names the commit, behind `sha-`. Set `commit` by hand as in "Key 1 is stolen or lost", step 4, and repeat
the commands from `git fetch` on.

Keep `version` and `artifactRef` from the output of the second command for the next steps.

**4. `compose.yaml` and `.env`**, on the box. The first command shows what changes; if you have
changed `compose.yaml` yourself, do that again in the new one.

```bash
cd /opt/gxp/backend
diff compose.yaml ~/gxp-release/backend/compose.yaml
sudo cp ~/gxp-release/backend/compose.yaml compose.yaml
sudo nano .env
```

`.env` needs these four lines, each name only once. In an editor the token gets neither into the
shell history nor into the process list.

```
GXP_IMAGE=<artifactRef>
GXP_UPDATE_BASE_URL=https://api.github.com/repos/nclsgnkl/gxp-int-manifest/contents
GXP_UPDATE_CHANNEL=int
GXP_UPDATE_TOKEN=<gxp-int-box>
```

**5. Log in to the registry**, only if the image is private. Create a
[classic token with only `read:packages`](https://github.com/settings/tokens/new?scopes=read:packages&description=gxp-int-box-images)
(it can read every package of your account; put its expiry date into your calendar) and paste it when
asked for the password. Docker warns that it is stored unencrypted; only root can read it there.

```bash
sudo docker --config /etc/gxp/docker login ghcr.io -u nclsgnkl
```

**6. Start this version**, by hand for the last time. If the box has a database from before the migrations were named
`V1.0.0.001` and so on, this version does not start on it: do `backend/README.md`, "Set the database up anew", from
its step 2 on. It ends with the updater installed; then go on here with "Afterwards" in step 7.

```bash
cd /opt/gxp/backend
sudo docker --config /etc/gxp/docker compose pull app
sudo docker compose up -d --no-build
sudo docker compose ps             # again until app is healthy; a Pi 4 takes up to 5 minutes
sudo docker compose logs app | grep 'on JVM' | tail -n 1      # names <version>
```

If it does not start (`sudo docker compose logs --tail 100 app` says why), go back: copy the two
`.before` files over the new ones, then restore the database as in `backend/README.md`.

**7. Install the updater.** `<version>` is the whole one, such as `1.0.0-23`: with `1.0.0` alone the box
would refuse every `1.0.0-<n>` as older.

```bash
sudo bash ~/gxp-release/backend/updater/install.sh --channel int --current-version <version>
```

If something is missing it changes nothing and says what to do.

Afterwards:

```bash
cd /opt/gxp/backend
systemctl list-timers gxp-updater.timer      # LAST is never more than half a minute ago
sudo docker compose logs app | grep 'Update check failed'     # nothing
sudo rm .env.before                          # it holds the passwords
```

**8. Let an update arrive.** Merge something into the release branch and watch the box:

```bash
sudo journalctl -u gxp-updater -f -o short-precise
```

About 10 minutes later, when CI has published: `applying version=…`, `image id=…` (download
finished), `outcome=applied`. A release that changes the updater, `compose.yaml` or migrations takes about
40 minutes to publish: CI first rehearses updates with it, and publishes nothing if that fails.

If nothing comes, or another outcome: `backend/README.md`, "Is it working?". With the times correct the
calculation in `docs/specs/update-channel.plan.md`.

## 8. Rehearse the way back

First back up the database of the box as in section 7, step 2 (without copying the two files).

The box now installs a **broken release on purpose**, twice. Each time the guest screens are without
a connection for six to eight minutes. Only one release branch may be active: each counts its builds on
its own, so two reach the same version with different content. So merge nothing into the real release branch
until you have cleaned up. First create a room in the manager app; it must survive both rounds.

**Without a migration.** On your own computer:

```bash
git fetch origin && git switch -c release/probe origin/release/alpha
```

Put this line above the last one (`exec …`) of `backend/app/src/main/docker/entrypoint-jvm.sh`. The app
then listens on the wrong port, but only on the box: CI starts the image on amd64 and would stop it.

```bash
if [ "$(uname -m)" = aarch64 ]; then export QUARKUS_HTTP_SSL_PORT=9443; fi
```

```bash
git commit -am "probe: does not get ready on arm64" && git push -u origin release/probe
```

On the box `sudo journalctl -u gxp-updater -f` must show, about 40 minutes later (on a new branch CI runs
all rehearsals):

```
applying version=1.0.0-<n>
image id=…
new image unhealthy (health-timeout), rolling back      ← after 5 minutes
outcome=rolled-back version=1.0.0-<n> (health-timeout)
removed old image …
```

The screens come back, the room is there, `sudo docker compose logs app | grep 'on JVM' | tail -n 1`
names the version from before.

**With a migration.** On the same branch; CI expects the version of the newest migration in a test:

```bash
echo 'CREATE TABLE probe (id int);' > backend/app/src/main/resources/db/migration/V1.0.0.013__probe.sql
```

In `backend/app/src/test/java/de/gxp/system/MigrationTest.java` change `"1.0.0.012"` to `"1.0.0.013"`.
(If there is a newer migration by now: one more than that, in both places.)

```bash
git add backend/app && git commit -m "probe: with a migration" && git push
```

This time, after `rolling back`:

```
database sessions ended, schema history changed
restoring the dump
dump restored
outcome=rolled-back-with-restore version=1.0.0-<n> (health-timeout)
```

The room is there, and the table of the migration is gone, so this prints an empty line:

```bash
sudo docker compose exec -T db psql -U gxp -d gxp -tAc "SELECT to_regclass('probe')"
```

**Clean up.** The broken version is still the published one, also under the tag `int`. The box does not
install it again by itself, but a new box or "install now" would. Replace it right away by a release with a
higher number: one empty commit for each commit of the probe, and one more.

```bash
git fetch origin && git switch release/alpha && git pull
for commit in $(git rev-list release/alpha..release/probe) one-more; do
  git commit --allow-empty -m "chore: release after the rehearsal"
done
git push
git push origin --delete release/probe && git branch -D release/probe
```

The box must install that one (`outcome=applied`). Then delete the room. The box has removed the broken
images itself; the two backups go like all others.

## Later

- **The version** is `<version in backend/app/pom.xml>-<number of the build>`, for example `1.0.0-23`. You raise the
  first part when you want to (all three numbers count); the merge that does is build 1, `1.1.0-1`, and every later
  merge or push to the release branch adds 1. Boxes on `stable` react to the first part only: even a small fix for
  them, or new keys, needs a new patch version (`1.0.1-1`). The number falls or repeats only after a force push, a
  fast-forward to another branch, on a new release branch cut from `main`, or when an old version is set again; CI
  then refuses to publish until you raise the version in the pom, or merge with a merge commit.
- **A token expires.** CI: every run fails with `token-rejected`; create a new one and repeat its
  `gh secret set`. Box: see `backend/README.md`, "A token expires".
- **Repeat a run** with "Re-run failed jobs". After a successful release "Re-run all jobs" fails,
  because its version is already published.
- **The published manifest is broken.** Bad signature or wrong keys: delete `INT_MANIFEST_CHECK`, the
  next release repairs it; then set it again. Unreadable version: `git revert` in the manifest
  repository. Version too high: set a higher one in `backend/app/pom.xml`; its last number is enough
  (published `1.0.7-3`, pom `1.0.8-SNAPSHOT`, next release `1.0.8-1`).
- **The summary of a run warns** about `backend/compose.yaml` or `backend/updater/`: updates do not
  bring them. Copy the files as in section 7, step 3. Then for `compose.yaml` step 4 without `.env`
  and `sudo docker compose up -d --no-build`; for the updater step 7. It keeps its state, keys,
  backups and login.
- **Changes to stored data** are always Flyway migrations: by them the box recognises that it has
  to restore the backup when it goes back. A release that replaces migrations, possible during alpha only, is
  rolled back until you have done `backend/README.md`, "Set the database up anew".
- **Uninstall, or hand a box on:** `backend/README.md`, "Switch it off, uninstall, hand the box on".

### Key 1 is stolen or lost

Sign with key 2 until every box has the new keys in both places: the updater takes them from the signed release, the
app only from its own image, so the release must also be running. Before that a box refuses everything signed with key 3.

1. Lock the thief out. The first command shows the `<id>` of `gxp-ci`:
   ```bash
   gh repo deploy-key list --repo "$store"
   ```
   ```bash
   gh repo deploy-key delete <id> --repo "$store"
   gh secret delete INT_MANIFEST_DEPLOY_KEY --repo "$repo" --env int-release
   gh secret delete INT_SIGNING_KEY --repo "$repo" --env int-release
   gh variable delete INT_MANIFEST_PUBLISH --repo "$repo"
   gh variable delete INT_MANIFEST_CHECK --repo "$repo"
   ```
2. Look for manifests that no run of yours published, and revert each one, the newest first:
   ```bash
   gh repo clone "$store" ~/gxp-int-manifest
   ```
   ```bash
   git -C ~/gxp-int-manifest log -p -- manifest
   ```
   ```bash
   git -C ~/gxp-int-manifest revert --no-edit <commit> && git -C ~/gxp-int-manifest push
   ```
   If the box may have installed one of them, unplug it now and go on with the box as below, after step 4.
3. `bash tools/update/gen-signing-key.sh "$keys" 3`, write the public keys **3 and 2**, in this
   order, into `int-public-keys.pem` and merge it into the release branch and into `main`.
4. Sign with key 2. Version, digest and commit are in the summary of the release branch's run: the commit is what
   follows `sha-` in the list of tags.
   ```bash
   git fetch -q origin
   version=<version>
   commit="$(git rev-parse --verify '<commit>^{commit}')"
   image=ghcr.io/nclsgnkl/guest-expierience-platform/gxp-backend@sha256:<digest>
   bash tools/update/sign-manifest.sh <signing-private-key-2.pem> ~/gxp-int-manifest/manifest \
     --channel int --version "$version" --artifact-ref "$image" --sha256 "${image##*:}" \
     --published-at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
     --trusted-keys backend/app/src/main/resources/update/int-public-keys.pem
   git -C ~/gxp-int-manifest add manifest
   git -C ~/gxp-int-manifest commit -m "int $version, new keys" -m "Source: ${commit:?is missing}" &&
     git -C ~/gxp-int-manifest push
   ```
   Section 7, step 3 needs the line `Source:`.
5. **Check that the box has the new keys and runs the version from step 4.** Neither proves the other. This prints a
   command (`$version` is from step 4); run that on the box:
   ```bash
   state=/var/lib/gxp-updater/state.json
   new_keys="$(grep -v -- ----- backend/app/src/main/resources/update/int-public-keys.pem | paste -sd, -)"
   echo "if sudo grep -qF '\"trustedKeys\": \"$new_keys\"' $state; then
     if sudo grep -qF '\"currentVersion\": \"${version:?is missing}\"' $state; then echo 'GO ON: new keys, and $version runs'
     else echo 'STOP: new keys, but $version does not run'; fi
   else echo 'STOP: still the old keys'; fi"
   ```
   `sudo cat /var/lib/gxp-updater/state.json` on the box says why it is `STOP`.

   After `STOP: new keys, but … does not run` the app still has the old keys:
   - `in-progress`: wait, then check again.
   - `pull-failed`, `disk-full`, `backup-failed` or `interrupted`: the box tries again by itself; "Is it working?" in
     `backend/README.md` says what it lacks.
   - anything else, such as `rolled-back`: the attempt has ended with another version. Push the repair, or an empty
     commit, to the release branch and repeat step 4 with the higher version of that run, still signed with **key 2**.

   After `STOP: still the old keys` the stolen key still counts:
   - `currentVersion` is not a version of yours: the box has installed foreign software, go on as below.
   - `attemptedVersion` is not the version from step 4: the box has not tried it yet. Wait, or look at "Is it working?" in
     `backend/README.md`.
   - `keys-outdated`, `downgrade-refused` or `already-rolled-back`: the version is too low. Push an empty commit to the
     release branch and repeat step 4 with the version of that run.
   - anything else: read its line in `backend/README.md`, "Is it working?", then repeat step 4 the same way.
6. Only after `GO ON`: create a new deploy key (section 2, last command), set both
   secrets as in section 4, but `INT_SIGNING_KEY` from `signing-private-key-3.pem`, and repeat
   section 6 from its second point.

   **Went on too early?** Then the box refuses every release signed with key 3, but still takes one signed with key 2;
   nobody has to visit it. Stop CI from publishing, and wait until no run of the release branch is running:
   ```bash
   gh variable delete INT_MANIFEST_PUBLISH --repo "$repo"
   git -C ~/gxp-int-manifest pull
   ```
   Then push an empty commit to the release branch, repeat step 4 with the version of that run, signed with key 2, and
   go on with step 5.

#### The box may have installed foreign software

That includes every case in which you are not sure. A release with a higher version number is not enough
then: the foreign software could have replaced the keys the box trusts, or the updater itself. Set the box
up again from scratch:

1. **Storage:** a new SD card or disk, or the old one erased completely, with a new operating system.
   Take nothing over from the old one.
2. **Other services on the same Raspberry Pi** are affected as well. Set them up again, too, with new
   passwords and tokens. The foreign software was also inside your home network.
3. **Everything secret that was on the box is known now.** Revoke both of its tokens, gxp-int-box and
   gxp-int-box-images, and create new ones. Choose new passwords for the database, all accounts of the manager
   app (with a new second factor) and the Raspberry Pi; new codes for doors and key boxes, and a new WiFi password.
4. **Backup:** only one from before the theft that has been stored somewhere else than on the box since. If you
   do not know when the key was stolen, take none and enter everything again. A backup brings back the old
   accounts and paired screens: change the passwords again and pair every screen anew.
5. **Certificates:** do not restore `gxp-tls.tgz`, its key was on the box. The box creates a new certificate
   authority; remove the old one from every tablet and PC and install the new one.
6. Install app and updater as in section 7, with the release signed in step 4 above. `install.sh` takes the new
   keys from its files; the check in step 5 above does not apply to this box.

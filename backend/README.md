# Guest Experience Platform — Backend

One self-hosted Quarkus instance per building. Background in
`docs/backend/specification.md`; binding working conventions in
`backend/CLAUDE.md`.

## Pinned versions

| What | Pin |
|---|---|
| Java | 21 (LTS) |
| Quarkus platform | `io.quarkus.platform:quarkus-bom:3.33.3.1` (3.33 LTS) |
| `openapi-generator-maven-plugin` | 7.24.0 |
| PostgreSQL | `postgres:17.11` (compose **and** Dev Services — tests run against what ships) |

**OpenAPI version choice (T-03):** the contract is **OpenAPI 3.1**
(`api/openapi.yaml`). Generator 7.24.0 prints an "OpenAPI 3.1 support is
still in beta" warning but generates both the JAX-RS interfaces and the
TypeScript client correctly for this contract (verified: field-add and
operation-remove both propagate; output is byte-identical across runs). No
fallback to 3.0.x was needed.

Note: older documents name `quarkus-junit5`; Quarkus 3.31
renamed that artifact to `quarkus-junit` (the old id is only a relocation
pom). The pom uses the corrected name — same artifact, same intent.

## First run (production-shaped: HTTPS only)

Since `device-pairing-and-guest-api` the compose unit is **production-
shaped**: `%prod` serves **HTTPS only** — no plain listener, no redirect
(a redirect would still invite the first password over HTTP; decided
2026-08-19). The instance generates its **own CA** and a CA-signed server
certificate on first start (HTTPS on the untrusted LAN, CA
distributed to kiosks at pairing).

Prerequisites: Docker (with the Compose plugin), Java 21 + the committed
Maven wrapper for building.

```bash
# 1. Build the application (also regenerates contract artifacts)
cd backend/app && ./mvnw verify

# 2. The deployment's `.env` — REQUIRED, next to compose.yaml (it is
#    .gitignored). GXP_DB_PASSWORD and GXP_TLS_HOST are read on every start.
#    GXP_ADMIN_PASSWORD is needed for the FIRST boot only (GXP_ADMIN_USERNAME
#    is optional — default "admin").
cd .. && (umask 077 && cat > .env <<'EOF'
GXP_DB_PASSWORD=choose-a-db-password
GXP_TLS_HOST=192.168.1.10
GXP_ADMIN_PASSWORD=choose-the-initial-admin-password
EOF
)

# 3. FIRST start
docker compose up --build

# 4. After the first start: remove the GXP_ADMIN_PASSWORD line from .env.
#    Both services carry `restart: unless-stopped`, so after a reboot or a
#    power cut the unit comes back on its own; `docker compose up -d` is the
#    manual start.
sed -i '/^GXP_ADMIN_PASSWORD=/d' .env && docker compose up -d
```

**After the first start, remove `GXP_ADMIN_PASSWORD` from `.env`.** It is read
once and ignored forever afterwards, but as long as it stays in the
environment it is readable by anyone who can run `docker inspect` or read
`/proc/<pid>/environ` — which needs Docker access, not root. Leaving it out
removes that exposure without changing anything the running instance does; the
password lives on only as a PBKDF2 hash in PostgreSQL. Compose therefore
treats this variable (and `GXP_ADMIN_USERNAME`) as optional (`:-`), while the
other two keep their `:?` guard. A **fresh** instance started without it still
refuses to boot — `FirstUserSeeder` enforces that itself, and its message
names the variable and the ≥ 8 rule.

### From a published image

A box needs neither the source nor Java: `compose.yaml` and `.env` in
`/opt/gxp/backend` are enough. CI publishes an arm64 image for every push, `int` from
`release/**` and `main` from `main`:

```bash
docker login ghcr.io -u <github-user>   # a classic token with read:packages only
echo 'GXP_IMAGE=ghcr.io/nclsgnkl/guest-expierience-platform/gxp-backend:int' >> .env
docker compose pull && docker compose up -d --no-build
```

The same last line updates the box; take a backup first. With the update channel
(below) `GXP_IMAGE` names one version by its digest instead, and the updater rewrites it.

### Variables

- `GXP_DB_PASSWORD` — PostgreSQL password (app and db service).
- `GXP_ADMIN_USERNAME` — the **username of the first manager account**,
  optional, default `admin`; `^[a-z0-9][a-z0-9._-]{0,63}$`. Read on first
  start only, together with the password below.
- `GXP_ADMIN_PASSWORD` — the first account's password, **read on first start
  only**, and the one variable compose does not require
  (password lifecycle): when no manager account exists
  the app creates one from the two variables, hashing the password (JDK
  PBKDF2, 600 000 iterations) into PostgreSQL, and refuses to start if the
  password is unset, blank, or shorter than 8 characters (or the username
  invalid). Once any account exists both variables are **ignored forever** —
  rotate passwords and add accounts through the API (below), not through the
  environment. The values are never logged.
- `GXP_TRUSTED_PROXY_ENABLED` / `GXP_TRUSTED_PROXY` — **off by default; leave
  them off on a LAN-only box.** See "Trusted proxy" below.
- `GXP_TLS_HOST` — the **one stable host name or IP the kiosks use** to reach
  this instance; the server certificate is issued for exactly it (SAN).
  Required in `%prod` — the boot refuses without it (same posture as the
  admin password).
- `GXP_API_DOCS_ENABLED` — optional, default `false`; see "API documentation".
- `GXP_TRANSIT_STATIC_URL`, `GXP_TRANSIT_REALTIME_URL` — optional; see
  "Departures".
- `GXP_WEATHER_STATIONS_URL`, `GXP_WEATHER_FORECAST_URL` — optional; see
  "Weather".
- `GXP_SURROUNDINGS_BUILDS_URL`, `GXP_SURROUNDINGS_MAP_URL`, `GXP_SURROUNDINGS_EXTRACTS_URL` —
  optional; see "Surroundings".
- `GXP_UPDATE_BASE_URL` — optional, `https://` only; where signed releases are
  announced. Empty means no update checks.
- `GXP_UPDATE_CHANNEL` — optional, `stable` (default) or `int`; the app refuses
  to start with any other value.
- `GXP_UPDATE_TOKEN` — optional, only for a private store on GitHub: a token that
  may read the contents of that one repository and nothing else. The base URL is
  then `https://api.github.com/repos/<account>/<repo>/contents`; with any other
  address the app sends no request at all.
- Check the box: `curl -k https://<GXP_TLS_HOST>/api/system/ready` →
  `{"status":"READY"}` (`-k` only until the CA is installed, see the pairing
  workflow); `/api/system/health` answers whenever the process serves HTTPS.
  `/api/system/info` requires an admin or device token (no anonymous version
  fingerprinting).
- Data lives in **two named volumes**: `gxp-pgdata` (database) and `gxp-tls`
  (TLS material); `docker compose down` keeps them, `down -v` destroys both.

### TLS lifecycle

On first start the container entrypoint generates, with `keytool` (already
in the JVM image — no extra dependency):

| What | Parameters |
|---|---|
| Instance CA | EC P-256, self-signed, `CA:true`, valid **20 years** |
| Server certificate | EC P-256, signed by the CA, SAN = `GXP_TLS_HOST`, valid **800 days** |

Both live on the `gxp-tls` volume (PKCS12 keystores + a generated
passphrase file, mode 0600). The entrypoint checks the **server certificate**
at every start and every hour, and issues a new one under the unchanged CA when
less than a year is left, when it is valid for more than 825 days (Apple devices
are understood to refuse that) or when `GXP_TLS_HOST` has changed; Quarkus reads
the file again every hour. A server certificate issued while the clock was wrong
is replaced within about two hours after the clock is right. Paired kiosks keep
trusting without any re-install or re-pairing. If a renewal fails or `ca.p12` is
missing, the box goes on with the certificate it has: look for `gxp-tls: WARNING` in
`docker compose logs app`. Private keys never leave the volume and never appear
in a log. Only the CA is replaced by hand: remove the `gxp-tls` volume, restart,
re-install the CA on every kiosk at the next visit. The box never does that by
itself: if the passphrase file is lost while the keystores are there, it refuses to
start (`FATAL` in the log) and changes nothing; restore the volume from its backup.

A factory reset does not touch the volume: CA and server certificate stay.

The host's own PC and phone warn about the certificate too, until the CA is
installed there; `https://<GXP_TLS_HOST>/manage/certificate` explains how. Since the
download comes over the still untrusted connection, compare the fingerprint the
device shows with that of the box:
`docker compose exec app keytool -printcert -file /tls/ca.pem`.

## Pairing a kiosk

Pairing is manager-attended and needs no typing of codes on the kiosk:

1. **Install the instance CA on the kiosk (a human provisioning step).** Open
   `https://<GXP_TLS_HOST>/manage/certificate` on it: the page offers the CA
   and explains how to install it. A web page cannot do that itself; a person
   does it once per device.
2. **The kiosk requests a pairing code:** `POST /api/pairing/requests`
   (unauthenticated, **not** rate-limited — owner decision 2026-08-24) → a
   short **display code** the kiosk shows, a **poll secret** it keeps (never
   displayed — the code alone can never yield a token, the screen stands in a
   guest-accessible room), and a 10-minute expiry. Live requests are bounded
   by that expiry and the opportunistic cleanup on each create, not by a
   budget; guessing a code is infeasible on entropy and TTL alone (32⁸ ≈
   1.1 × 10¹² combinations, valid 10 minutes).
3. **The manager confirms the code to a room** in the manager app, "Zimmer &
   Bildschirme" → "Bildschirm koppeln". It sends `POST /api/manager/pairings`
   with `{"code": "…", "roomId": …, "deviceName": "…"}`. The device exists only
   after step 4, so the app then reads the list of devices until the new one has
   reported, for a minute at most.
4. **The kiosk polls** `GET /api/pairing/requests/{code}` with the
   `GXP-Pairing-Secret` header: `202` while pending, then **`200` with the
   device token exactly once** (the request is atomically claimed; any later
   poll — like any unknown/expired/wrong-secret request — is the same `404`).

The device token is long-lived, stored **hashed** server-side, does not
idle out, and is the device's identity: the kiosk's room is derived from it,
never from any request parameter.

### Device administration & revocation

Screens are renamed and revoked in the manager app, which hides revoked ones
(`GET /api/manager/devices` still lists them). Revocation is **immediate**: the token is dead on the device's very next
request (verification reads the row every time — no grace window, no cache).
Deleting a room with active devices is a `409` naming them; revoke or
re-pair first. No device operation ever returns token material.

## Departures (`transit`)

The departure screen is calculated on the box from the open GTFS timetable of
[gtfs.de](https://gtfs.de/) — kiosks never load anything, and nothing about the
property or its stops is sent. The data comes from
[DELFI e.V.](https://www.delfi.de/) and is licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Delays and
cancellations come from the matching
[realtime feed](https://gtfs.de/de/realtime/),
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The screen
names sources and licences and says that the data is filtered. Change that line
with the source.

- `GXP_TRANSIT_STATIC_URL` — the whole address of the GTFS archive; default the
  gtfs.de feed of all Germany. Long-distance trains are left out; what counts as
  one is in `TimetableImport`. An address set here stays in use: with the one of
  the local transport feed (`nv_free`), the default before, there are no trains.
- `GXP_TRANSIT_REALTIME_URL` — the whole address of the GTFS-realtime feed that
  belongs to that archive (same ids); default gtfs.de. Its trip updates must
  name `trip_id` and `start_date`.
- Realtime is fetched only while someone views departures, at most every two
  minutes: about 7 MB each time, so up to some 200 MB per hour of viewing.
  Without it the screen shows the timetable.
- The box loads nothing until a stop is searched or stored. A load is about
  300 MB of download, needs 1 GB of free disk space for it (nothing of the file
  stays), takes up to two minutes on a Raspberry Pi 5 with a fast line and
  keeps about 130 MB in the database, up to about 400 MB with 8 busy stops
  (for which the Java heap of 1 GB that the image sets is enough). It happens after the first
  search, after every change of which stops are stored (not of their order), and
  at night when the source has something newer.
- A load takes at most 48,000 trips and 1.2 million stop times for all stops
  together. Eight stops in a big city's centre come to half of that, in Berlin to
  four fifths; eight of the busiest all over Berlin are too many.

It is set up in the manager app, "Bereiche" → "Abfahrten", and switched on under "Menü". Storing
stops loads the timetable once more after the search has loaded it. About half of the railway
stations are a stop of their own, apart from the bus stop in front of them
(`Regensburg-Prüfening` and `Prüfening, Bahnhof`): store both.
`GET /api/manager/modules/transit/preview` answers what guests would see.

## Weather (`weather`)

The box loads the forecast of one station (MOSMIX_L, 18 KB) from the
[open data](https://opendata.dwd.de/) of the Deutscher Wetterdienst,
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); the request names the
station and says nothing about the property. It does so when a station is stored and then while
someone looks at the weather, at most once an hour; when the hours since midnight
are missing, it loads one earlier run after that. Without internet the last
forecast serves for 48 hours. The screen names the source: change that line with
the source.

- `GXP_WEATHER_STATIONS_URL` — the whole address of the list of stations.
- `GXP_WEATHER_FORECAST_URL` — the whole address of a station's forecast as KMZ,
  with `{station}` wherever its id belongs and `{run}` where the run does. The
  box puts `LATEST` there or, for the hours since midnight that the latest run
  lacks, the hour of issue in UTC, as `2026122321`. Without `{run}` it only loads
  that one file, and today's high and low may be missing on the first day.
  Default:
  `https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/single_stations/{station}/kml/MOSMIX_L_{run}_{station}.kmz`
- `compose.yaml` hands variables to the container one by one: these two only
  arrive when they are listed there.

It is set up in the manager app, "Bereiche" → "Wetter", and switched on under "Menü".

## Surroundings

Map and places come from [OpenStreetMap](https://www.openstreetmap.org/copyright)
([ODbL](https://opendatacommons.org/licenses/odbl/)) and lie on the box; kiosks
never ask the sources, which learn the position only rounded to 0.1 degrees. The
screen names the source: change that line with the source.

- `GXP_SURROUNDINGS_BUILDS_URL`, `GXP_SURROUNDINGS_MAP_URL` — the list of worldwide map
  builds and what comes before a build's name; default
  [Protomaps](https://maps.protomaps.com/builds/). Only the ranges around the
  property are read, in about 160 requests: about 130 MB, half a minute on a fast
  line, and as much in the database.
- `GXP_SURROUNDINGS_EXTRACTS_URL` — the list of OpenStreetMap extracts, in the format of
  its default, [Geofabrik's](https://download.geofabrik.de/) `index-v1.json`; the
  extracts must lie on the same server. Set but empty, the box loads no places and
  guests see only the manager's own. A load reads one to five files one after the other,
  in Germany about 400 MB together, Austria is one of 820 MB; each is deleted after
  reading. Geofabrik's `robots.txt` leaves the extracts to one other program; the owner
  decided to load them all the same, as rarely as described below and under the box's own
  name.
- `compose.yaml` does not hand these three to the container yet: to set one, add it to
  the `environment` of `app`.
- The box loads when a position is stored, when asked to, and after a week at
  night. What has not changed at the source is not loaded again.

It is set up in the manager app, "Bereiche" → "Umgebung": first the position, then, once the
places are loaded, the choice of places. The menu entry is enabled from the start.

## API documentation

Off by default: everything is set up in the manager app, and anyone on the LAN could
read the document. `GXP_API_DOCS_ENABLED=true` in `.env` (then `docker compose up -d`)
turns on Swagger UI at `https://<GXP_TLS_HOST>/q/swagger-ui` and the contract it shows
at `/q/openapi`, both served from the box itself; the operations stay protected. In dev
mode both are on. To try the operations of a manager, run `managerLogin`, paste the
returned `token` into **Authorize** (scheme `bearerAuth`, the token alone), then call them.

## Manager auth workflow

The whole manager surface (`/api/manager/**`) is bearer-token secured. Since
`auth-hardening` there are **named manager accounts** (`manager_user`, every
one an admin), and the password of an account is sent to exactly one
endpoint:

```bash
# Log in — the ONLY operation that ever sees the password
curl -s -X POST https://<host>/api/manager/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"…"}'
# → {"token":"…","username":"admin","idleTimeoutSeconds":600,"expiresAt":"…"}

# Use the token (in-memory only on the client)
curl -s https://<host>/api/manager/property \
  -H 'Authorization: Bearer <token>'

# Log out — drops the presented token server-side immediately
curl -s -X POST https://<host>/api/manager/logout \
  -H 'Authorization: Bearer <token>'

# Change your OWN password (≥ 8 characters) — drops every token of YOUR
# account, including the caller's; log in again with the new password
curl -s -X PUT https://<host>/api/manager/password \
  -H 'Authorization: Bearer <token>' -H 'Content-Type: application/json' \
  -d '{"currentPassword":"…","newPassword":"…"}'
```

- **Sliding idle expiry:** tokens idle out after 10 minutes; every
  authenticated request slides the window, and every authenticated response
  carries the refreshed expiry in the **`GXP-Token-Expires`** header
  (ISO-8601 instant) so a client can warn before idle-out.
- **Per-address login throttle (auth-hardening, reopening the 2026-08-24
  decision):** login, the own-password change and the password of a factory
  reset are throttled **per
  attributed client address, never globally and never per account**:
  5 failures within 15 minutes block that address for 60 s, doubling on
  every further exhaustion up to 900 s, answered `429 too-many-attempts` +
  `Retry-After` *before* any PBKDF2 work or database read; a success clears
  the address. Another address — and the manager's correct password from
  it — is never affected, which is exactly what the two withdrawn global
  mechanisms got wrong. Wrong-username, deactivated-account and wrong-
  password answers are one generic `401 invalid-credentials` after the same
  PBKDF2 work (no wording or timing oracle). On the LAN the attributed
  address is the socket peer; see "Trusted proxy" for the remote case.
- The token store is in-memory: **a restart logs everyone out** (deliberate).

### User management (admin, `/api/manager/users`)

```bash
curl -s https://<host>/api/manager/users -H 'Authorization: Bearer <token>'
curl -s -X POST https://<host>/api/manager/users -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' -d '{"username":"reception","password":"…"}'   # 201
curl -s -X POST https://<host>/api/manager/users/<id>/deactivate -H 'Authorization: Bearer <token>'  # 204
curl -s -X POST https://<host>/api/manager/users/<id>/reactivate -H 'Authorization: Bearer <token>'  # 204
curl -s -X PUT  https://<host>/api/manager/users/<id>/password -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' -d '{"newPassword":"…"}'                       # 204
curl -s -X DELETE https://<host>/api/manager/users/<id>/second-factor -H 'Authorization: Bearer <token>'  # 204
```

Deactivating an account, resetting its password or resetting its second
factor drops **that account's** tokens on the next request; you cannot
deactivate, password-reset or factor-reset **yourself** (`409`) — another
admin does it, so the last working account can never lock itself out. A
locked-out user recovers through another admin or, if there is none, with the
command below, never through the environment variables.

### Forgotten password

On the box, in the folder of `compose.yaml`, while the app is running:

```bash
docker compose exec app java -cp '/deployments/app/*:/deployments/lib/main/*' \
  de.gxp.user.control.ResetPassword
```

It names the active accounts and asks for the new password in the terminal, where it
stays invisible; it takes no arguments, so that no password ends up in the shell's
history or the list of processes. The account's open sessions end at once, and the audit log
records it with `console` as the address. The second factor stays as it is.

Whoever can run this has Docker access and with it the database; there is no
endpoint for it. After many failed attempts the login may still ask to wait
up to 15 minutes; `docker compose restart app` ends that as well.

### Factory reset

What goes and what stays is in `docs/specs/factory-reset.md`. The manager app offers it; the
calls behind it, for an admin on the LAN (through the trusted proxy the `POST` is a `403`):

```bash
# noted, answered with 202, then the app ends itself; Docker starts it again
curl -s -X POST https://<host>/api/manager/factory-reset -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' -d '{"password":"…"}'
# none | requested | failed
curl -s https://<host>/api/manager/factory-reset -H 'Authorization: Bearer <token>'
# dismiss a failure
curl -s -X DELETE https://<host>/api/manager/factory-reset -H 'Authorization: Bearer <token>'
```

- It takes place while the app starts, before it answers anything, and depends on
  `restart: unless-stopped`. In dev mode nothing starts the app again: do it by hand.
- `docker compose logs app` names its steps (`Factory reset: …`) and, for a failure, the
  step and the kind of error. After a failure the old data is there unchanged.
- The database holds old and new for a moment: with the disk full it fails. With not a byte
  left, PostgreSQL refuses connections and the app cannot start until there is space; then
  it carries out the reset.
- Dumps made before stay where they are, with everything that was reset.

### Second factor (TOTP + recovery codes) — required through the proxy only

Every account may enrol an RFC 6238 authenticator (SHA-1, 6 digits, 30 s —
what every authenticator app defaults to). The factor is **asked for only on
requests that arrive through the trusted proxy** (remote operations); on the
LAN the login is username + password and the code fields are ignored.

```bash
# 1. Enrol — returns the secret and an otpauth:// URI to scan; state "pending"
curl -s -X POST https://<host>/api/manager/users/me/second-factor \
  -H 'Authorization: Bearer <token>'
# 2. Confirm with the first code from the app — returns the TEN recovery codes,
#    shown exactly once; store them offline
curl -s -X POST https://<host>/api/manager/users/me/second-factor/confirm \
  -H 'Authorization: Bearer <token>' -H 'Content-Type: application/json' -d '{"code":"123456"}'
# Status: none | pending | confirmed, and how many recovery codes remain
curl -s https://<host>/api/manager/users/me/second-factor -H 'Authorization: Bearer <token>'
# Regenerate recovery codes (invalidates all previous ones) / disable the factor —
# both confirm the password
curl -s -X POST https://<host>/api/manager/users/me/recovery-codes \
  -H 'Authorization: Bearer <token>' -H 'Content-Type: application/json' -d '{"password":"…"}'
curl -s -X DELETE https://<host>/api/manager/users/me/second-factor \
  -H 'Authorization: Bearer <token>' -H 'Content-Type: application/json' -d '{"password":"…"}'

# Remote login (via the proxy): password + totpCode, or password + recoveryCode
curl -s -X POST https://<host>/api/manager/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"…","totpCode":"123456"}'
curl -s -X POST https://<host>/api/manager/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"…","recoveryCode":"ab12cd34ef"}'
```

- A via-proxy login **without** a code is answered `401
  second-factor-required` before the password is even looked at and does not
  count against the throttle (the UI round-trip must not eat the budget).
  With a code, password and factor are verified together and every miss is
  the one generic `invalid-credentials`; an account **without a confirmed
  factor cannot log in remotely at all** (same generic answer).
- Each TOTP code is accepted **once** (±1 step tolerance, last accepted step
  stored per user); each recovery code is spent on use. Two simultaneous
  logins with the same code yield one session.
- **Lost authenticator:** use a recovery code, then regenerate/disable and
  re-enrol — or, with none left, have another admin reset your factor
  (`DELETE /api/manager/users/<id>/second-factor`) and enrol again on the
  LAN.
- **The box's clock must be right.** TOTP is a function of time. A Raspberry
  Pi 5 has an RTC with a connector for a backup battery: with the battery
  fitted the clock survives a power cut, and NTP only has to correct its
  drift. **Without the battery, and on older Pis,** the clock is wrong after a
  power cut until it is **NTP-synchronised**, which remote login then
  requires. A clock that regressed after a reboot refuses every code
  (fail-closed; LAN logins are unaffected) until it catches up.

### Trusted proxy (`GXP_TRUSTED_PROXY_ENABLED`, `GXP_TRUSTED_PROXY`)

Both default to **off / loopback (`127.0.0.1/32`) — leave them there on a
LAN-only box.** With the switch off every `Forwarded` / `X-Forwarded-*` header
is ignored and the socket peer is the attributed address for the throttle and
the audit trail. The switch exists for the remote-operations relay
(`docs/backend/remote-operations.md`): set `GXP_TRUSTED_PROXY_ENABLED=true`
and `GXP_TRUSTED_PROXY` to the relay's **exact** address (`/32`) and the box
then (1) attributes a request to the `for=` address of the standard
`Forwarded` header **only** when it arrives from that peer, and (2) treats
such requests as remote — the second factor becomes mandatory for them.

- **Relay obligation:** the relay must **replace** the `Forwarded` header with
  a single `for=` element (never append — Quarkus honours the first element)
  and must not terminate TLS for the box (see the remote-operations spec).
- **Never put a LAN range in `GXP_TRUSTED_PROXY`.** Any peer in that range
  could then choose its own throttle bucket — and anyone else's — by sending
  a `Forwarded` header, turning the login throttle into a weapon on that
  range; and every such peer would be treated as remote.
- Only the standard `Forwarded` header is honoured (`X-Forwarded-For` and the
  PROXY protocol stay off); the details and the reason for each pin are in
  `application.properties`.

### Audit trail (admin, read-only)

Every manager mutation and every verified login outcome (success, failure)
leaves an append-only row — the `429` and the code-less via-proxy
`second-factor-required` answers are not recorded: when, actor
(null for a failed login), attributed address, via-proxy flag, action,
entity, entity id and field name — **never a value**, by schema. A failed
login records the account it matched (or nothing), never the submitted text.
The answer has one entry for each save, with all the fields it changed; the
manager app shows it under "Protokoll".

```bash
# newest first; page ≥ 0, size 1..200, default 50
curl -s 'https://<host>/api/manager/audit?page=0&size=50' -H 'Authorization: Bearer <token>'
# → {"entries":[{"id":…,"occurredAt":"…","actor":"admin","address":"127.0.0.1","viaProxy":false,
#                "action":"update","entity":"property","entityId":"1","fields":["name"]}, …],
#    "page":0,"size":50,"total":…}
```

There is no update or delete endpoint. **Retention is 365 days**: the
scheduled job `AuditScheduler` (daily at 02:00, alongside the pairing-request
sweep and the token purge) deletes older rows. A `429` is never recorded —
the throttled path stays free of database work.

## Assets

Uploads are raw binary bodies (`POST /api/manager/assets?kind=LOGO|ARTWORK|PLACE`,
no multipart) and are strictly checked server-side:

- **Allow-list `image/png` + `image/jpeg` only**, verified by decoding the
  content — a mismatch between declared type and actual bytes is a `400`.
  SVG is rejected on purpose (stored-XSS vector when served); WebP has no
  JDK decoder and cannot be content-verified.
- **10 MiB cap** (app-enforced → `413`; the HTTP layer's limit is set to
  12M so the app's error answers, not the transport's).
- Anything over **2560 px** longest edge (`PLACE`: 1600 px) is downscaled server-side and
  re-encoded; the stored sha-256/size/dimensions describe the stored bytes.
- A photo is turned upright by its EXIF orientation, and all metadata is removed (EXIF
  with GPS, XMP, comments, whatever follows the image); the colour profile stays. Only
  what must be turned or downscaled, or cannot be taken apart, is compressed anew.
- Delivery uses the sha-256 as a **strong `ETag`** (`304` on
  `If-None-Match`); metadata lists never read the payload column.
- Deleting an asset still referenced by the property, a room or a module's content is a
  `409` naming the referrer.

No manual database setup: Flyway migrations under
`app/src/main/resources/db/migration/` run at startup. They are named
`V<product version>.<number>__<topic>.sql`; the three-digit number starts again at `001` with
each product version and has nothing to do with the number of the build. During alpha they may
still be replaced: "Set the database up anew" below.

## Serving the apps (production)

Both Angular apps ship **inside the backend jar**, on the same HTTPS origin as
`/api`: the guest app at `/`, the manager app under `/manage/`. The Maven profiles
`bundle-guest-app` and `bundle-manager-app` copy the **prebuilt** bundles into
`META-INF/resources`; each is active when its build exists in `frontend/dist/`.

```bash
cd frontend && npx ng build frontend && npx ng build manager   # 1. Angular production builds
cd ../backend/app && ./mvnw clean package   # 2. picks the bundles up automatically
cd .. && docker compose up --build   # 3. unchanged image/compose
```

- **`clean` matters** when toggling a bundle: `process-resources` copies
  into `target/classes`, and a previously copied app survives an unclean
  rebuild.
- Without a frontend build the profiles stay inactive: backend-only
  `./mvnw test`/`package` remain Node-free and green and simply serve no app.
- Reloading a deep link (`/einstellungen`, `/manage/x`) serves the `index.html` of
  its app (`SpaRoutingHandler`).
- Every answer carries a content security policy (`ContentSecurityPolicy`): the browser
  loads only what the box serves, and only the box itself may frame the guest app, for the
  manager's preview. `/q` is merely not to be framed. `ng serve` doesn't send it, so
  check anything it could block with the packaged apps.
- Static-resource cache headers are disabled
  (`quarkus.http.static-resources.caching-enabled=false`): the default
  `immutable, max-age=86400` would pin a stale `index.html` for a day after
  an update; on a LAN appliance the larger download on a (rare) reload is the
  better trade.

## Development

```bash
cd backend/app
./mvnw quarkus:dev   # Dev Services starts postgres:17.11 automatically (Docker required)
./mvnw verify        # build + tests (@QuarkusTest against Dev Services)
```

Dev/test deliberately configure **no datasource URL** — Quarkus Dev Services
provisions PostgreSQL. Production reads `GXP_DB_JDBC_URL` /
`GXP_DB_USERNAME` / `GXP_DB_PASSWORD` from the environment (supplied by
`compose.yaml`).

### The dev seed (`%dev` only)

A fresh `quarkus:dev` database is seeded by `de.gxp.infrastructure.devseed.DevDataSeeder`
with the example-property content, a few house info topics, the guest Wi-Fi,
the departure screen for three stops in Pentling, the weather there, twelve
invented places in Regensburg for the surroundings, an active stay on room `1` and one paired device whose bearer token is the
**public, dev-only** literal:

```
gxp-dev-device-token
```

Its safety derives from its **hash never existing in a production database**,
never from secrecy (REQ-504): the seeder is `@IfBuildProfile("dev")` — the
**bean** is removed from the container at build time, so no seeding code can
run in `%prod` or `%test` (verified at review: a prod build generates no
`DevDataSeeder_Bean`/observer class, while every other bean has one). The
compiled class itself — and with it this literal and the seed SQL — still
ships inside the jar and is simply never instantiated; a grep over the
image's `META-INF/resources` therefore proves nothing about it, which is why
the runtime assertions below are the actual proof. The compose smoke asserts
the inverse:
a fresh `%prod` instance has zero devices and answers this token with `401`.
The Angular dev server picks the same literal up from
`frontend/src/environments/environment.development.ts` — `ng serve` +
`quarkus:dev` render a paired, occupied kiosk with zero manual pairing.
Re-seeding is idempotent (keyed on the dev device row), so nothing you edit
via the manager API is ever overwritten by a restart.

### Departures in development

The seed stores three stops and enables the screen, and dev mode reads the gtfs.de
feeds, so it shows real departures; the first view loads the whole feed.
`GXP_TRANSIT_STATIC_URL` and `GXP_TRANSIT_REALTIME_URL` name other sources.
Start the two processes in two terminals, from the repository root:

```bash
cd backend/app && ./mvnw quarkus:dev
```

```bash
cd frontend && npx ng serve   # first time on a checkout: npm ci before it
```

Then open `http://localhost:4200/transit`.

The weather is seeded likewise: the station Regensburg, and its real forecast at
the first view.

### Surroundings in development

`http://localhost:4200/surroundings` shows the seeded places without a map. The box loads
nothing by itself in dev, because every new dev database would fetch it again. To load map
and places, which the search needs (some 500 MB, once an hour at most):

```bash
TOKEN=$(curl -s localhost:8080/api/manager/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"test-admin-password-1"}' | sed 's/.*"token":"\([^"]*\)".*/\1/')
curl -X POST -H "Authorization: Bearer $TOKEN" localhost:8080/api/manager/modules/surroundings/update
```

## Changing the API contract

`api/openapi.yaml` is the source of truth. The workflow (REQ-209):

```
edit api/openapi.yaml
        │
   ./mvnw verify  ──► generate-jaxrs ──► SystemApi.java changes ──► compile fails
        │                                                            until Resource/Control follow
        ├────────────► generate-ts-client ──► packages/api-client/ diff
        ├────────────► generate-openapi-bundle ──► META-INF/openapi.yaml (served as /q/openapi)
        │
implement/adjust Resource + Control (+ Mapper, migration if needed)
        │
one commit: api/openapi.yaml + backend code + packages/api-client/
```

- Generated Java lives under `target/generated-sources/` and is **never
  committed** — the backend cannot compile against a stale interface, so
  contract drift is a compile failure.
- `packages/api-client/` is generated TypeScript, **committed and never
  hand-edited** — a diff there means the contract changed. Generation is
  deterministic: an unchanged contract produces no diff.

## Backup & restore

Instance state is the PostgreSQL database in the `gxp-pgdata` volume —
**backup is one `pg_dump`** — **plus the `gxp-tls` volume** (CA + server
key material):

```bash
cd /opt/gxp/backend
# The database, without the timetable and the map's tiles, which the box loads again. The other
# surroundings_* tables stay: they hold places the manager adopted and the source no longer has.
(umask 077; sudo docker compose exec -T db pg_dump -U gxp -d gxp --format=custom \
  --exclude-table-data='transit_*' --exclude-table-data=surroundings_tile > ~/gxp-backup.dump)
sudo docker compose exec -T db pg_restore -f /dev/null < ~/gxp-backup.dump && echo "the dump is complete"
# The certificates
(umask 077; sudo docker run --rm -v gxp_gxp-tls:/tls:ro postgres:17.11 tar cz -C /tls . > ~/gxp-tls.tgz)
```

**Restore the database.** First paste this function; it puts a dump in the place of everything
there is, or changes nothing. (`pg_restore --clean` would stop halfway at an error and leave
the tables of a newer version behind.)

```bash
restore_dump() {
  sudo docker compose exec -T db bash -o pipefail -c '
    { echo "SET log_min_messages = panic; BEGIN;"
      echo "DROP SCHEMA IF EXISTS gxp_factory_reset, public CASCADE;"
      echo "CREATE SCHEMA public AUTHORIZATION pg_database_owner; GRANT USAGE ON SCHEMA public TO PUBLIC;"
      if pg_restore -f -; then echo "COMMIT;"; else printf "\n\\\\.\nSELECT 1/0;\n"; fi
    } | psql -X -q -v ON_ERROR_STOP=1 -U gxp -d gxp > /dev/null 2>&1'
}
```

If the updater is installed, stop it. Stopping the timer does not end an update that is running;
the second command waits for it, which can take several minutes:

```bash
sudo systemctl stop gxp-updater.timer
sudo flock /run/lock/gxp-updater.lock true
sudo grep '"outcome"' /var/lib/gxp-updater/state.json
```

If the last one says `in-progress`, an update was cut off, and only the updater can finish it:
`sudo systemctl start gxp-updater.timer`, wait until it says something else, then stop it again
with all three. A restart of the box starts the timer, too. If it stays `in-progress`: "When `in-progress`
does not end" below.

Then, with your dump in the last line:

```bash
cd /opt/gxp/backend
sudo docker compose stop app
sudo docker compose up -d --wait db
sudo cat ~/gxp-backup.dump | restore_dump && echo RESTORED || echo "NOT RESTORED, the database is as it was"
```

After `RESTORED` start the app. `GXP_IMAGE` in `.env` must name the version the dump comes from
or a newer one; an older one does not start on it. Until the map is loaded again, guests see the
places without it; with automatic updates of the map off, load it in the manager app.

```bash
sudo docker compose up -d --no-build
sudo systemctl start gxp-updater.timer    # only if the updater is installed
```

**Restore the certificates**, only if the volume is lost, before the app starts:

```bash
sudo docker run --rm -i -v gxp_gxp-tls:/tls postgres:17.11 tar xz -C /tls < ~/gxp-tls.tgz
```

Binary assets (logo, artwork, images of places) live in the database as `BYTEA` precisely so
the dump stays the data backup. Losing the TLS volume is survivable but
expensive, stated honestly: the next start generates a **new CA** and a
person must **re-install it in every kiosk's trust store** (device tokens
live in PostgreSQL, so no re-pairing is needed).

### Set the database up anew (alpha only)

Until the first productive version a release may replace the migrations. It then does not start on
the database of an earlier one, and changes nothing in it:

- `app` starts again and again: `sudo docker compose ps` shows it as `Restarting` or `Up` for a few seconds,
  never `healthy`, and `sudo docker compose logs app | grep 'failed validation'` finds something. The version
  from before still runs on this database.
- With the updater the box goes back by itself: `outcome=rolled-back` with `container-restarting` or
  `health-timeout`. Every later release ends the same way, each time with some minutes without a
  connection, until you have done this.

**Lost for good:** property, rooms, stays, texts, images, accounts, paired screens, timetable, map,
settings and the audit trail. A backup does not bring them back: it only fits the version it comes from.
The certificates stay, so every tablet goes on trusting the box.

1. **Updater installed?** Stop it with the three commands in "Backup & restore" and go on only when the last
   one does not say `in-progress`.
2. **Get the release:** `tools/update/README.md`, section 7, steps 3 and 4; without an updater so far steps 1 to 5.
   Then `.env` names the new image in `GXP_IMAGE`, and you know its `<version>`. For the first account add
   `GXP_ADMIN_PASSWORD=<at least 8 characters>` to `.env`, and download the image while the old version still runs:
   ```bash
   cd /opt/gxp/backend
   sudo nano .env
   sudo docker --config /etc/gxp/docker compose pull app
   ```
3. **Look at the name of the database volume.** This must print `gxp_gxp-pgdata /var/lib/postgresql/data`; if not, stop here:
   ```bash
   cd /opt/gxp/backend
   sudo docker inspect -f '{{range .Mounts}}{{.Name}} {{.Destination}}{{end}}' "$(sudo docker compose ps -aq db)"
   ```
4. **Delete it**, and nothing else. Never use `down -v` or `prune` for this: they also take the certificates, or
   what belongs to other services on the box. Put the new image, the `artifactRef` from step 2, in the place of
   `<artifactRef>`; the command deletes only if Compose is going to start exactly this one.
   ```bash
   if cd /opt/gxp/backend && sudo docker compose config --images | grep -qxF '<artifactRef>'; then
     sudo docker compose rm -sf app db && sudo docker volume rm gxp_gxp-pgdata > /dev/null
     sudo docker volume ls -q --filter name=gxp_
   else
     echo 'STOP, nothing was deleted: Compose would not start this image.'
   fi
   ```
   After `STOP` go back to step 2: `GXP_IMAGE` in `/opt/gxp/backend/.env` is not the new image. Otherwise the list
   still has `gxp_gxp-tls`, and `gxp_gxp-updates` if the box had it: a version from `main` (migrations up to `V28`)
   never did, and step 5 creates it.
5. **Start:**
   ```bash
   cd /opt/gxp/backend
   sudo docker compose up -d --no-build
   sudo docker compose ps                          # again until app is healthy; a Pi 4 takes up to 5 minutes
   ```
   **Only when `app` is `healthy` and you could log in as `admin`**, take the password out of `.env` again; that starts
   the app once more, and before its first start is done there may be no account yet:
   ```bash
   cd /opt/gxp/backend
   sudo sed -i '/^GXP_ADMIN_PASSWORD=/d' .env && sudo docker compose up -d --no-build
   ```
6. **Install the updater, or install it again**; that starts its timer. Its old state names the old version and would be
   kept, and the old backups fit no longer but hold guest names, so both go first:
   ```bash
   sudo rm -rf /var/lib/gxp-updater/state.json /var/lib/gxp/backups
   sudo bash ~/gxp-release/backend/updater/install.sh --channel int --current-version <version>
   ```
   If it stops because the box trusts other keys, add `--replace-key`; the files from step 2 bring the current ones.
7. Set up the property in the manager app, pair every screen again, and delete backups of your own, such as
   `~/gxp-backup.dump`. Automatic updates are on again, whatever was set before.

## Permanent stays

For a **single-apartment deployment** (one box, one property, a handful of
rooms, no central reservation system) the straightforward way to make every
room read as occupied — so the home screen renders at all, instead of
standby — is a stay per room that runs for all practical purposes forever,
rather than re-booking each room every week by hand.

In the manager app that is a stay with "Ohne Abreise" ticked: it is saved with
the `checkOut` below, and every stay from the year 9999 on is shown that way.
Through the API, create one stay for each room with this exact shape:

```bash
curl -sk https://<host>/api/manager/stays \
  -H "Authorization: Bearer <admin token>" \
  -H "Content-Type: application/json" \
  -d '{
        "roomId": <the room id>,
        "displayName": "Niclas & Lisa",
        "checkIn": "2000-01-01T00:00:00Z",
        "checkOut": "9999-12-31T00:00:00Z",
        "status": "BOOKED"
      }'
```

**`displayName: "Niclas & Lisa"`** is the owner's decided literal, used
identically for every room's permanent stay. The shipped greeting template
is not touched by this convention — in this deployment's configured
property content the headline reads the **host's** name, so *"Willkommen im
Airbnb von Niclas & Lisa!"* is the intended sentence.

**Why `2000-01-01` / `9999-12-31`, and specifically not `Instant.MAX`.**
`GuestContentVersion.fingerprintOf` (the ETag stamp for a room's guest
content) calls `stay.getCheckOut().toInstant().toEpochMilli()`, which throws
on overflow. PostgreSQL's `timestamptz` column accepts anything up to
294276 AD — far beyond the `long`-millisecond range `toEpochMilli()` can
hold (~292 278 994 AD) — and **nothing validates the write** against that
line. A stay saved with a `checkOut` beyond it (such as `Instant.MAX`) would
make **every** `GET /api/guest/content` for that room throw a 500,
permanently, with no way to fix it short of editing the row directly.
`9999-12-31` sits about four orders of magnitude inside the safe range and
is proven end-to-end by `PermanentStayTest`
(`backend/app/src/test/java/de/gxp/stay/PermanentStayTest.java`). The owner
declined a code-level upper bound on `checkOut` precisely because this is
written down here — do not treat that gap as an oversight, and do not add a
bound without raising it as a new decision first. `checkIn` at `00:00:00Z`
rather than `23:59:59Z` is deliberate too: in `Europe/Berlin` (UTC+1 in
December) the latter would roll the locally-rendered date into year 10000, a
five-digit year that still formats but is not what this convention intends.

**Consequences, not defects — know these before using the convention:**

- **The permanent stay blocks every other non-cancelled stay of that room.**
  Invariant 5 (no overlapping stays per room) applies to it like any other
  stay: to put a real, shorter-term guest in a room later, first end it
  ("Jetzt beenden" in the manager app) or **shorten or cancel** it
  (`status: CANCELLED`) — a cancelled stay conflicts with nothing. Attempting
  to create an overlapping stay without doing so answers `409 stay-overlap`,
  naming the permanent stay by its `displayName`.
- **The guest's language/appearance choice is never reset.** It lives on
  the stay row and goes before the start values a manager sets there; under
  normal operation a new stay starts clean by construction. A permanent stay removes that reset — a
  kiosk's language/appearance choice persists indefinitely, which is
  probably what a single, stable household wants anyway.
- **What guests set in a widget is never reset either**, and goes before start
  values the manager sets later (`PUT /api/manager/widgets` and the room's
  own). Only a newly created stay begins with the start values again.
- **Don't choose the "Check-out" card in such a deployment**: it would name
  the time of a check-out that never comes.
- **Property text interpolating `{stay.checkOut|date}` or
  `{stay.checkOut|time}` renders the far-future date** (e.g.
  *"31.12.9999, 01:00"*) under this convention. This is a consequence to be
  aware of, not an instruction to change anything: the greeting and
  info-module text that may use those placeholders is property **data**
  (configuration, not code), and whether to keep or edit it is the
  property owner's call, not something this convention makes for you.

## Updating this box

With the update channel the box does it itself. Without it by hand: with a published image as in
"From a published image", from the sources with `docker compose up -d --build`. `GXP_IMAGE` in
`.env` pins one build. Take a backup first; by hand nothing is rolled back automatically.

### Update channel

What it does: `docs/specs/update-channel.md`. Setting it up: `tools/update/README.md`. It needs
`GXP_UPDATE_BASE_URL` in `.env`, keys in the image and the updater on the host
(`backend/updater/`, a systemd timer): the app looks for signed releases and leaves a request in
the `gxp-updates` volume, the updater checks it again and installs it.

All commands below run on the box, in `/opt/gxp/backend`.

#### Is it working?

```bash
systemctl list-timers gxp-updater.timer      # LAST: at most half a minute ago, or an update is running
sudo journalctl -u gxp-updater -n 30         # updates and faults only; empty until something happens
sudo cat /var/lib/gxp-updater/state.json     # how the last attempt ended: outcome, message
sudo docker compose logs app | grep 'Update check failed' | tail -n 1   # why the app finds nothing
```

| `outcome` | Meaning, and what to do |
|---|---|
| `none` | No attempt yet. |
| `in-progress` | Running, or cut off; the next run goes on by itself. If that does not change: see below. |
| `applied` | The new version runs. |
| `rolled-back` | The new version was not healthy (`message`), the previous one runs. Publish a repaired one; during alpha see also "Set the database up anew". |
| `rolled-back-with-restore` | The same, and the backup of the database was put back. |
| `rollback-failed` | Needs you: see below. With `backup-too-old` the backup is more than a day old, or the clock was wrong; the box did not put it over newer data, and the app may be off. |
| `pull-failed` | Download failed, the box tries again. With `registry-login`: the login below is missing or expired. |
| `disk-full` | Less than 3 GB free, the box tries again. Make room: `df -h`, `sudo docker system df`. |
| `backup-failed` | The database could not be saved, nothing was installed; the box tries again. See `sudo docker compose logs db`. |
| `interrupted` | Cut off before the new version was started; the box tries again. |
| `already-rolled-back` | This version was rolled back before. Wait for the next one, or install it by hand in the API. |
| `downgrade-refused` | Not newer than the version that runs; on `stable` a higher number behind the `-` alone is not enough. |
| `invalid-signature` | Signed with a key this box does not trust. Nobody but you should publish: find out who did. |
| `wrong-channel` | A release of the other channel. |
| `minimum-from-version-not-met` | The version that runs is too old for this release. Install one in between first. |
| `artifact-mismatch`, `malformed` | The release or the request is damaged. Publish again. With `keys-refused` or `keys-outdated` nothing was installed and the box trusts the same keys as before: its new keys were not signed with the offline key, or their version is not higher than that of the last change of keys. |
| `config-failed` | `.env` lacks something `compose.yaml` requires: `sudo docker compose config -q` names it. Only the app shows this one; the journal says more. |

If the app finds nothing: `token-rejected` means `GXP_UPDATE_TOKEN` has expired, `no-trusted-keys`
an image without keys for this channel, `unreachable` no internet, `http-error` a wrong
`GXP_UPDATE_BASE_URL` or no access to the repository.

#### When `in-progress` does not end

A download alone may take half an hour. If nothing changes after that, `sudo journalctl -u gxp-updater -n 30` says what
the updater is waiting for. Leave its timer on: as soon as the cause is gone, it finishes the update by itself.

- `could not be saved`: the disk is full. Make room: `df -h`, `sudo docker system df`. Do not delete images of the app, the
  box may need the previous one.
- `the database does not answer`: repair `db` first; `sudo docker compose logs --tail 100 db` says what is wrong, often a
  full disk as well. Then `sudo docker compose up -d --wait db`.
- nothing new at all: `systemctl list-timers gxp-updater.timer`. If it is off: `sudo systemctl start gxp-updater.timer`.

**Only if the database cannot be repaired**, end the update by hand. Everything entered since its backup is lost.

1. Stop the updater with the three commands in "Backup & restore". This time go on although it says `in-progress`.
2. Copy the backup away and note the four values:
   ```bash
   sudo grep -E '"(backupFile|previousImage|currentVersion|trustedKeys)"' /var/lib/gxp-updater/state.json
   sudo install -m 0600 -o "$USER" /var/lib/gxp/backups/<backupFile> ~/gxp-backup.dump
   ```
3. Let the updater forget this update, and set `GXP_IMAGE` in `.env` to `<previousImage>`: the backup belongs to it.
   ```bash
   sudo rm /var/lib/gxp-updater/state.json
   sudo nano .env
   ```
4. Put an empty database in the place of the broken one. The second command deletes that for good:
   ```bash
   sudo docker compose rm -sf app db
   sudo docker volume rm gxp_gxp-pgdata
   sudo docker compose up -d --wait db
   ```
5. Restore `~/gxp-backup.dump` as in "Backup & restore", start the app after `RESTORED`, but not the timer. Do not start the
   app before that: on an empty database it sets itself up as a new box.
6. When `app` is `healthy` and rooms and stays are there, install the updater again; that starts the timer, too:
   ```bash
   sudo bash ~/gxp-release/backend/updater/install.sh --channel <channel> --current-version <currentVersion>
   ```
   If `trustedKeys` was not `null`, the box had got new keys and has forgotten them with `state.json`. Then copy the files of the
   published release first (`tools/update/README.md`, section 7, step 3) and add `--replace-key`. Otherwise it trusts its first
   keys again, maybe a stolen one.
7. Release the backup: `sudo rm /var/lib/gxp/backups/<backupFile>.keep`, and delete `~/gxp-backup.dump`.

The box now tries the same release once more, on int at once. If you do not want that, switch updates off before step 6 (below).

#### After `rollback-failed`

1. No further update meanwhile: stop the updater with the three commands in "Backup & restore",
   and go on only when it does not say `in-progress` (if it always does: see above).
2. The backup of this attempt is `/var/lib/gxp/backups/<backupFile>`; the name is in `state.json`, or it is the
   newest one with a file `….dump.keep` beside it. While that file is there, the box does not delete the backup,
   however old it gets.
3. See what `message` says:
   - `env-not-written`: the previous version runs, but `.env` could not be written. Make room, set
     `GXP_IMAGE` there to `currentImage` from `state.json`, then go to the last step.
   - `restore-failed`, `cut-off-too-often`, `state-unusable`: the database may still be the one of the
     new version, or empty; then the app is off or does not get ready. Restore this backup:
     "Backup & restore". Do not start the app before that: on an empty database it sets itself up as a
     new box. The backup belongs to the version in `previousImage`; `GXP_IMAGE` must name that one.
   - `backup-too-old`: the database is as it was, with everything entered since the backup. The app is off if the new version
     had already changed it. Look first whether what was entered is worth keeping: the time in the name of the backup is in
     UTC, `sudo journalctl -u gxp-updater` says what happened after it. Copy the backup away (`sudo install -m 0600 -o "$USER" /var/lib/gxp/backups/<backupFile> ~/gxp-backup.dump`).
     Then either restore it, "Backup & restore", with `GXP_IMAGE` naming `previousImage`; or keep the data and publish a
     repaired higher version: set `GXP_IMAGE` to its image, then `sudo docker --config /etc/gxp/docker compose pull app` and
     `sudo docker compose up -d --no-build`.
   - anything else: the backup is back, but the previous version is not healthy.
     `sudo docker compose logs --tail 100 app` says why.
4. Check with `sudo docker compose ps` that `app` is `healthy`, and in the manager app that rooms and stays are
   there. Then release the backup; from then on it goes like all others, after 30 days at the latest. The box
   does that by itself only when a later update has ended with a healthy app.
   ```bash
   sudo rm /var/lib/gxp/backups/<backupFile>.keep
   sudo systemctl start gxp-updater.timer
   ```

#### A token expires

Note both dates when you create them.

- `GXP_UPDATE_TOKEN`: from then on the checks end in `token-rejected`. Put a new one into `.env`, then
  `sudo docker compose up -d --no-build`. An update found before stays on offer.
- The login for the registry (only for a private image): put in the new token when asked for the
  password. An expired login fails even if the image is public by now; then log out instead.
  ```bash
  sudo docker --config /etc/gxp/docker login ghcr.io -u <github-user>
  sudo docker --config /etc/gxp/docker logout ghcr.io
  ```

#### Switch it off, uninstall, hand the box on

- **Off:** remove `GXP_UPDATE_BASE_URL` from `.env`, then `sudo docker compose up -d --no-build`. The app
  stops looking for updates and drops a waiting request, one made by hand included. An update that is
  already running still comes to its end.
- **Uninstall the updater:** `sudo bash ~/gxp-release/backend/updater/install.sh --uninstall`. That also
  removes its state and the login for the registry; the app goes on running. The release directory
  comes from `tools/update/README.md`, "Copy the files". `STOPPED` means that an update is running or was
  cut off: wait as it says, with the timer running, and repeat it.
- **Before you hand a box on**, uninstall and go on only after `Uninstalled`: a running update still needs
  its backup. Remove `GXP_UPDATE_TOKEN` from `.env` as well, and delete the database backups, those kept
  after `rollback-failed` included. They hold
  guest names and the WiFi password; neither uninstalling nor a factory reset deletes them. Remember copies
  of your own, such as `~/gxp-backup.dump`.
  ```bash
  sudo rm -rf /var/lib/gxp/backups
  ```

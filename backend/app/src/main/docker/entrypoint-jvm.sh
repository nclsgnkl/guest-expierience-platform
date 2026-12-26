#!/bin/bash
# TLS before the start: on first start an instance CA and a server certificate
# signed by it, generated with keytool onto the volume mounted at /tls; later the
# server certificate is renewed under the unchanged CA, so that everything that
# trusts the CA goes on doing so. Then exec the stock run-java launcher.
#
# No key material or passphrase is ever echoed or put into an argv (which is
# world-readable through /proc); files are created 0600 (umask).

set -euo pipefail

TLS_DIR="${GXP_TLS_DIR:-/tls}"
CA_KEYSTORE="$TLS_DIR/ca.p12"
SERVER_KEYSTORE="$TLS_DIR/server.p12"
CA_PEM="$TLS_DIR/ca.pem"
PASS_FILE="$TLS_DIR/keystore-pass"
# On the same file system as the rest, so that moving a finished file is atomic.
STAGE="$TLS_DIR/new"
# Set once the box has been running for a while and had time to set its clock.
running=""

DAY=86400
# Apple devices are understood to refuse server certificates of more than 825 days.
MAX_DAYS=825
VALID_DAYS=800
RENEW_DAYS=365

if [ -z "${GXP_TLS_HOST:-}" ]; then
    echo "FATAL: GXP_TLS_HOST is not set. Set it to the host name or IP the kiosks use" >&2
    echo "       to reach this instance - the server certificate is issued for it." >&2
    exit 1
fi

umask 077

# SAN type: an IPv4 literal must be an ip: SAN, anything else a dns: SAN.
if [[ "$GXP_TLS_HOST" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    SAN="ip:$GXP_TLS_HOST"
    LISTED_SAN="  IPAddress: $GXP_TLS_HOST"
else
    SAN="dns:$GXP_TLS_HOST"
    LISTED_SAN="  DNSName: $GXP_TLS_HOST"
fi

store_tool() {
    keytool -J-Duser.language=en -J-Duser.timezone=UTC "$@" -storepass:file "$PASS_FILE"
}

# A Pi without a battery for its clock can start in the past. It is certainly later
# than the build of the application and the creation of the CA.
now() {
    local time at_least
    time="$(date +%s)"
    for at_least in $(stat -c %Y "${JAVA_APP_JAR:-/deployments/quarkus-run.jar}" "$CA_KEYSTORE" 2>/dev/null); do
        if [ "$at_least" -gt "$time" ]; then time="$at_least"; fi
    done
    echo "$time"
}

# A day early, for devices whose clock is slow.
start_date() {
    date -u -d "@$(($(now) - DAY))" '+%Y/%m/%d %H:%M:%S'
}

list_server_certificate() {
    store_tool -list -v -alias server -keystore "$1" | sed '/^Certificate\[2\]:/,$d'
}

# Why the server certificate has to be renewed; prints nothing if it is good.
renewal_reason() {
    local listed from until now
    if [ ! -f "$SERVER_KEYSTORE" ]; then echo "there is none"; return; fi
    if ! listed="$(list_server_certificate "$SERVER_KEYSTORE" 2>/dev/null)" ||
        ! from="$(date -d "$(sed -n 's/^Valid from: \(.*\) until: .*/\1/p' <<< "$listed")" +%s 2>/dev/null)" ||
        ! until="$(date -d "$(sed -n 's/^Valid from: .* until: //p' <<< "$listed")" +%s 2>/dev/null)"; then
        echo "it cannot be read"
        return
    fi
    now="$(now)"
    if ! grep -qxF -- "$LISTED_SAN" <<< "$listed"; then
        echo "it is for another host"
    elif [ $((until - from)) -gt $((MAX_DAYS * DAY)) ]; then
        echo "it is valid for more than $MAX_DAYS days"
    elif [ $((until - now)) -lt $((RENEW_DAYS * DAY)) ]; then
        echo "it is valid for less than $RENEW_DAYS more days"
    elif [ -n "$running" ] && [ "$from" -gt "$now" ] && [ "$(date +%s)" -ge "$now" ]; then
        # Issued while the clock was ahead. A clock behind the build (see now) proves
        # nothing: by that one a good certificate would be replaced by an old one.
        echo "it is valid only from a day in the future"
    fi
}

# Only where there is neither ca.p12 nor server.p12. Until ca.p12 is there the next
# start begins anew, so that file comes last.
create_ca() {
    rm -rf "$STAGE" "$CA_PEM" &&
        mkdir "$STAGE" &&
        head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' > "$PASS_FILE" &&
        store_tool -genkeypair -alias ca -keyalg EC -groupname secp256r1 -sigalg SHA256withECDSA \
            -startdate "$(start_date)" -validity 7300 -dname "CN=GXP Instance CA" \
            -ext "bc:c=ca:true" -ext "ku:c=keyCertSign,cRLSign" \
            -keystore "$STAGE/ca.p12" -storetype PKCS12 &&
        sync "$PASS_FILE" "$STAGE/ca.p12" &&
        mv -f "$STAGE/ca.p12" "$CA_KEYSTORE"
}

export_ca_pem() {
    rm -rf "$STAGE" &&
        mkdir "$STAGE" &&
        store_tool -exportcert -alias ca -keystore "$CA_KEYSTORE" -rfc -file "$STAGE/ca.pem" &&
        sync "$STAGE/ca.pem" &&
        mv -f "$STAGE/ca.pem" "$CA_PEM" &&
        rmdir "$STAGE"
}

# The old certificate stays in place until the new one is complete.
issue_server_certificate() {
    local new="$STAGE/server.p12" start issued=0
    start="$(start_date)"
    rm -rf "$STAGE" &&
        mkdir "$STAGE" &&
        store_tool -genkeypair -alias server -keyalg EC -groupname secp256r1 -sigalg SHA256withECDSA \
            -startdate "$start" -validity "$VALID_DAYS" -dname "CN=$GXP_TLS_HOST" \
            -keystore "$new" -storetype PKCS12 &&
        store_tool -certreq -alias server -keystore "$new" -file "$STAGE/server.csr" &&
        store_tool -gencert -alias ca -keystore "$CA_KEYSTORE" -sigalg SHA256withECDSA \
            -infile "$STAGE/server.csr" -outfile "$STAGE/server.pem" -rfc \
            -startdate "$start" -validity "$VALID_DAYS" \
            -ext "san=$SAN" -ext "ku:c=digitalSignature" -ext "eku=serverAuth" &&
        store_tool -importcert -noprompt -alias gxp-ca -file "$CA_PEM" -keystore "$new" &&
        store_tool -importcert -noprompt -alias server -file "$STAGE/server.pem" -keystore "$new" &&
        list_server_certificate "$new" | grep -xF -- "$LISTED_SAN" > /dev/null &&
        sync "$new" &&
        mv -f "$new" "$SERVER_KEYSTORE" || issued=1
    rm -rf "$STAGE"
    return "$issued"
}

renew_if_due() {
    local reason
    if [ ! -f "$CA_KEYSTORE" ]; then
        echo "gxp-tls: WARNING: the key of the CA (ca.p12) is missing - the server certificate cannot be renewed" >&2
        return
    fi
    if [ ! -s "$CA_PEM" ] && ! export_ca_pem; then
        echo "gxp-tls: WARNING: the certificate of the CA could not be exported from ca.p12" >&2
    fi
    reason="$(renewal_reason)"
    if [ -z "$reason" ]; then return; fi
    echo "gxp-tls: issuing a server certificate for $GXP_TLS_HOST under the CA: $reason"
    if ! issue_server_certificate; then
        echo "gxp-tls: WARNING: no server certificate could be issued - keeping what there is" >&2
    fi
}

if [ ! -f "$CA_KEYSTORE" ] && [ ! -f "$SERVER_KEYSTORE" ]; then
    echo "gxp-tls: first start - generating the instance CA"
    if ! create_ca; then
        echo "FATAL: the instance CA could not be created in $TLS_DIR" >&2
        exit 1
    fi
elif [ ! -s "$PASS_FILE" ]; then
    echo "FATAL: the passphrase (keystore-pass) of the keys in $TLS_DIR is missing or empty." >&2
    echo "       Restore the gxp-tls volume from its backup (see README, Backup & restore)." >&2
    echo "       Without a backup, remove the volume: the next start creates a new CA, which" >&2
    echo "       has to be installed on every kiosk again. Nothing has been changed." >&2
    exit 1
fi

renew_if_due
if [ ! -f "$SERVER_KEYSTORE" ]; then
    echo "FATAL: there is no server certificate in $TLS_DIR" >&2
    exit 1
fi

# For a box that runs for years, and for a clock that was wrong at the start: Quarkus
# reads the file again every hour, too (quarkus.tls.reload-period).
while sleep 1h; do
    running=1
    renew_if_due || true
done &

# The CA PEM is PUBLIC material (kiosks install it); the pairing endpoint
# reads it - make sure a pre-existing volume's copy is readable.
if [ -f "$CA_PEM" ]; then chmod 644 "$CA_PEM"; fi

# Hand the material to Quarkus (application.properties %prod interpolates
# these - missing variables refuse the boot, the GXP_ADMIN_PASSWORD posture).
export GXP_TLS_KEYSTORE_PATH="$SERVER_KEYSTORE"
export GXP_TLS_KEYSTORE_PASSWORD="$(cat "$PASS_FILE")"
export GXP_TLS_CA_PEM_PATH="$CA_PEM"

exec /opt/jboss/container/java/run/run-java.sh "$@"

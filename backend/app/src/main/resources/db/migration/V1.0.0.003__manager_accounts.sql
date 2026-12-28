-- Named manager accounts. The first one is not seeded here but written on first start from
-- GXP_ADMIN_PASSWORD. password_hash is pbkdf2-sha256$<iterations>$<salt-b64>$<hash-b64>.
-- The TOTP secret is stored as is (HMAC needs it). totp_confirmed_at NULL with a secret =
-- enrollment pending; totp_last_step guards against replay.
CREATE TABLE manager_user (
    id                bigserial   PRIMARY KEY,
    username          text        NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
    password_hash     text        NOT NULL,
    active            boolean     NOT NULL DEFAULT true,
    created_at        timestamptz NOT NULL,
    updated_at        timestamptz NOT NULL,
    totp_secret       text,
    totp_confirmed_at timestamptz,
    totp_last_step    bigint
);

-- SHA-256 hex, single-use.
CREATE TABLE manager_recovery_code (
    id        bigserial PRIMARY KEY,
    user_id   bigint    NOT NULL REFERENCES manager_user (id) ON DELETE CASCADE,
    code_hash text      NOT NULL,
    used_at   timestamptz
);
CREATE INDEX manager_recovery_code_user ON manager_recovery_code (user_id);

-- Single-row admin credential, not seeded here: written on first start from
-- GXP_ADMIN_PASSWORD. password_hash is pbkdf2-sha256$<iterations>$<salt-b64>$<hash-b64>.
CREATE TABLE admin_credential (
    id             smallint    PRIMARY KEY CHECK (id = 1),
    password_hash  text        NOT NULL,
    updated_at     timestamptz NOT NULL
);

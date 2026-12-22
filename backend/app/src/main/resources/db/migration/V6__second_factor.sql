-- TOTP second factor. The secret is stored as is (HMAC needs it). Confirmed_at
-- NULL with a secret = enrollment pending; totp_last_step guards against replay.
-- Recovery codes are SHA-256 hex and single-use.
ALTER TABLE manager_user
    ADD COLUMN totp_secret       text,
    ADD COLUMN totp_confirmed_at timestamptz,
    ADD COLUMN totp_last_step    bigint;
CREATE TABLE manager_recovery_code (
    id        bigserial PRIMARY KEY,
    user_id   bigint    NOT NULL REFERENCES manager_user(id) ON DELETE CASCADE,
    code_hash text      NOT NULL,
    used_at   timestamptz
);
CREATE INDEX manager_recovery_code_user ON manager_recovery_code(user_id);

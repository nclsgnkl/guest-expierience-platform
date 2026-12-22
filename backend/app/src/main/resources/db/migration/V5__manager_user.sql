-- Named manager accounts replace admin_credential; an existing credential is
-- carried over as user `admin`. password_hash keeps the PBKDF2 format.
CREATE TABLE manager_user (
    id            bigserial   PRIMARY KEY,
    username      text        NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
    password_hash text        NOT NULL,
    active        boolean     NOT NULL DEFAULT true,
    created_at    timestamptz NOT NULL,
    updated_at    timestamptz NOT NULL
);
INSERT INTO manager_user (username, password_hash, active, created_at, updated_at)
    SELECT 'admin', password_hash, true, updated_at, updated_at FROM admin_credential;
DROP TABLE admin_credential;

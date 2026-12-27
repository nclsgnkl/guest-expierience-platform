-- A requested reset to factory settings, carried out by the next start. No row: none is requested.
CREATE TABLE factory_reset (
    id           smallint    PRIMARY KEY CHECK (id = 1),  -- single row
    state        text        NOT NULL CHECK (state IN ('requested', 'failed')),
    -- The account that stays. No foreign key: the reset itself checks that it still exists.
    user_id      bigint      NOT NULL,
    address      text        NOT NULL,
    requested_at timestamptz NOT NULL,
    attempts     smallint    NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3)
);

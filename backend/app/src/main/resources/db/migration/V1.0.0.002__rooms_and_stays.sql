CREATE TABLE room (
    id                  bigserial PRIMARY KEY,
    code                text NOT NULL UNIQUE CHECK (code <> ''),
    display_name        text NOT NULL,
    artwork_asset_id    bigint NULL REFERENCES asset (id) ON DELETE RESTRICT,
    default_language    text NULL CHECK (default_language   IN ('de', 'en')),
    default_appearance  text NULL CHECK (default_appearance IN ('light', 'dark', 'system'))
);

-- Stays survive a room only deliberately: RESTRICT + Control pre-check (409
-- naming them). "Active" is derived from the clock, never stored.
CREATE TABLE stay (
    id                bigserial   PRIMARY KEY,
    room_id           bigint      NOT NULL REFERENCES room (id) ON DELETE RESTRICT,
    display_name      text        NOT NULL,
    check_in          timestamptz NOT NULL,
    check_out         timestamptz NOT NULL,
    -- what the guest chose; it goes before the manager's start values below
    guest_language    text NULL CHECK (guest_language   IN ('de', 'en')),
    guest_appearance  text NULL CHECK (guest_appearance IN ('light', 'dark', 'system')),
    status            text NOT NULL CHECK (status IN ('BOOKED', 'CANCELLED')),
    -- Tells a kiosk one stay from another. Random, because the id counts the stays.
    guest_key         uuid NOT NULL DEFAULT gen_random_uuid(),
    start_language    text NULL CHECK (start_language   IN ('de', 'en')),
    start_appearance  text NULL CHECK (start_appearance IN ('light', 'dark', 'system')),
    CONSTRAINT ck_stay_range CHECK (check_in < check_out)
);

-- One default room so a fresh instance is usable with zero manual DB work.
INSERT INTO room (code, display_name) VALUES ('1', 'Zimmer 1');

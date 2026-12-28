-- Platform metadata behind GET /api/system/info (`name` is the product name,
-- not the property's).
CREATE TABLE instance_info (
    id          smallint PRIMARY KEY CHECK (id = 1),  -- single row
    name        text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Uploaded images.
CREATE TABLE asset (
    id           bigserial PRIMARY KEY,
    mime_type    text    NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg')),
    byte_size    integer NOT NULL,
    width        integer NOT NULL,
    height       integer NOT NULL,
    sha256       text    NOT NULL,
    kind         text    NOT NULL CHECK (kind IN ('LOGO', 'ARTWORK', 'PLACE')),
    data         bytea   NOT NULL,
    name         text    NOT NULL DEFAULT '',
    uploaded_at  timestamptz NULL,
    thumbnail    bytea       NULL   -- made when somebody first looks at it
);

-- Exactly one property row, DB-enforced.
CREATE TABLE property (
    id                      smallint PRIMARY KEY CHECK (id = 1),
    name                    text NOT NULL,
    main_language           text NOT NULL CHECK (main_language IN ('de', 'en')),
    timezone                text NOT NULL,  -- IANA id, ZoneId-validated in the Control
    brand_primary           text NOT NULL CHECK (brand_primary      ~ '^#[0-9a-fA-F]{6}$'),
    brand_primary_deep      text NOT NULL CHECK (brand_primary_deep ~ '^#[0-9a-fA-F]{6}$'),
    brand_secondary         text NOT NULL CHECK (brand_secondary    ~ '^#[0-9a-fA-F]{6}$'),
    default_appearance      text NOT NULL CHECK (default_appearance IN ('light', 'dark', 'system')),
    logo_asset_id           bigint NULL REFERENCES asset (id) ON DELETE RESTRICT,
    artwork_asset_id        bigint NULL REFERENCES asset (id) ON DELETE RESTRICT,
    -- local times that new stays start with in the manager app; stored stays keep theirs
    default_check_in_time   time NOT NULL DEFAULT '15:00',
    default_check_out_time  time NOT NULL DEFAULT '11:00'
);

CREATE TABLE property_translation (
    property_id       smallint NOT NULL REFERENCES property (id) ON DELETE CASCADE,
    language          text     NOT NULL CHECK (language IN ('de', 'en')),
    hero_subtitle     text     NOT NULL,
    headline          text     NOT NULL,  -- raw greeting template
    paragraph         text     NOT NULL,
    standby_headline  text     NOT NULL,  -- raw standby template ({property.name} only)
    standby_message   text     NOT NULL,
    PRIMARY KEY (property_id, language)
);

CREATE TABLE property_language_option (
    property_id  smallint NOT NULL REFERENCES property (id) ON DELETE CASCADE,
    code         text     NOT NULL CHECK (code IN ('de', 'en')),
    short_label  text     NOT NULL,
    label        text     NOT NULL,  -- endonym, never translated
    locale       text     NOT NULL,
    sort_index   integer  NOT NULL,
    PRIMARY KEY (property_id, code)
);

CREATE TABLE property_appearance_option (
    property_id  smallint NOT NULL REFERENCES property (id) ON DELETE CASCADE,
    mode         text     NOT NULL CHECK (mode IN ('light', 'dark', 'system')),
    icon         text     NOT NULL,
    sort_index   integer  NOT NULL,
    PRIMARY KEY (property_id, mode)
);

-- How far the manager app's guided setup has got. The keys in steps are the app's own.
CREATE TABLE onboarding (
    id     smallint PRIMARY KEY CHECK (id = 1),  -- single row
    state  text  NOT NULL CHECK (state IN ('new', 'started', 'finished')),
    steps  jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(steps) = 'object')
);

INSERT INTO instance_info (id, name) VALUES (1, 'Guest Experience Platform');

-- Neutral placeholders the manager edits.
INSERT INTO property (id, name, main_language, timezone,
                      brand_primary, brand_primary_deep, brand_secondary,
                      default_appearance)
VALUES (1, 'Meine Unterkunft', 'de', 'Europe/Berlin',
        '#5b6472', '#3f4652', '#8892a0', 'light');

INSERT INTO property_translation (property_id, language, hero_subtitle,
                                  headline, paragraph,
                                  standby_headline, standby_message)
VALUES (1, 'de',
        'Herzlich willkommen',
        'Willkommen, {stay.displayName}!',
        'Diese Anzeige ist noch nicht eingerichtet. Bitte passen Sie Texte und Branding im Verwaltungsbereich an.',
        '{property.name}',
        'Herzlich willkommen');

INSERT INTO property_language_option (property_id, code, short_label, label, locale, sort_index)
VALUES (1, 'de', 'DE', 'Deutsch', 'de-DE', 0),
       (1, 'en', 'EN', 'English', 'en-GB', 1);

INSERT INTO property_appearance_option (property_id, mode, icon, sort_index)
VALUES (1, 'light',  'phosphorSun',        0),
       (1, 'dark',   'phosphorMoon',       1),
       (1, 'system', 'phosphorCircleHalf', 2);

INSERT INTO onboarding (id, state) VALUES (1, 'new');

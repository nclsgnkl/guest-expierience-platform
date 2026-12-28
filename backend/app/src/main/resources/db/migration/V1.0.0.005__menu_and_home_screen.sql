-- The menu and what the home screen shows. room_id NULL is the property's setting, one with a
-- room applies to that room alone. Uniqueness per scope must include the NULL one: NULLS NOT DISTINCT.

-- ---------------------------------------------------------------- menu
-- The release catalogue. `einstellungen` is app chrome, not a catalogue entry, so it can't be disabled.
CREATE TABLE menu_item_definition (
    key                 text PRIMARY KEY,
    default_icon        text    NOT NULL,
    route               text    NOT NULL,  -- home's route is the empty string
    default_sort_index  integer NOT NULL,
    introduced_release  text    NOT NULL
);

CREATE TABLE menu_item_definition_translation (
    key       text NOT NULL REFERENCES menu_item_definition (key) ON DELETE CASCADE,
    language  text NOT NULL CHECK (language IN ('de', 'en')),
    label     text NOT NULL,
    PRIMARY KEY (key, language)
);

CREATE TABLE menu_item_config (
    id             bigserial PRIMARY KEY,
    menu_item_key  text   NOT NULL REFERENCES menu_item_definition (key) ON DELETE CASCADE,
    room_id        bigint NULL REFERENCES room (id) ON DELETE CASCADE,
    enabled        boolean NULL,   -- each field nullable: absent = inherit per-field
    sort_index     integer NULL,
    icon_override  text    NULL,
    CONSTRAINT uq_menu_item_config_scope UNIQUE NULLS NOT DISTINCT (menu_item_key, room_id)
);

CREATE TABLE menu_item_config_translation (
    config_id  bigint NOT NULL REFERENCES menu_item_config (id) ON DELETE CASCADE,
    language   text   NOT NULL CHECK (language IN ('de', 'en')),
    label      text   NOT NULL,
    PRIMARY KEY (config_id, language)
);

-- ---------------------------------------------------------------- cards and widgets
-- A row only names a card, icon and texts are the module's. sort_index 0..3 plus
-- per-scope uniqueness = at most 4 cards per scope.
CREATE TABLE action_card_config (
    id          bigserial PRIMARY KEY,
    room_id     bigint  NULL REFERENCES room (id) ON DELETE CASCADE,
    sort_index  integer NOT NULL CHECK (sort_index BETWEEN 0 AND 3),
    module_key  text    NOT NULL REFERENCES menu_item_definition (key),
    card_key    text    NOT NULL,
    CONSTRAINT uq_action_card_scope_sort UNIQUE NULLS NOT DISTINCT (room_id, sort_index),
    CONSTRAINT uq_action_card_scope_card UNIQUE NULLS NOT DISTINCT (room_id, module_key, card_key)
);

-- settings, here and below: values of the widget's fields as JSON, {"<field>": ["<value>", ...]}.
-- What there is to set is the module's; a value it no longer offers stays and does not count.
CREATE TABLE widget_config (
    id          bigserial PRIMARY KEY,
    room_id     bigint  NULL REFERENCES room (id) ON DELETE CASCADE,
    sort_index  integer NOT NULL CHECK (sort_index >= 0),
    module_key  text    NOT NULL REFERENCES menu_item_definition (key),
    widget_key  text    NOT NULL,
    settings    text    NOT NULL DEFAULT '{}',  -- the manager's start values
    CONSTRAINT uq_widget_scope_sort UNIQUE NULLS NOT DISTINCT (room_id, sort_index),
    CONSTRAINT uq_widget_scope_widget UNIQUE NULLS NOT DISTINCT (room_id, module_key, widget_key)
);

-- What guests set, for their stay.
CREATE TABLE guest_widget_settings (
    id          bigserial PRIMARY KEY,
    stay_id     bigint NOT NULL REFERENCES stay (id) ON DELETE CASCADE,
    module_key  text   NOT NULL REFERENCES menu_item_definition (key),
    widget_key  text   NOT NULL,
    settings    text   NOT NULL,
    CONSTRAINT uq_guest_widget_settings UNIQUE (stay_id, module_key, widget_key)
);

-- A room that shows no cards or no widgets at all, whatever the property has. Having none of its own
-- means that it shows the property's.
CREATE TABLE room_shows_none (
    id      bigserial PRIMARY KEY,
    room_id bigint NOT NULL REFERENCES room (id) ON DELETE CASCADE,
    kind    text   NOT NULL CHECK (kind IN ('card', 'widget')),
    CONSTRAINT uq_room_shows_none UNIQUE (room_id, kind)
);

-- ---------------------------------------------------------------- catalogue
INSERT INTO menu_item_definition (key, default_icon, route, default_sort_index, introduced_release)
VALUES ('home',         'phosphorHouse',             '',              0, '1.0.0'),
       ('info',         'phosphorInfo',              '/info',         1, '1.0.0'),
       ('surroundings', 'phosphorMapPin',            '/surroundings', 2, '1.0.0'),
       ('smart-home',   'phosphorLightbulbFilament', '/smart-home',   3, '1.0.0'),
       ('services',     'phosphorShoppingBag',       '/services',     4, '1.0.0'),
       ('wlan',         'phosphorWifiHigh',          '/wlan',         5, '1.1.0'),
       ('transit',      'phosphorBus',               '/transit',      6, '1.1.0'),
       ('weather',      'phosphorCloudSun',          '/weather',      7, '1.1.0');

INSERT INTO menu_item_definition_translation (key, language, label)
VALUES ('home',         'de', 'Home'),       ('home',         'en', 'Home'),
       ('info',         'de', 'Info'),       ('info',         'en', 'Info'),
       ('surroundings', 'de', 'Umgebung'),   ('surroundings', 'en', 'Nearby'),
       ('smart-home',   'de', 'Smart Home'), ('smart-home',   'en', 'Smart Home'),
       ('services',     'de', 'Services'),   ('services',     'en', 'Services'),
       ('wlan',         'de', 'WLAN'),       ('wlan',         'en', 'Wi-Fi'),
       ('transit',      'de', 'Abfahrten'),  ('transit',      'en', 'Departures'),
       ('weather',      'de', 'Wetter'),     ('weather',      'en', 'Weather');

-- These start disabled; a missing row means enabled.
INSERT INTO menu_item_config (menu_item_key, room_id, enabled)
VALUES ('wlan',    NULL, false),
       ('transit', NULL, false),
       ('weather', NULL, false);

-- Additional catalogue entries are disposable test fixtures (so the sidebar
-- overflows), not product: nothing may depend on a particular key or label.
-- They are disabled at property scope because a missing config row means
-- "enabled" and a release must not change running guest screens.

-- 1. definitions — default_sort_index continues 5..12 after the existing 0..4
INSERT INTO menu_item_definition (key, default_icon, route, default_sort_index, introduced_release)
VALUES ('wlan',         'phosphorWifiHigh',          '/wlan',          5, '1.1.0'),
       ('anreise',      'phosphorClock',             '/anreise',       6, '1.1.0'),
       ('hausordnung',  'phosphorFileText',          '/hausordnung',   7, '1.1.0'),
       ('muell',        'phosphorRecycle',           '/muell',         8, '1.1.0'),
       ('aerztliches',  'phosphorFirstAid',          '/aerztliches',   9, '1.1.0'),
       ('parken',       'phosphorCar',               '/parken',       10, '1.1.0'),
       ('gastronomie',  'phosphorForkKnife',         '/gastronomie',  11, '1.1.0'),
       ('aktivitaeten', 'phosphorPersonSimpleHike',  '/aktivitaeten', 12, '1.1.0');

-- 2. labels in both offered languages (the column is NOT NULL CHECK (language IN ('de','en')))
INSERT INTO menu_item_definition_translation (key, language, label)
VALUES ('wlan',         'de', 'WLAN'),                 ('wlan',         'en', 'Wi-Fi'),
       ('anreise',      'de', 'Anreise & Abreise'),    ('anreise',      'en', 'Arrival & departure'),
       ('hausordnung',  'de', 'Hausordnung'),          ('hausordnung',  'en', 'House rules'),
       ('muell',        'de', 'Müll & Recycling'),     ('muell',        'en', 'Waste & recycling'),
       ('aerztliches',  'de', 'Ärztliche Versorgung'), ('aerztliches',  'en', 'Medical care'),
       ('parken',       'de', 'Parken'),               ('parken',       'en', 'Parking'),
       ('gastronomie',  'de', 'Essen & Trinken'),      ('gastronomie',  'en', 'Food & drink'),
       ('aktivitaeten', 'de', 'Aktivitäten'),          ('aktivitaeten', 'en', 'Things to do');

-- Property-scope opt-out (room_id IS NULL).
INSERT INTO menu_item_config (menu_item_key, room_id, enabled)
VALUES ('wlan',         NULL, false),
       ('anreise',      NULL, false),
       ('hausordnung',  NULL, false),
       ('muell',        NULL, false),
       ('aerztliches',  NULL, false),
       ('parken',       NULL, false),
       ('gastronomie',  NULL, false),
       ('aktivitaeten', NULL, false);

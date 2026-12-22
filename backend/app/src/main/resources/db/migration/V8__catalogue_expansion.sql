-- The wlan section. It starts disabled at property scope because a missing
-- config row means "enabled" and a release must not change running guest screens.

INSERT INTO menu_item_definition (key, default_icon, route, default_sort_index, introduced_release)
VALUES ('wlan', 'phosphorWifiHigh', '/wlan', 5, '1.1.0');

-- labels in both offered languages (the column is NOT NULL CHECK (language IN ('de','en')))
INSERT INTO menu_item_definition_translation (key, language, label)
VALUES ('wlan', 'de', 'WLAN'),
       ('wlan', 'en', 'Wi-Fi');

-- Property-scope opt-out (room_id IS NULL).
INSERT INTO menu_item_config (menu_item_key, room_id, enabled)
VALUES ('wlan', NULL, false);

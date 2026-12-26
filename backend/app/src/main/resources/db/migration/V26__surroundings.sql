-- The module umgebung is called surroundings, like the others in English. What the manager
-- set up and what the box has loaded stays.

-- The key is referenced without ON UPDATE CASCADE: add the new entry, move what points to
-- the old one, then delete that.
INSERT INTO menu_item_definition (key, default_icon, route, default_sort_index, introduced_release)
SELECT 'surroundings', default_icon, '/surroundings', default_sort_index, introduced_release
FROM menu_item_definition WHERE key = 'umgebung';

INSERT INTO menu_item_definition_translation (key, language, label)
SELECT 'surroundings', language, label FROM menu_item_definition_translation WHERE key = 'umgebung';

UPDATE menu_item_config SET menu_item_key = 'surroundings' WHERE menu_item_key = 'umgebung';
UPDATE action_card_config SET module_key = 'surroundings' WHERE module_key = 'umgebung';
UPDATE widget_config SET module_key = 'surroundings' WHERE module_key = 'umgebung';
UPDATE guest_widget_settings SET module_key = 'surroundings' WHERE module_key = 'umgebung';

INSERT INTO module_content (menu_item_key, schema_version, content)
SELECT 'surroundings', schema_version, content FROM module_content WHERE menu_item_key = 'umgebung';
UPDATE module_image SET menu_item_key = 'surroundings' WHERE menu_item_key = 'umgebung';
DELETE FROM module_content WHERE menu_item_key = 'umgebung';

DELETE FROM menu_item_definition WHERE key = 'umgebung';

-- So that the log still names the module in its older entries.
UPDATE audit_entry SET entity_id = 'surroundings' WHERE entity = 'module-content' AND entity_id = 'umgebung';

ALTER TABLE umgebung_part RENAME TO surroundings_part;
ALTER TABLE surroundings_part RENAME CONSTRAINT umgebung_part_pkey TO surroundings_part_pkey;
ALTER TABLE surroundings_part RENAME CONSTRAINT umgebung_part_part_check TO surroundings_part_part_check;
ALTER TABLE surroundings_part RENAME CONSTRAINT umgebung_part_status_check TO surroundings_part_status_check;
ALTER TABLE umgebung_tile RENAME TO surroundings_tile;
ALTER TABLE surroundings_tile RENAME CONSTRAINT umgebung_tile_pkey TO surroundings_tile_pkey;
ALTER TABLE umgebung_place RENAME TO surroundings_place;
ALTER TABLE surroundings_place RENAME CONSTRAINT umgebung_place_pkey TO surroundings_place_pkey;

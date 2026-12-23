-- Cards come from the modules: a row only names one, icon and texts are the
-- module's. Of the cards written by hand, the first one leading to wlan in each
-- scope becomes the module's; nothing says what the others were meant to be.
DROP TABLE action_card_config_translation;

DELETE FROM action_card_config WHERE target_menu_item_key <> 'wlan';
DELETE FROM action_card_config later
 USING action_card_config earlier
 WHERE later.room_id IS NOT DISTINCT FROM earlier.room_id
   AND later.sort_index > earlier.sort_index;

ALTER TABLE action_card_config DROP COLUMN icon;
ALTER TABLE action_card_config RENAME COLUMN target_menu_item_key TO module_key;
ALTER TABLE action_card_config ADD COLUMN card_key text;
UPDATE action_card_config SET card_key = 'guest-wifi', sort_index = 0;
ALTER TABLE action_card_config ALTER COLUMN card_key SET NOT NULL;
ALTER TABLE action_card_config
    ADD CONSTRAINT uq_action_card_scope_card UNIQUE NULLS NOT DISTINCT (room_id, module_key, card_key);

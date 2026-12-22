-- 'home' is mandatory: reset enablement and order overrides to "inherit".
-- Icon and label overrides stay.
UPDATE menu_item_config SET enabled = NULL, sort_index = NULL
 WHERE menu_item_key = 'home';

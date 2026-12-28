-- One content document per module; the key names the module and its menu entry.
-- No seed rows: a release must not put content on a property's screens.
CREATE TABLE module_content (
    menu_item_key   text    PRIMARY KEY REFERENCES menu_item_definition (key) ON DELETE CASCADE,
    schema_version  integer NOT NULL,
    content         jsonb   NOT NULL CHECK (jsonb_typeof(content) = 'object')
);

-- The images each module's content names, written together with it: they cannot be deleted.
CREATE TABLE module_image (
    menu_item_key text   NOT NULL REFERENCES module_content (menu_item_key) ON DELETE CASCADE,
    asset_id      bigint NOT NULL REFERENCES asset (id) ON DELETE RESTRICT,
    PRIMARY KEY (menu_item_key, asset_id)
);
CREATE INDEX idx_module_image_asset ON module_image (asset_id);

ALTER TABLE asset DROP CONSTRAINT asset_kind_check;
ALTER TABLE asset ADD CONSTRAINT asset_kind_check CHECK (kind IN ('LOGO', 'ARTWORK', 'PLACE'));

-- The images each module's content names, written together with it: they cannot be deleted.
CREATE TABLE module_image (
    menu_item_key text   NOT NULL REFERENCES module_content (menu_item_key) ON DELETE CASCADE,
    asset_id      bigint NOT NULL REFERENCES asset (id) ON DELETE RESTRICT,
    PRIMARY KEY (menu_item_key, asset_id)
);
CREATE INDEX idx_module_image_asset ON module_image (asset_id);

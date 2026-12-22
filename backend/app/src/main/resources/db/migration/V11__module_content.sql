-- One content document per module; the key names the module and its menu entry.
-- No seed rows: a release must not put content on a running property's screens.
CREATE TABLE module_content (
    menu_item_key   text    PRIMARY KEY REFERENCES menu_item_definition (key) ON DELETE CASCADE,
    schema_version  integer NOT NULL,
    content         jsonb   NOT NULL CHECK (jsonb_typeof(content) = 'object')
);

DROP TABLE info_module_row_translation;
DROP TABLE info_module_row;

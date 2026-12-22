-- Content of the `info` module. Each module type has a fixed shape and its own
-- table. Property-scoped, no per-room override. No seed rows: a release must
-- not put content on a running property's screens.
CREATE TABLE info_module_row (
    id             bigserial PRIMARY KEY,
    menu_item_key  text    NOT NULL REFERENCES menu_item_definition (key) ON DELETE CASCADE,
    sort_index     integer NOT NULL,
    CONSTRAINT uq_info_module_row_order UNIQUE (menu_item_key, sort_index)
);

CREATE TABLE info_module_row_translation (
    row_id    bigint NOT NULL REFERENCES info_module_row (id) ON DELETE CASCADE,
    language  text   NOT NULL CHECK (language IN ('de', 'en')),
    label     text   NOT NULL,  -- raw template
    value     text   NOT NULL,  -- raw template
    PRIMARY KEY (row_id, language)
);

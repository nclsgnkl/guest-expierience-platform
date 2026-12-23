-- The widgets chosen for the home screen: room_id NULL is the property's set, a
-- room with rows of its own replaces it. What there is to choose is the modules'.
CREATE TABLE widget_config (
    id          bigserial PRIMARY KEY,
    room_id     bigint  NULL REFERENCES room (id) ON DELETE CASCADE,
    sort_index  integer NOT NULL CHECK (sort_index >= 0),
    module_key  text    NOT NULL REFERENCES menu_item_definition (key),
    widget_key  text    NOT NULL,
    CONSTRAINT uq_widget_scope_sort UNIQUE NULLS NOT DISTINCT (room_id, sort_index),
    CONSTRAINT uq_widget_scope_widget UNIQUE NULLS NOT DISTINCT (room_id, module_key, widget_key)
);

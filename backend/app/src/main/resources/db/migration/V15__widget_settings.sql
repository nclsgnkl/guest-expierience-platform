-- Values of a widget's fields as JSON, {"<field>": ["<value>", ...]}. What there is to
-- set is the module's; a value it no longer offers stays and does not count.

-- the manager's start values
ALTER TABLE widget_config ADD COLUMN settings text NOT NULL DEFAULT '{}';

-- what guests set, for their stay
CREATE TABLE guest_widget_settings (
    id          bigserial PRIMARY KEY,
    stay_id     bigint NOT NULL REFERENCES stay (id) ON DELETE CASCADE,
    module_key  text   NOT NULL REFERENCES menu_item_definition (key),
    widget_key  text   NOT NULL,
    settings    text   NOT NULL,
    CONSTRAINT uq_guest_widget_settings UNIQUE (stay_id, module_key, widget_key)
);

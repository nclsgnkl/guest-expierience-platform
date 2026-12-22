-- Platform metadata behind GET /api/system/info (`name` is the product name,
-- not the property's).

CREATE TABLE instance_info (
    id          smallint PRIMARY KEY CHECK (id = 1),  -- single row
    name        text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO instance_info (id, name) VALUES (1, 'Guest Experience Platform');

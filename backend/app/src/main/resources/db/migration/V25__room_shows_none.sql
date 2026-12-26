-- A room that shows no cards or no widgets at all, whatever the property has. Having none of its own
-- keeps meaning that it shows the property's.
CREATE TABLE room_shows_none (
    id      bigserial PRIMARY KEY,
    room_id bigint NOT NULL REFERENCES room (id) ON DELETE CASCADE,
    kind    text   NOT NULL CHECK (kind IN ('card', 'widget')),
    CONSTRAINT uq_room_shows_none UNIQUE (room_id, kind)
);

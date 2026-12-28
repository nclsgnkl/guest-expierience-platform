-- Append-only audit trail. Deliberately no column for a value, so door codes,
-- WiFi passwords or hashes can never end up here.
CREATE TABLE audit_entry (
    id          bigserial   PRIMARY KEY,
    occurred_at timestamptz NOT NULL,
    actor       text,
    address     text        NOT NULL,
    via_proxy   boolean     NOT NULL,
    action      text        NOT NULL,
    entity      text        NOT NULL,
    entity_id   text,
    field       text
);
CREATE INDEX audit_entry_occurred ON audit_entry(occurred_at DESC, id DESC);

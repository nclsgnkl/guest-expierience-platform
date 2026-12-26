-- How a person finds an uploaded image again. Images from before have no name and no date; their thumbnail
-- is made when somebody first looks at it.
ALTER TABLE asset
    ADD COLUMN name        text        NOT NULL DEFAULT '',
    ADD COLUMN uploaded_at timestamptz NULL,
    ADD COLUMN thumbnail   bytea       NULL;

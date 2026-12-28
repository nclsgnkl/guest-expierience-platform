-- The forecast of the weather module's station, one row. It is a copy of public
-- data and can be loaded again.
CREATE TABLE weather_forecast (
    id         smallint PRIMARY KEY CHECK (id = 1),
    station    text NOT NULL,
    etag       text,
    issued_at  timestamptz,           -- NULL: nothing loaded yet
    checked_at timestamptz NOT NULL,  -- when the source was last asked, in vain or not
    error      text,                  -- of the last time; NULL: it went well
    hours      jsonb NOT NULL         -- one object per hour, empty: nothing loaded yet
);

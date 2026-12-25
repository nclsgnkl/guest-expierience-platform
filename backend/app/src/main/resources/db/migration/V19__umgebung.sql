-- The map and the places around the property (module umgebung). Everything here is
-- a copy of public data and can be loaded again.

-- What the box loads in the background, one row for each part that was ever tried.
-- A row still 'running' without a run was cut off with the process.
CREATE TABLE umgebung_part (
    part       text PRIMARY KEY CHECK (part IN ('map', 'places')),
    status     text NOT NULL CHECK (status IN ('running', 'finished', 'failed')),
    error      text,                  -- of the last run; NULL: it went well
    started_at timestamptz NOT NULL,  -- the last run
    ended_at   timestamptz,
    area       text,                  -- what is stored; all three NULL: nothing yet
    source     text,
    loaded_at  timestamptz,
    tried      text NOT NULL,         -- the area of the last run
    attempts   integer NOT NULL,      -- runs for it since the last one that went well
    asked_at   timestamptz            -- when a manager last asked for a run
);

-- Vector tiles as the source packs them (gzip).
CREATE TABLE umgebung_tile (
    z    smallint NOT NULL,
    x    integer  NOT NULL,
    y    integer  NOT NULL,
    data bytea    NOT NULL,
    PRIMARY KEY (z, x, y)
);
-- packed already: do not try again
ALTER TABLE umgebung_tile ALTER COLUMN data SET STORAGE EXTERNAL;

CREATE TABLE umgebung_place (
    id       text PRIMARY KEY,        -- node|way|relation/id, as in OpenStreetMap
    name     text NOT NULL,
    search   text NOT NULL,           -- the name as the search compares it
    category text NOT NULL,           -- a key of PlaceCategory
    lat      double precision NOT NULL,
    lon      double precision NOT NULL,
    address  text,
    phone    text,
    hours    jsonb,                   -- NULL: unknown or not understood; else Monday to Sunday,
                                      -- each a list of "09:00-18:00", empty: closed
    gone     boolean NOT NULL,        -- the loaded data lack it; kept for the manager's settings
    same_as  text                     -- this place again, as the row with that id: only that one is shown
);

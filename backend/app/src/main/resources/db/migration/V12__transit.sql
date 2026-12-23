-- The departures section. It starts disabled at property scope because a missing
-- config row means "enabled" and a release must not change running guest screens.

INSERT INTO menu_item_definition (key, default_icon, route, default_sort_index, introduced_release)
VALUES ('transit', 'phosphorBus', '/transit', 6, '1.1.0');

-- labels in both offered languages (the column is NOT NULL CHECK (language IN ('de','en')))
INSERT INTO menu_item_definition_translation (key, language, label)
VALUES ('transit', 'de', 'Abfahrten'),
       ('transit', 'en', 'Departures');

-- Property-scope opt-out (room_id IS NULL).
INSERT INTO menu_item_config (menu_item_key, room_id, enabled)
VALUES ('transit', NULL, false);

-- The timetable of the transit module. Everything here is a copy of the public
-- GTFS feed and can be reloaded. No foreign keys: a messy feed must still load.

-- The state of the loading, one row.
CREATE TABLE transit_feed (
    id                 smallint PRIMARY KEY CHECK (id = 1),
    etag               text,
    last_modified      text,
    index_built_at     timestamptz,  -- the build the stop search knows; NULL: none yet
    checked_at         timestamptz,
    error              text,
    applied_stops      text,         -- keys of the stops the loaded build was filtered for, found or not
    stop_missing       boolean NOT NULL,  -- it knows none of them
    timetable_stops    text,         -- keys of the stops the trips below were filtered for
    timetable_built_at timestamptz,
    time_zone          text,
    revision           text          -- changes whenever the trips do
);

-- Every stop of the feed, for the stop search. Replaced with each build, while
-- the tables below stay when a build no longer knows any configured stop.
CREATE TABLE transit_stop_index (
    stop_id text PRIMARY KEY,
    name    text NOT NULL,
    search  text NOT NULL,           -- the name as the search compares it
    lat     double precision,
    lon     double precision,
    station boolean NOT NULL,
    parent  text NOT NULL
);

-- The imported trips, keyed like GTFS. Today only those calling at one of the
-- configured stops.
CREATE TABLE transit_stop (
    stop_id  text PRIMARY KEY,
    name     text NOT NULL,
    platform text NOT NULL,
    lat      double precision,
    lon      double precision,
    parent   text NOT NULL
);

CREATE TABLE transit_route (
    route_id text PRIMARY KEY,
    line     text NOT NULL,
    mode     text NOT NULL
);

CREATE TABLE transit_service (
    service_id text PRIMARY KEY,
    weekdays   smallint NOT NULL,    -- bit 0 is Monday
    start_date date,                 -- NULL: runs on its added dates only
    end_date   date
);

CREATE TABLE transit_service_date (
    service_id text    NOT NULL,
    date       date    NOT NULL,
    added      boolean NOT NULL,     -- false: does not run that day
    PRIMARY KEY (service_id, date)
);

CREATE TABLE transit_trip (
    trip_id    text PRIMARY KEY,
    route_id   text NOT NULL,
    service_id text NOT NULL
);

-- Seconds into the service day, past 24 hours for the night after.
CREATE TABLE transit_stop_time (
    trip_id       text    NOT NULL,
    stop_sequence integer NOT NULL,
    stop_id       text    NOT NULL,
    arrival       integer,
    departure     integer,
    pickup        boolean NOT NULL,
    PRIMARY KEY (trip_id, stop_sequence)
);
CREATE INDEX transit_stop_time_stop ON transit_stop_time (stop_id);

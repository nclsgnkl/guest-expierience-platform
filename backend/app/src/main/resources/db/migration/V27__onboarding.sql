-- How far the manager app's guided setup has got. The keys in steps are the app's own.
CREATE TABLE onboarding (
    id     smallint PRIMARY KEY CHECK (id = 1),  -- single row
    state  text  NOT NULL CHECK (state IN ('new', 'started', 'finished')),
    steps  jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(steps) = 'object')
);

-- A box that was set up before this existed counts as finished.
INSERT INTO onboarding (id, state)
SELECT 1, CASE
    WHEN EXISTS (SELECT 1 FROM property WHERE name = 'Meine Unterkunft')
        AND NOT EXISTS (SELECT 1 FROM stay)
        AND NOT EXISTS (SELECT 1 FROM device)
    THEN 'new' ELSE 'finished' END;

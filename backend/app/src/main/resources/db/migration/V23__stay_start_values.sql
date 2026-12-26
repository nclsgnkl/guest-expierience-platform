-- What the manager sets for a stay is a start value; what the guest chooses goes before it. Both shared
-- one column until now. The stored values count as the guest's: a choice must not get lost.
ALTER TABLE stay RENAME COLUMN language TO guest_language;
ALTER TABLE stay RENAME COLUMN appearance TO guest_appearance;
ALTER TABLE stay
    ADD COLUMN start_language   text NULL CHECK (start_language   IN ('de', 'en')),
    ADD COLUMN start_appearance text NULL CHECK (start_appearance IN ('light', 'dark', 'system'));

-- Local times that new stays start with in the manager app; stored stays keep theirs.
ALTER TABLE property
    ADD COLUMN default_check_in_time  time NOT NULL DEFAULT '15:00',
    ADD COLUMN default_check_out_time time NOT NULL DEFAULT '11:00';

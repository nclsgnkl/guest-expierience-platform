-- Tells a kiosk one stay from another. Random, because the id counts the stays.
ALTER TABLE stay ADD COLUMN guest_key uuid NOT NULL DEFAULT gen_random_uuid();

-- For FactoryResetAtStartTest: a used box with a requested reset, but nothing in the fresh schema.
-- The password is that of ManagerFixtures.
DO $$ BEGIN
    IF current_schema() = 'public' THEN
        UPDATE property SET name = 'Altes Haus';
        INSERT INTO manager_user (id, username, password_hash, created_at, updated_at)
            VALUES (7, 'host', 'pbkdf2-sha256$1000$ZmFjdG9yeS1yZXNldC0wMQ==$KXkvoL4XKlvlhw8u7AeB+K3Da4l+Bj5ai338REc40iE=', now(), now());
        INSERT INTO factory_reset (id, state, user_id, address, requested_at)
            VALUES (1, 'requested', 7, '192.168.1.7', now());
    END IF;
END $$;

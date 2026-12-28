-- For FactoryResetAtStartTest: a used box with a requested reset, but nothing in the fresh schema.
-- The password is that of ManagerFixtures.
DO $$ BEGIN
    IF current_schema() = 'public' THEN
        UPDATE property SET name = 'Altes Haus';
        INSERT INTO manager_user (id, username, password_hash, created_at, updated_at)
            VALUES (7, 'host', 'pbkdf2-sha256$1000$ZmFjdG9yeS1yZXNldC0wMQ==$KXkvoL4XKlvlhw8u7AeB+K3Da4l+Bj5ai338REc40iE=', now(), now());
        INSERT INTO factory_reset (id, state, user_id, address, requested_at)
            VALUES (1, 'requested', 7, '192.168.1.7', now());
        -- An update on offer and requested by hand, as in the updater's fixtures.
        UPDATE update_channel SET auto_update_enabled = false, apply_at = '06:30',
            available_version = '1.0.1', available_artifact_ref = 'ghcr.io/example/gxp-backend:1.0.1',
            available_sha256 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
            available_published_at = '2026-09-01T10:00:00Z',
            available_manifest = decode('ewogICJzY2hlbWFWZXJzaW9uIjogMSwKICAiY2hhbm5lbCI6ICJzdGFibGUiLAogICJ2ZXJzaW9uIjogIjEuMC4xIiwKICAiYXJ0aWZhY3RSZWYiOiAiZ2hjci5pby9leGFtcGxlL2d4cC1iYWNrZW5kOjEuMC4xIiwKICAic2hhMjU2IjogIjAxMjM0NTY3ODlhYmNkZWYwMTIzNDU2Nzg5YWJjZGVmMDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWYiLAogICJwdWJsaXNoZWRBdCI6ICIyMDI2LTA5LTAxVDEwOjAwOjAwWiIKfQo=', 'base64'),
            available_signature = decode('/7KTPDwgzU7Uj1bMMIVgz0oh2ioc/0q1Iktrt6I7zIm/jkUTLfgI492NJjK5N3hhULoQ9TXDa1NTeWxFa5YIBw==', 'base64'),
            manual_requested_version = '1.0.1', manual_requested_at = '2026-09-01T10:00:00Z';
    END IF;
END $$;

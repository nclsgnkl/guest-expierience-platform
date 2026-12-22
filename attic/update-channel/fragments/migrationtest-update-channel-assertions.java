Target file: backend/app/src/test/java/de/gxp/system/MigrationTest.java
Original location: inside flywayHeadIsV12InfoModuleContent() (the trusted-keys
column assertion, removed from the body) and a whole separate test method
(removed outright), both immediately below it.

--- the trusted-keys assertion, cut from flywayHeadIsV12InfoModuleContent() ---

        Number trustedKeyColumns = (Number) entityManager
                .createNativeQuery("SELECT count(*) FROM information_schema.columns"
                        + " WHERE table_name = 'update_channel'"
                        + " AND column_name IN ('trusted_keys', 'trusted_keys_version')")
                .getSingleResult();
        assertEquals(2L, trustedKeyColumns.longValue(), "V9 adds the rotated trust set pair");

--- the whole removed test method ---

    @Test
    void updateChannelHoldsTheOneSeededRowWithItsDefaults() {
        // update-channel (REQ-709, D8): auto on, 04:00, never checked, nothing available
        Object[] row = (Object[]) entityManager
                .createNativeQuery("SELECT id, auto_update_enabled, apply_at::text, last_check_outcome,"
                        + " available_version, available_manifest FROM update_channel")
                .getSingleResult();
        assertEquals(1, ((Number) row[0]).intValue());
        assertEquals(Boolean.TRUE, row[1]);
        assertEquals("04:00:00", row[2]);
        assertEquals("never-checked", row[3]);
        assertEquals(null, row[4]);
        assertEquals(null, row[5]);
    }

To restore: re-add the trusted-keys assertion inside the head-pin test (after
restoring V8/V9 as their next-free version numbers — see Rule 2 — the
"V9 adds the rotated trust set pair" message must name whatever number V9's
restored migration actually gets), and re-add the whole test method as its
own `@Test`.

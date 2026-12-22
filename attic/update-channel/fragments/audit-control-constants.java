Target file: backend/app/src/main/java/de/gxp/audit/control/AuditControl.java
Original location: among the "actions" constants (ACTION_UPDATE_APPLY,
ACTION_UPDATE_CHECK — immediately after ACTION_RECOVERY_CODES_REGENERATE,
before the "// entities" comment) and among the "entities" constants
(ENTITY_UPDATE, ENTITY_UPDATE_SETTINGS — immediately after ENTITY_DEVICE,
before the PROPERTY_SCOPE constant).

ACTION_UPDATE ("update") is UNRELATED to this fragment and was NOT removed —
property, room and stay all write it; it stays in the active file.

Byte-faithful removed text:

    /** update-channel D20: a manual apply-now / check-now (the settings change reuses {@link #ACTION_UPDATE}). */
    public static final String ACTION_UPDATE_APPLY = "update-apply";
    public static final String ACTION_UPDATE_CHECK = "update-check";

    public static final String ENTITY_UPDATE = "update";
    public static final String ENTITY_UPDATE_SETTINGS = "update-settings";

To restore: paste the first two lines (with the javadoc) back after
`ACTION_RECOVERY_CODES_REGENERATE`, and the two entity constants back after
`ENTITY_DEVICE`, before `PROPERTY_SCOPE`. `AuditCoverageTest`'s
`EXPLICIT_ENTRIES` map and `audited.size()` assertion need the reverse of
T-09's edit (see `fragments/pinned-literals.md`).

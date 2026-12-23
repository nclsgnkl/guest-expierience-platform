package de.gxp.modules.transit.entity;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** The state of the timetable loading; there is one row. */
@Entity
@Table(name = "transit_feed")
public class TransitFeed {

    public static final short ID = 1;

    @Id
    public short id = ID;

    public String etag;

    @Column(name = "last_modified")
    public String lastModified;

    /** The build the stop search knows; {@code null} until one is loaded. */
    @Column(name = "index_built_at")
    public Instant indexBuiltAt;

    @Column(name = "checked_at")
    public Instant checkedAt;

    public String error;

    /** The stop the loaded build was filtered for, whether it knew it or not. */
    @Column(name = "applied_stop")
    public String appliedStop;

    /** The loaded build does not know {@link #appliedStop}. */
    @Column(name = "stop_missing")
    public boolean stopMissing;

    /** The stop the stored trips belong to. */
    @Column(name = "timetable_stop")
    public String timetableStop;

    @Column(name = "timetable_built_at")
    public Instant timetableBuiltAt;

    @Column(name = "time_zone")
    public String timeZone;

    /** Changes whenever the stored trips do. */
    public String revision;
}

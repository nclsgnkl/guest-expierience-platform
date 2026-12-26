package de.gxp.modules.surroundings.entity;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** The state of one part of what the box loads, the map or the places. */
@Entity
@Table(name = "surroundings_part")
public class SurroundingsPart {

    @Id
    public String part;

    /** Of the last run: {@code running}, {@code finished} or {@code failed}. */
    @Column(nullable = false)
    public String status;

    /** {@code null} unless the last run failed. */
    public String error;

    @Column(name = "started_at", nullable = false)
    public Instant startedAt;

    /** {@code null} during a run. */
    @Column(name = "ended_at")
    public Instant endedAt;

    /** The area of the stored data; {@code null} until some is stored, like the next two. */
    public String area;

    /** What the stored data was made from: the name of the build, or those of the extracts. */
    public String source;

    @Column(name = "loaded_at")
    public Instant loadedAt;

    /** The area of the last run. */
    @Column(nullable = false)
    public String tried;

    /** Runs for that area since the last one that went well, the last included. */
    @Column(nullable = false)
    public int attempts;

    /** When a manager last asked for a run; {@code null}: never. */
    @Column(name = "asked_at")
    public Instant askedAt;
}

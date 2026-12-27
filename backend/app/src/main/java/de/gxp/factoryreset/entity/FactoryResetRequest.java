package de.gxp.factoryreset.entity;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** The single row, if there is one. The next start works on it in SQL, see {@code FactoryReset}. */
@Entity
@Table(name = "factory_reset")
public class FactoryResetRequest {

    public static final short ID = 1;
    public static final String REQUESTED = "requested";
    public static final String FAILED = "failed";

    @Id
    Short id = ID;

    @Column(nullable = false)
    public String state;

    /** The account that stays. */
    @Column(name = "user_id", nullable = false)
    public Long userId;

    @Column(nullable = false)
    public String address;

    @Column(name = "requested_at", nullable = false)
    public Instant requestedAt;

    @Column(nullable = false)
    public short attempts;
}

package de.gxp.stay.entity;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * A stay. Only {@code BOOKED}/{@code CANCELLED} are stored —
 * "active" is derived from the clock (BOOKED ∧ check-in ≤ now < check-out);
 * with invariant 5 that makes "at most one active per room" hold by
 * construction. The display name is guest data: it must never reach a log
 * (principle 3).
 *
 * <p>The TYPE is {@code public} only because Java has no sub-package
 * visibility and {@code de.gxp.stay.control} names it (spec §4); it still never leaves {@code de.gxp.stay}, which the architecture
 * guards enforce instead of the compiler.
 *
 * <p>Fields are widened per field: {@code StayControl} reads and writes the
 * guest's choice and reads the overlap-conflict evidence, so those are public.
 * The others stay package-private — only {@link StayMapper} and the
 * repository's JPQL touch them.
 */
@Entity
@Table(name = "stay")
public class Stay {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    public Long id;

    @Column(name = "room_id", nullable = false)
    Long roomId;

    @Column(name = "display_name", nullable = false)
    public String displayName;

    @Column(name = "check_in", nullable = false)
    public Instant checkIn;

    @Column(name = "check_out", nullable = false)
    public Instant checkOut;

    /** What the manager lets the stay start with. */
    @Column(name = "start_language")
    String startLanguage;

    @Column(name = "start_appearance")
    String startAppearance;

    /** What the guest chose; goes before the start value and is only written for the guest. */
    @Column(name = "guest_language")
    public String guestLanguage;

    @Column(name = "guest_appearance")
    public String guestAppearance;

    /** What a kiosk recognises the stay by: the id would tell how many there were. */
    @Column(name = "guest_key", nullable = false, updatable = false)
    public UUID guestKey = UUID.randomUUID();

    @Column(nullable = false)
    String status;
}

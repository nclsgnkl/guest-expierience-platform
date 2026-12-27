package de.gxp.onboarding.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** The single row. Read only as an entity: the {@code jsonb} column is written natively by the repository. */
@Entity
@Table(name = "onboarding")
public class Onboarding {

    public static final short ID = 1;

    @Id
    Short id;

    @Column(nullable = false)
    public String state;

    // the type is named so that the dev-mode schema validation does not expect varchar
    @Column(nullable = false, columnDefinition = "jsonb")
    public String steps;
}

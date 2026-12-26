package de.gxp.menu.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** A room that shows no cards, or no widgets, whatever the property has. */
@Entity
@Table(name = "room_shows_none")
public class RoomShowsNone {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    Long id;

    @Column(name = "room_id", nullable = false)
    Long roomId;

    @Column(nullable = false)
    String kind;

    protected RoomShowsNone() {
    }

    public RoomShowsNone(Long roomId, String kind) {
        this.roomId = roomId;
        this.kind = kind;
    }
}

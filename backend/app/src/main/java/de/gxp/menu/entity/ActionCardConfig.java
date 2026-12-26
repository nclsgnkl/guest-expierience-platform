package de.gxp.menu.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * One chosen action card of a scope: {@code roomId} NULL is the property scope; a
 * room with at least one row, or with a {@link RoomShowsNone}, replaces the property's set as a whole. The card
 * itself is the module's; its key is also the section the card leads to.
 */
@Entity
@Table(name = "action_card_config")
public class ActionCardConfig {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    public Long id;

    @Column(name = "room_id")
    Long roomId;

    @Column(name = "sort_index", nullable = false)
    int sortIndex;

    @Column(name = "module_key", nullable = false)
    public String moduleKey;

    @Column(name = "card_key", nullable = false)
    public String cardKey;
}

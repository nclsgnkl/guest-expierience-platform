package de.gxp.menu.entity;

import de.gxp.infrastructure.json.FieldValues;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * One chosen widget of a scope: {@code roomId} NULL is the property scope; a room
 * with at least one row, or with a {@link RoomShowsNone}, replaces the property's set as a whole.
 */
@Entity
@Table(name = "widget_config")
public class WidgetConfig {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    public Long id;

    @Column(name = "room_id")
    Long roomId;

    @Column(name = "sort_index", nullable = false)
    int sortIndex;

    @Column(name = "module_key", nullable = false)
    public String moduleKey;

    @Column(name = "widget_key", nullable = false)
    public String widgetKey;

    /** Start values as {@link FieldValues}, {@code {}} without any. */
    @Column(nullable = false)
    String settings;
}

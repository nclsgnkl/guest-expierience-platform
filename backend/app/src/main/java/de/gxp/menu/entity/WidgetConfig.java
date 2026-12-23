package de.gxp.menu.entity;

import java.util.List;
import java.util.Map;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * One chosen widget of a scope: {@code roomId} NULL is the property scope; a room
 * with at least one row replaces the property's set as a whole.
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

    /** Start values by field, empty without any. */
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    Map<String, List<String>> settings;
}

package de.gxp.stay.entity;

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

/** What the guests of a stay set in one widget: values by field. Never logged. */
@Entity
@Table(name = "guest_widget_settings")
public class GuestWidgetSettings {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    Long id;

    @Column(name = "stay_id", nullable = false)
    public Long stayId;

    @Column(name = "module_key", nullable = false)
    public String moduleKey;

    @Column(name = "widget_key", nullable = false)
    public String widgetKey;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    public Map<String, List<String>> settings;
}

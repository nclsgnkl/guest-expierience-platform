package de.gxp.stay.entity;

import de.gxp.infrastructure.json.FieldValues;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** What the guests of a stay set in one widget, as {@link FieldValues}. Never logged. */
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

    @Column(nullable = false)
    public String settings;
}

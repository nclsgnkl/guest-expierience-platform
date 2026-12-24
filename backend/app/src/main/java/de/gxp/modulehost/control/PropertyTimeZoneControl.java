package de.gxp.modulehost.control;

import java.time.ZoneId;

import de.gxp.modulespi.PropertyTimeZone;
import de.gxp.property.control.PropertyControl;
import jakarta.enterprise.context.ApplicationScoped;

/** Control: the {@link PropertyTimeZone} of the one property. */
@ApplicationScoped
public class PropertyTimeZoneControl implements PropertyTimeZone {

    private final PropertyControl propertyControl;

    PropertyTimeZoneControl(PropertyControl propertyControl) {
        this.propertyControl = propertyControl;
    }

    @Override
    public ZoneId timeZone() {
        return ZoneId.of(propertyControl.guestView().getTimezone());
    }
}

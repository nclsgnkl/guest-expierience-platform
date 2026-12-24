package de.gxp.modulespi;

import java.time.ZoneId;

/** The property's local time, implemented by the host. */
public interface PropertyTimeZone {

    /** The current setting; ask each time, a manager can change it. */
    ZoneId timeZone();
}

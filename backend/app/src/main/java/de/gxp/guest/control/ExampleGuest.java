package de.gxp.guest.control;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;

import de.gxp.api.model.LanguageCode;
import de.gxp.api.model.PropertyDto;
import de.gxp.api.model.StayDto;

/** Whom a preview greets in a vacant room. Made anew for every answer and never stored. */
final class ExampleGuest {

    /** No stored stay has it. */
    private static final long ID = 0;

    private ExampleGuest() {
    }

    /** Came yesterday and leaves the day after tomorrow, at the property's usual times. */
    static StayDto of(PropertyDto property) {
        ZoneId timezone = ZoneId.of(property.getTimezone());
        LocalDate today = LocalDate.now(timezone);
        return new StayDto()
                .id(ID)
                .displayName(property.getMainLanguage() == LanguageCode.DE ? "Familie Beispiel" : "Example family")
                .checkIn(at(today.minusDays(1), property.getDefaultCheckInTime(), timezone))
                .checkOut(at(today.plusDays(2), property.getDefaultCheckOutTime(), timezone));
    }

    static boolean is(StayDto stay) {
        return stay.getId() == ID;
    }

    private static OffsetDateTime at(LocalDate day, String time, ZoneId timezone) {
        return day.atTime(LocalTime.parse(time)).atZone(timezone).toOffsetDateTime();
    }
}

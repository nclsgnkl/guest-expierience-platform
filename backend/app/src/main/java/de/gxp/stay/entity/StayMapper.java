package de.gxp.stay.entity;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;

import de.gxp.api.model.AppearanceMode;
import de.gxp.api.model.GuestPreference;
import de.gxp.api.model.LanguageCode;
import de.gxp.api.model.StayDto;
import de.gxp.api.model.StayStatus;

/**
 * Hand-written mapper (spec §4) — static, no mapping framework. Public only
 * because {@code de.gxp.stay.control} invokes it; it is still a
 * {@code de.gxp.stay} internal.
 */
public final class StayMapper {

    private StayMapper() {
    }

    public static StayDto toDto(Stay stay) {
        return new StayDto()
                .id(stay.id)
                .roomId(stay.roomId)
                .displayName(stay.displayName)
                .checkIn(stay.checkIn.atOffset(ZoneOffset.UTC))
                .checkOut(stay.checkOut.atOffset(ZoneOffset.UTC))
                .language(stay.startLanguage == null ? null : LanguageCode.fromValue(stay.startLanguage))
                .appearance(stay.startAppearance == null ? null : AppearanceMode.fromValue(stay.startAppearance))
                .status(StayStatus.fromValue(stay.status));
    }

    public static void apply(StayDto dto, Stay stay) {
        stay.roomId = dto.getRoomId();
        stay.displayName = dto.getDisplayName();
        stay.checkIn = stored(dto.getCheckIn());
        stay.checkOut = stored(dto.getCheckOut());
        stay.startLanguage = dto.getLanguage() == null ? null : dto.getLanguage().toString();
        stay.startAppearance = dto.getAppearance() == null ? null : dto.getAppearance().toString();
        stay.status = dto.getStatus().toString();
    }

    public static GuestPreference toPreference(Stay stay) {
        return new GuestPreference().language(stay.guestLanguage).appearance(stay.guestAppearance);
    }

    /** As precise as the database, so that the answer to saving equals what is read later. */
    private static Instant stored(OffsetDateTime time) {
        return time.toInstant().truncatedTo(ChronoUnit.MICROS);
    }
}

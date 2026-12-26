package de.gxp.stay.control;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import de.gxp.infrastructure.json.FieldValues;
import de.gxp.api.model.ApiErrorDetail;
import de.gxp.api.model.GuestPreference;
import de.gxp.api.model.StayDto;
import de.gxp.audit.control.AuditControl;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.infrastructure.http.ContentTag;
import de.gxp.property.control.PropertyControl;
import de.gxp.room.control.RoomControl;
import de.gxp.stay.entity.GuestWidgetSettings;
import de.gxp.stay.entity.Stay;
import de.gxp.stay.entity.StayMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;

/**
 * Control — stays. Invariant 5 runs under the
 * per-room row lock ({@link RoomControl#lockForStayWrite}): two concurrent
 * overlapping writes serialize, the second sees the first — race-free at any
 * isolation level. Adjacent stays pass by strict inequalities; CANCELLED
 * never blocks.
 */
@ApplicationScoped
public class StayControl {

    private final StayRepository repository;
    private final RoomControl roomControl;
    private final PropertyControl propertyControl;
    private final AuditControl auditControl;

    StayControl(StayRepository repository, RoomControl roomControl, PropertyControl propertyControl,
            AuditControl auditControl) {
        this.repository = repository;
        this.roomControl = roomControl;
        this.propertyControl = propertyControl;
        this.auditControl = auditControl;
    }

    @Transactional
    public List<StayDto> list(Long roomId) {
        List<Stay> stays = roomId == null ? repository.allOrdered() : repository.byRoom(roomId);
        PropertyControl.Offered offered = propertyControl.offered();
        return stays.stream().map(stay -> toDto(stay, offered)).toList();
    }

    @Transactional
    public StayDto create(StayDto dto) {
        validate(dto);
        roomControl.lockForStayWrite(dto.getRoomId()); // 400 unknown room + serialization
        requireNoOverlap(dto, null);
        Stay stay = new Stay();
        StayMapper.apply(dto, stay);
        repository.persist(stay);
        auditControl.record(AuditControl.ACTION_CREATE, AuditControl.ENTITY_STAY, String.valueOf(stay.id), null);
        return toDto(stay);
    }

    @Transactional
    public StayDto get(Long stayId) {
        return toDto(require(stayId));
    }

    @Transactional
    public StayDto update(Long stayId, StayDto dto, String ifMatch) {
        // the stay before the room: whoever needs both rows takes them in this order
        Stay stay = found(repository.locked(stayId), stayId);
        StayDto before = toDto(stay);
        ContentTag.requireMatch(ifMatch, before);
        validate(dto);
        roomControl.lockForStayWrite(dto.getRoomId());
        requireNoOverlap(dto, stay.id);
        StayMapper.apply(dto, stay);
        StayDto after = toDto(stay);
        auditControl.record(AuditControl.ACTION_UPDATE, AuditControl.ENTITY_STAY, String.valueOf(stay.id),
                AuditControl.changedFields(before, after));
        return after;
    }

    @Transactional
    public void delete(Long stayId) {
        repository.delete(require(stayId));
        auditControl.record(AuditControl.ACTION_DELETE, AuditControl.ENTITY_STAY, String.valueOf(stayId), null);
    }

    /**
     * Guest-read: the room's ACTIVE stay — or {@code null} when
     * vacant. The occupancy
     * derivation lives HERE (with the repository's range query), never
     * re-implemented; not HTTP-mapped, {@code GuestControl} composes it.
     */
    @Transactional
    public StayDto activeStayOf(long roomId) {
        Stay stay = repository.activeOf(roomId, Instant.now());
        return stay == null ? null : toDto(stay);
    }

    /**
     * The guest's preference, the whole record: on the ACTIVE stay, so that a new one
     * starts clean. The values arrive validated against what the property offers.
     *
     * @param stayKey see {@link #lockActive}
     */
    @Transactional
    public void writePreference(long roomId, String stayKey, String language, String appearance) {
        Stay stay = lockActive(roomId, stayKey);
        stay.guestLanguage = language;
        stay.guestAppearance = appearance;
    }

    /** What the guest chose, both fields nullable; the manager's start values are in the {@link StayDto}. */
    @Transactional
    public GuestPreference preferenceOf(long stayId) {
        return StayMapper.toPreference(require(stayId));
    }

    /** The random key the kiosk recognises the stay by and sends with a guest's choice; managers never see it. */
    @Transactional
    public String guestKeyOf(long stayId) {
        return require(stayId).guestKey.toString();
    }

    /** What the guests of a stay set in their widgets, by {@code module/widget}; guest data, never logged. */
    @Transactional
    public Map<String, Map<String, List<String>>> widgetSettingsOf(long stayId) {
        Map<String, Map<String, List<String>>> settings = new TreeMap<>();
        for (GuestWidgetSettings row : repository.widgetSettingsOf(stayId)) {
            settings.put(row.moduleKey + "/" + row.widgetKey, new TreeMap<>(FieldValues.read(row.settings)));
        }
        return settings;
    }

    /**
     * Replaces what is set in one widget for the ACTIVE stay; the values arrive validated.
     *
     * @param stayKey see {@link #lockActive}
     */
    @Transactional
    public void writeWidgetSettings(long roomId, String stayKey, String module, String widget,
            Map<String, List<String>> values) {
        Stay stay = lockActive(roomId, stayKey);
        GuestWidgetSettings row = repository.widgetSettingsOf(stay.id).stream()
                .filter(stored -> stored.moduleKey.equals(module) && stored.widgetKey.equals(widget))
                .findFirst().orElse(null);
        if (row == null) {
            row = new GuestWidgetSettings();
            row.stayId = stay.id;
            row.moduleKey = module;
            row.widgetKey = widget;
            row.settings = FieldValues.write(values);
            repository.persistWidgetSettings(row);
        } else {
            row.settings = FieldValues.write(values); // the same again writes nothing
        }
    }

    /**
     * The room's active stay, for a write by its guest.
     *
     * @param stayKey of the stay the kiosk showed when the guest chose. It only guards:
     *                what the guest before chose must not land in the next stay.
     */
    private Stay lockActive(long roomId, String stayKey) {
        Stay stay = repository.lockActiveOf(roomId, Instant.now());
        if (stay == null) {
            throw ApiErrors.conflict("room-vacant", "The room has no active stay");
        }
        if (!stay.guestKey.toString().equals(stayKey)) {
            throw ApiErrors.conflict("stay-changed", "The room has another stay by now");
        }
        return stay;
    }

    private StayDto toDto(Stay stay) {
        return toDto(stay, propertyControl.offered());
    }

    private static StayDto toDto(Stay stay, PropertyControl.Offered offered) {
        StayDto dto = StayMapper.toDto(stay);
        return dto.language(offered.orNone(dto.getLanguage())).appearance(offered.orNone(dto.getAppearance()));
    }

    private Stay require(Long stayId) {
        return found(repository.findById(stayId), stayId);
    }

    private static Stay found(Stay stay, Long stayId) {
        if (stay == null) {
            throw ApiErrors.notFound("unknown-stay", "No stay " + stayId);
        }
        return stay;
    }

    private void validate(StayDto dto) {
        if (!dto.getCheckIn().toInstant().isBefore(dto.getCheckOut().toInstant())) {
            throw ApiErrors.badField("checkOut", "invalid-stay-range", "checkIn must be before checkOut");
        }
        propertyControl.requireOffered("language", dto.getLanguage(), "appearance", dto.getAppearance());
    }

    private void requireNoOverlap(StayDto dto, Long selfId) {
        if (de.gxp.api.model.StayStatus.CANCELLED.equals(dto.getStatus())) {
            return; // a cancelled stay conflicts with nothing (invariant 5)
        }
        List<Stay> conflicts = repository.overlapping(dto.getRoomId(),
                dto.getCheckIn().toInstant(), dto.getCheckOut().toInstant(), selfId);
        if (!conflicts.isEmpty()) {
            throw ApiErrors.conflict("stay-overlap",
                    "The stay overlaps an existing non-cancelled stay of the room",
                    conflicts.stream().map(conflict -> new ApiErrorDetail(
                            "Overlaps stay '" + conflict.displayName + "' (id " + conflict.id + ", "
                                    + conflict.checkIn + " – " + conflict.checkOut + ")")
                            .reference(String.valueOf(conflict.id))
                            .field(conflict.checkIn.isAfter(dto.getCheckIn().toInstant()) ? "checkOut" : "checkIn"))
                            .toList());
        }
    }
}

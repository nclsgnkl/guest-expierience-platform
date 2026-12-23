package de.gxp.modules.transit.control;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import de.gxp.api.model.TransitLiveDto;
import de.gxp.api.model.TransitModuleContentDto;
import de.gxp.api.model.TransitStopDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.LiveDataModule;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.ModuleContext;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * Control: the {@code transit} module, the next departures at the property's
 * stop. No method here is transactional: the timetable service must not be
 * called inside a database transaction.
 */
@ApplicationScoped
public class TransitModuleControl implements LiveDataModule<TransitModuleContentDto> {

    private static final int MIN_QUERY_LENGTH = 2;

    private final ModuleContentStore store;
    private final TransitousClient client;
    private final DepartureCache cache;

    TransitModuleControl(ModuleContentStore store, TransitousClient client, DepartureCache cache) {
        this.store = store;
        this.client = client;
        this.cache = cache;
    }

    @Override
    public String key() {
        return "transit";
    }

    @Override
    public Class<TransitModuleContentDto> contentClass() {
        return TransitModuleContentDto.class;
    }

    @Override
    public int schemaVersion() {
        return 1;
    }

    @Override
    public Object guestView(TransitModuleContentDto content, ModuleContext context) {
        TransitStopDto stop = content.getStop();
        return stop == null ? null : Map.of("stopName", stop.getName());
    }

    @Override
    public Object liveData(TransitModuleContentDto content) {
        TransitStopDto stop = content.getStop();
        return stop == null ? null : cache.live(stop);
    }

    public TransitModuleContentDto get() {
        return store.read(this).orElseGet(TransitModuleContentDto::new);
    }

    public TransitModuleContentDto replace(TransitModuleContentDto content) {
        if (content.getRegion() != null && content.getRegion().isBlank()) {
            content.setRegion(null);
        }
        requireNoNul("region", content.getRegion());
        if (content.getStop() != null) {
            validate(content.getStop());
        }
        store.write(this, content);
        return content;
    }

    public List<TransitStopDto> search(String query) {
        String text = query.strip();
        if (text.length() < MIN_QUERY_LENGTH) {
            throw ApiErrors.badRequest("validation-failed",
                    "query needs at least " + MIN_QUERY_LENGTH + " characters");
        }
        requireContact();
        String region = get().getRegion();
        try {
            Optional<TransitousClient.Position> near = region == null ? Optional.empty() : client.position(region);
            return client.stops(text, near);
        } catch (TransitUnavailableException e) {
            throw ApiErrors.serviceUnavailable("transit-unavailable", "The timetable service did not answer");
        }
    }

    public TransitLiveDto preview() {
        requireContact();
        TransitStopDto stop = get().getStop();
        if (stop == null) {
            throw ApiErrors.notFound("transit-stop-missing", "No stop is stored yet");
        }
        return cache.live(stop);
    }

    private void requireContact() {
        if (!client.hasContact()) {
            throw ApiErrors.conflict("transit-contact-missing",
                    "Set GXP_TRANSIT_CONTACT before the timetable service can be asked");
        }
    }

    /** The contract bounds lengths and ranges; what it cannot express is checked here. */
    private static void validate(TransitStopDto stop) {
        if (stop.getId().isBlank() || stop.getName().isBlank()) {
            throw ApiErrors.badRequest("validation-failed", "stop.id and stop.name must not be blank");
        }
        requireNoNul("stop.id", stop.getId());
        requireNoNul("stop.name", stop.getName());
        requireNoNul("stop.area", stop.getArea());
        if (stop.getModes() != null) {
            for (String mode : stop.getModes()) {
                if (mode == null) {
                    throw ApiErrors.badRequest("validation-failed", "stop.modes must not contain null");
                }
                requireNoNul("stop.modes", mode);
            }
        }
    }

    /** PostgreSQL's jsonb cannot hold U+0000. */
    private static void requireNoNul(String field, String value) {
        if (value != null && value.indexOf('\0') >= 0) {
            throw ApiErrors.badRequest("invalid-text", field + " must not contain the character U+0000");
        }
    }
}

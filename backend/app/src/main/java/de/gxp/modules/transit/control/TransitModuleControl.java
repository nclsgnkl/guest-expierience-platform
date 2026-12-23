package de.gxp.modules.transit.control;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import de.gxp.api.model.TransitLiveDto;
import de.gxp.api.model.TransitModuleContentDto;
import de.gxp.api.model.TransitStopDto;
import de.gxp.api.model.TransitTimetableStatusDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.LiveDataModule;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.NightlyModule;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * Control: the {@code transit} module, the next departures at the property's
 * stop, from a timetable the box loads itself. No request waits for that load;
 * one waits briefly for realtime.
 */
@ApplicationScoped
public class TransitModuleControl implements LiveDataModule<TransitModuleContentDto>, NightlyModule {

    private static final int MIN_QUERY_LENGTH = 2;
    /** The nightly check was missed when the last one is older than this. */
    private static final Duration CHECK_OVERDUE_AFTER = Duration.ofHours(36);

    private final ModuleContentStore contents;
    private final TimetableStore timetables;
    private final TimetableLoader loader;
    private final RealtimeLoader realtime;
    private final AnswerCache<Departures.Board> answers = new AnswerCache<>();

    TransitModuleControl(ModuleContentStore contents, TimetableStore timetables, TimetableLoader loader,
            RealtimeLoader realtime) {
        this.contents = contents;
        this.timetables = timetables;
        this.loader = loader;
        this.realtime = realtime;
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
    public Object liveData(TransitModuleContentDto content, Map<String, String> filter) {
        TransitStopDto stop = content.getStop();
        return stop == null ? null : departures(stop, DepartureFilter.of(filter));
    }

    @Override
    public void runNightly() {
        if (storedStop() != null && !loader.recentlyFailed()) {
            loader.request(this::storedStop, false);
        }
    }

    public TransitModuleContentDto get() {
        return contents.read(this).orElseGet(TransitModuleContentDto::new);
    }

    public TransitModuleContentDto replace(TransitModuleContentDto content) {
        if (content.getRegion() != null && content.getRegion().isBlank()) {
            content.setRegion(null);
        }
        requireNoNul("region", content.getRegion());
        if (content.getStop() != null) {
            validate(content.getStop());
        }
        contents.write(this, content);
        if (content.getStop() == null) {
            // first: a run that ends in between is then removed as well
            loader.stopChanged(this::storedStop, () -> false);
            timetables.removeTimetable();
        } else {
            String stop = TimetableStore.key(content.getStop());
            loader.stopChanged(this::storedStop, () -> !stop.equals(timetables.state().appliedStop()));
        }
        return content;
    }

    public List<TransitStopDto> search(String query) {
        String text = query.strip();
        if (text.length() < MIN_QUERY_LENGTH) {
            throw ApiErrors.badRequest("validation-failed",
                    "query needs at least " + MIN_QUERY_LENGTH + " characters");
        }
        TimetableStore.State state = timetables.state();
        boolean empty = state.indexBuiltAt() == null;
        if (empty || overdue(state)) {
            loader.request(this::storedStop, false);
        }
        if (empty) {
            throw ApiErrors.serviceUnavailable("transit-timetable-loading",
                    "The timetable is being loaded; search again in a few minutes");
        }
        return GtfsStops.search(timetables, text, get().getRegion()).stream()
                .map(hit -> new TransitStopDto()
                        .name(hit.name())
                        .lat(hit.lat())
                        .lon(hit.lon())
                        .area(hit.distance() == null ? null : distance(hit.distance())))
                .toList();
    }

    public TransitLiveDto preview() {
        TransitStopDto stop = get().getStop();
        if (stop == null) {
            throw ApiErrors.notFound("transit-stop-missing", "No stop is stored yet");
        }
        return departures(stop, DepartureFilter.NONE);
    }

    public TransitTimetableStatusDto status() {
        // before the state: a run that has ended has stored it
        boolean loading = loader.loading();
        TimetableStore.State state = timetables.state();
        TransitStopDto stop = get().getStop();
        Instant builtAt = stop != null && TimetableStore.key(stop).equals(state.timetableStop())
                ? state.timetableBuiltAt()
                : null;
        return new TransitTimetableStatusDto()
                .loading(loading)
                .builtAt(utc(builtAt))
                .validUntil(builtAt == null ? null : utc(builtAt.plus(Departures.MAX_FEED_AGE)))
                .checkedAt(utc(state.checkedAt()))
                .error(state.error());
    }

    /**
     * What is stored, with realtime where there is some, and a load in the
     * background when the timetable is missing or old.
     */
    private TransitLiveDto departures(TransitStopDto stop, DepartureFilter filter) {
        TimetableStore.State state = timetables.state();
        boolean served = TimetableStore.key(stop).equals(state.appliedStop());
        if ((!served || overdue(state)) && !loader.recentlyFailed()) {
            loader.request(this::storedStop, false);
        }
        StopTimetable timetable = timetables.timetable(state, stop);
        Departures.Board board = answers.answer(timetable, realtime.heard(), Instant.now(), () -> {
            Map<Departures.RunId, Departures.Run> runs = realtime.runs(timetable, Instant.now());
            return Departures.board(timetable, runs, Instant.now());
        });
        return Departures.answer(board, filter, Instant.now());
    }

    private TransitStopDto storedStop() {
        return get().getStop();
    }

    private static boolean overdue(TimetableStore.State state) {
        return state.checkedAt() == null || state.checkedAt().isBefore(Instant.now().minus(CHECK_OVERDUE_AFTER));
    }

    private static String distance(int metres) {
        return metres < 1000 ? metres + " m" : String.format(Locale.GERMANY, "%.1f km", metres / 1000.0);
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant == null ? null : instant.truncatedTo(ChronoUnit.MILLIS).atOffset(ZoneOffset.UTC);
    }

    /** The contract bounds lengths and ranges; what it cannot express is checked here. */
    private static void validate(TransitStopDto stop) {
        if (stop.getName().isBlank()) {
            throw ApiErrors.badRequest("validation-failed", "stop.name must not be blank");
        }
        requireNoNul("stop.name", stop.getName());
        requireNoNul("stop.area", stop.getArea());
    }

    /** PostgreSQL's jsonb cannot hold U+0000. */
    private static void requireNoNul(String field, String value) {
        if (value != null && value.indexOf('\0') >= 0) {
            throw ApiErrors.badRequest("invalid-text", field + " must not contain the character U+0000");
        }
    }
}

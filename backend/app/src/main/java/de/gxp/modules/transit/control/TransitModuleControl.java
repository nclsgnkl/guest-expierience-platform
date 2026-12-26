package de.gxp.modules.transit.control;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import de.gxp.api.model.TransitLiveDto;
import de.gxp.api.model.TransitModuleContentDto;
import de.gxp.api.model.TransitStopDto;
import de.gxp.api.model.TransitTimetableStatusDto;
import de.gxp.api.model.TransitWidgetDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.HomeWidget;
import de.gxp.modulespi.LiveDataModule;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.NightlyModule;
import de.gxp.modulespi.OfferedPlace;
import de.gxp.modulespi.OfferedRoute;
import de.gxp.modulespi.PlacesModule;
import de.gxp.modulespi.RoomPlaces;
import de.gxp.modulespi.WidgetField;
import de.gxp.modulespi.WidgetModule;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * Control: the {@code transit} module, the next departures at the property's
 * stops, from a timetable the box loads itself. No request waits for that load;
 * one waits briefly for realtime.
 */
@ApplicationScoped
public class TransitModuleControl implements LiveDataModule<TransitModuleContentDto>,
        WidgetModule<TransitModuleContentDto>, PlacesModule<TransitModuleContentDto>, NightlyModule {

    private static final String STOP_FIELD = "stop";
    private static final String LINES_FIELD = "lines";
    private static final int MIN_QUERY_LENGTH = 2;
    /** The nightly check was missed when the last one is older than this. */
    private static final Duration CHECK_OVERDUE_AFTER = Duration.ofHours(36);

    private final ModuleContentStore contents;
    private final TimetableStore timetables;
    private final TimetableLoader loader;
    private final RealtimeLoader realtime;
    private final OfferedStops offered;
    private final AnswerCache<Departures.Board> answers = new AnswerCache<>();
    /** Without realtime, for the widget. */
    private final AnswerCache<Departures.Board> planned = new AnswerCache<>();

    TransitModuleControl(ModuleContentStore contents, TimetableStore timetables, TimetableLoader loader,
            RealtimeLoader realtime, OfferedStops offered) {
        this.contents = contents;
        this.timetables = timetables;
        this.loader = loader;
        this.realtime = realtime;
        this.offered = offered;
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
        List<TransitStopDto> stops = stops(content);
        return stops.isEmpty() ? null : Map.of("stops", stops.stream()
                .map(stop -> Map.of("key", TimetableStore.key(stop), "name", stop.getName()))
                .toList());
    }

    @Override
    public Object liveData(TransitModuleContentDto content, Map<String, String> filter, RoomPlaces places) {
        List<TransitStopDto> stops = stops(content);
        return stops.isEmpty() ? null : departures(stops, DepartureFilter.of(filter, keys(stops)));
    }

    @Override
    public List<HomeWidget> widgets() {
        return List.of(new HomeWidget("departures", Map.of("de", "Abfahrten", "en", "Departures"), true));
    }

    /**
     * The stop is a field even when only one is stored: a line chosen for a stop
     * that is gone must not count for the one that is left.
     */
    @Override
    public List<WidgetField> widgetFields(TransitModuleContentDto content, String widget) {
        List<TransitStopDto> stops = stops(content);
        if (stops.isEmpty()) {
            return null;
        }
        Departures.Board board = planned(timetables.timetable(timetables.state(), stops));
        boolean known = keys(stops).stream().anyMatch(key -> !Departures.lacksData(board, List.of(key)));
        return List.of(
                new WidgetField(STOP_FIELD, WidgetField.Kind.SINGLE, Map.of("de", "Haltestelle", "en", "Stop"), null,
                        null, stops.stream()
                                .map(stop -> WidgetField.Choice.named(TimetableStore.key(stop), stop.getName(), null))
                                .toList()),
                new WidgetField(LINES_FIELD, WidgetField.Kind.MULTIPLE, Map.of("de", "Linien", "en", "Lines"),
                        Map.of("de", "Keine gewählt: alle", "en", "None selected: all"), STOP_FIELD,
                        !known ? null : Departures.stopsByLine(board, keys(stops)).entrySet().stream()
                                .map(line -> WidgetField.Choice.named(line.getKey(), line.getKey(), line.getValue()))
                                .toList()));
    }

    /** By the timetable only: a home screen is always open somewhere and would keep fetching realtime. */
    @Override
    public Object widgetData(TransitModuleContentDto content, String widget, Map<String, List<String>> values) {
        List<TransitStopDto> stops = stops(content);
        if (stops.isEmpty()) {
            return null;
        }
        List<String> chosen = values.getOrDefault(STOP_FIELD, List.of());
        TransitStopDto stop = stops.stream()
                .filter(stored -> chosen.contains(TimetableStore.key(stored)))
                .findFirst().orElse(stops.getFirst());
        Loaded loaded = loaded(stops);
        TransitWidgetDto answer = Departures.widget(planned(loaded.timetable()), stop,
                Set.copyOf(values.getOrDefault(LINES_FIELD, List.of())), Instant.now());
        return answer.loading(loaded.loading() && answer.getDepartures() == null);
    }

    @Override
    public List<OfferedPlace> places(TransitModuleContentDto content) {
        return offered.places(stops(content));
    }

    @Override
    public OfferedRoute route(TransitModuleContentDto content, String placeId, String name) {
        return offered.route(stops(content), placeId, name);
    }

    @Override
    public void runNightly() {
        if (!storedStops().isEmpty() && !loader.recentlyFailed(Instant.now())) {
            loader.request(this::storedStops, false);
        }
    }

    public TransitModuleContentDto get() {
        return contents.read(this).orElseGet(TransitModuleContentDto::new);
    }

    public TransitModuleContentDto replace(TransitModuleContentDto content, String ifMatch) {
        if (content.getRegion() != null && content.getRegion().isBlank()) {
            content.setRegion(null);
        }
        requireNoNul("region", content.getRegion());
        List<TransitStopDto> stops = stops(content);
        validate(stops);
        content.setStops(stops);
        contents.write(this, content, ifMatch);
        if (stops.isEmpty()) {
            // first: a run that ends in between is then removed as well
            loader.stopsChanged(this::storedStops, () -> false);
            timetables.removeTimetable();
        } else {
            loader.stopsChanged(this::storedStops, () -> !timetables.state().filteredFor(stops));
        }
        return content;
    }

    /** @param region prefers what is near it, {@code null} for the stored one */
    public List<TransitStopDto> search(String query, String region) {
        String text = query.strip();
        if (text.length() < MIN_QUERY_LENGTH) {
            throw ApiErrors.badRequest("validation-failed",
                    "query needs at least " + MIN_QUERY_LENGTH + " characters");
        }
        TimetableStore.State state = timetables.state();
        boolean empty = state.indexBuiltAt() == null;
        if (empty || overdue(state)) {
            loader.request(this::storedStops, false);
        }
        if (empty) {
            throw ApiErrors.serviceUnavailable("transit-timetable-loading",
                    "The timetable is being loaded; search again in a few minutes");
        }
        return GtfsStops.search(timetables, text, region == null ? get().getRegion() : region).stream()
                .map(hit -> new TransitStopDto()
                        .name(hit.name())
                        .lat(hit.lat())
                        .lon(hit.lon())
                        .area(hit.distance() == null ? null : distance(hit.distance())))
                .toList();
    }

    public TransitLiveDto preview() {
        List<TransitStopDto> stops = stops(get());
        if (stops.isEmpty()) {
            throw ApiErrors.notFound("transit-stop-missing", "No stop is stored yet");
        }
        return departures(stops, DepartureFilter.all(keys(stops)));
    }

    public TransitTimetableStatusDto status() {
        // before the state: a run that has ended has stored it
        boolean loading = loader.loading();
        TimetableStore.State state = timetables.state();
        List<TransitStopDto> stops = stops(get());
        StopTimetable timetable = timetables.timetable(state, stops);
        List<String> without = stops.stream()
                .filter(stop -> timetable == null || !timetable.serves(TimetableStore.key(stop)))
                .map(TransitStopDto::getName)
                .toList();
        Instant builtAt = without.size() < stops.size() ? state.timetableBuiltAt() : null;
        return new TransitTimetableStatusDto()
                .loading(loading)
                .builtAt(utc(builtAt))
                .validUntil(builtAt == null ? null : utc(builtAt.plus(Departures.MAX_FEED_AGE)))
                .checkedAt(utc(state.checkedAt()))
                .error(state.error())
                .stopsWithoutData(new ArrayList<>(without));
    }

    /** @param timetable {@code null} when there is none */
    private record Loaded(StopTimetable timetable, boolean loading) {
    }

    /** What is stored, and a load in the background when that is missing or old. */
    private Loaded loaded(List<TransitStopDto> stops) {
        TimetableStore.State state = timetables.state();
        if ((!state.filteredFor(stops) || overdue(state)) && !loader.recentlyFailed(Instant.now())) {
            loader.request(this::storedStops, false);
        }
        // before the state is read again: a run that has ended has stored it
        boolean loading = loader.loading();
        return new Loaded(timetables.timetable(timetables.state(), stops), loading);
    }

    private Departures.Board planned(StopTimetable timetable) {
        return planned.answer(timetable, null, Instant.now(),
                () -> Departures.board(timetable, Map.of(), Instant.now()));
    }

    /** The departures of the picked stops, with realtime where there is some. */
    private TransitLiveDto departures(List<TransitStopDto> stops, DepartureFilter filter) {
        Loaded loaded = loaded(stops);
        StopTimetable timetable = loaded.timetable();
        Departures.Board board = answers.answer(timetable, realtime.heard(), Instant.now(), () -> {
            Map<Departures.RunId, Departures.Run> runs = realtime.runs(timetable, Instant.now());
            return Departures.board(timetable, runs, Instant.now());
        });
        return Departures.answer(board, keys(stops), filter, Instant.now())
                .loading(loaded.loading() && Departures.lacksData(board, filter.stops()));
    }

    private static List<String> keys(List<TransitStopDto> stops) {
        return stops.stream().map(TimetableStore::key).toList();
    }

    private List<TransitStopDto> storedStops() {
        return stops(get());
    }

    private static List<TransitStopDto> stops(TransitModuleContentDto content) {
        return content.getStops() == null ? new ArrayList<>() : content.getStops();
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

    /** The contract bounds lengths, ranges and the number; what it cannot express is checked here. */
    private static void validate(List<TransitStopDto> stops) {
        for (int i = 0; i < stops.size(); i++) {
            TransitStopDto stop = stops.get(i);
            if (stop == null) {
                throw ApiErrors.badRequest("validation-failed", "stops must not contain null");
            }
            if (stop.getName().isBlank()) {
                throw ApiErrors.badRequest("validation-failed", "stops.name must not be blank");
            }
            requireNoNul("stops.name", stop.getName());
            requireNoNul("stops.area", stop.getArea());
            if (stops.subList(0, i).stream().anyMatch(earlier -> GtfsStops.same(earlier, stop))) {
                throw ApiErrors.badRequest("validation-failed", "stops must not hold the same stop twice");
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

package de.gxp.modules.transit.control;

import java.io.IOException;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

import de.gxp.api.model.TransitStopDto;

/** Cuts the trips of the stored stops out of a feed archive, all but those of long-distance trains. */
final class TimetableImport {

    private static final Pattern TIME = Pattern.compile("(\\d{1,3}):([0-5]\\d):([0-5]\\d)");
    private static final Pattern SUBURBAN_LINE = Pattern.compile("S ?\\d+");
    private static final Pattern REGIONAL_LINE = Pattern.compile("(RB|RE) ?\\d*");

    /**
     * The whole name of a line of long-distance trains. The feed does not mark them:
     * it gives every train the same type.
     */
    private static final Pattern LONG_DISTANCE_LINE = Pattern.compile(
            "(ICE|IC|ECE|EC|EN|NJ|RJX|RJ|ES|TGV|TGD|THA|UEX|BTE|WS|LEO)( .*)?|FLX.*");
    private static final String LONG_DISTANCE_AGENCY = "DB Fernverkehr AG";
    /** The agency and the line of those that have a mere number: other agencies use the same ones. */
    private static final Pattern LONG_DISTANCE_NUMBER = Pattern.compile("SNCF 8[234]|ÖBB 90");

    private record TripRow(String routeId, String serviceId) {
    }

    private record Route(String line, String mode, boolean longDistance) {
    }

    private static final class Calendar {
        private int weekdays;
        private long start = 1;
        private long end;
        private final Set<Long> added = new HashSet<>();
        private final Set<Long> removed = new HashSet<>();

        StopTimetable.Service service(String id) {
            return new StopTimetable.Service(id, weekdays, start, end, added, removed);
        }
    }

    private TimetableImport() {
    }

    /**
     * Empty when the feed knows none of the stops.
     *
     * @throws IOException when the archive cannot be read or passes a limit
     */
    static Optional<StopTimetable> read(GtfsZip zip, List<TransitStopDto> wanted, Instant builtAt)
            throws IOException {
        try {
            Map<String, Set<String>> platforms = StopTimetable.platforms(
                    wanted.stream().map(TimetableStore::key).toList(), GtfsStops.resolve(zip, wanted));
            if (platforms.isEmpty()) {
                return Optional.empty();
            }
            Set<String> stopIds = new HashSet<>();
            platforms.values().forEach(stopIds::addAll);
            String timeZone = timeZone(zip);
            Map<String, TripRow> rows = trips(zip, tripsCallingAt(zip, stopIds));
            Map<String, Route> routes = routes(zip,
                    new HashSet<>(rows.values().stream().map(TripRow::routeId).toList()));
            Route unknown = new Route("", "OTHER", false);
            rows.values().removeIf(row -> routes.getOrDefault(row.routeId(), unknown).longDistance());
            Map<String, List<StopTimetable.Call>> calls = calls(zip, rows.keySet());
            Map<String, Calendar> calendars = calendars(zip,
                    new HashSet<>(rows.values().stream().map(TripRow::serviceId).toList()));

            List<StopTimetable.Service> services = new ArrayList<>();
            Map<String, Integer> serviceIndex = new HashMap<>();
            List<StopTimetable.Trip> trips = new ArrayList<>();
            // the stops' own ids too: a stored timetable finds its stops again among them
            Set<String> called = new HashSet<>(stopIds);
            rows.forEach((tripId, row) -> {
                Calendar calendar = calendars.get(row.serviceId());
                if (calendar == null) {
                    return;
                }
                int service = serviceIndex.computeIfAbsent(row.serviceId(), id -> {
                    services.add(calendar.service(id));
                    return services.size() - 1;
                });
                Route route = routes.getOrDefault(row.routeId(), unknown);
                List<StopTimetable.Call> way = calls.get(tripId);
                way.forEach(call -> called.add(call.stopId()));
                trips.add(new StopTimetable.Trip(tripId, row.routeId(), route.line(), route.mode(), service, way));
            });
            return Optional.of(new StopTimetable(timeZone, builtAt.getEpochSecond(), platforms,
                    GtfsStops.describe(zip, called), services, trips));
        } catch (GtfsException e) {
            throw e;
        } catch (RuntimeException e) {
            // an unreadable number or date; the class only, a message may quote the feed
            throw new GtfsException("unreadable feed: " + e.getClass().getSimpleName());
        }
    }

    private static String timeZone(GtfsZip zip) throws IOException {
        try (Csv csv = zip.table("agency.txt")) {
            int zone = csv.require("agency_timezone");
            if (!csv.next()) {
                throw new GtfsException("no agency");
            }
            return ZoneId.of(csv.get(zone)).getId();
        }
    }

    /** The names of the agencies by id. */
    private static Map<String, String> agencies(GtfsZip zip) throws IOException {
        Map<String, String> agencies = new HashMap<>();
        try (Csv csv = zip.table("agency.txt")) {
            int id = csv.column("agency_id");
            int name = csv.column("agency_name");
            while (csv.next()) {
                agencies.put(csv.get(id), csv.get(name));
            }
        }
        if (agencies.size() == 1) {
            // of a single agency the routes need not name the id
            agencies.putIfAbsent("", agencies.values().iterator().next());
        }
        return agencies;
    }

    /** First pass over {@code stop_times}: which trips concern the stops at all. */
    private static Set<String> tripsCallingAt(GtfsZip zip, Set<String> stopIds) throws IOException {
        Set<String> tripIds = new HashSet<>();
        try (Csv csv = zip.table("stop_times.txt")) {
            int trip = csv.require("trip_id");
            int stop = csv.require("stop_id");
            while (csv.next()) {
                if (stopIds.contains(csv.get(stop)) && tripIds.add(csv.get(trip))
                        && tripIds.size() > zip.limits().trips()) {
                    throw new GtfsException("too many trips at the stops");
                }
            }
        }
        return tripIds;
    }

    /** Second pass: the whole way of those trips. */
    private static Map<String, List<StopTimetable.Call>> calls(GtfsZip zip, Set<String> tripIds) throws IOException {
        Map<String, List<StopTimetable.Call>> calls = new HashMap<>();
        Map<String, String> stopIds = new HashMap<>();
        int count = 0;
        try (Csv csv = zip.table("stop_times.txt")) {
            int trip = csv.require("trip_id");
            int stop = csv.require("stop_id");
            int sequence = csv.require("stop_sequence");
            int arrival = csv.require("arrival_time");
            int departure = csv.require("departure_time");
            int pickup = csv.column("pickup_type");
            while (csv.next()) {
                String tripId = csv.get(trip);
                if (!tripIds.contains(tripId)) {
                    continue;
                }
                if (++count > zip.limits().stopTimes()) {
                    throw new GtfsException("too many stop times");
                }
                calls.computeIfAbsent(tripId, id -> new ArrayList<>()).add(new StopTimetable.Call(
                        Integer.parseInt(csv.get(sequence)),
                        stopIds.computeIfAbsent(csv.get(stop), id -> id),
                        seconds(csv.get(arrival)),
                        seconds(csv.get(departure)),
                        !"1".equals(csv.get(pickup))));
            }
        }
        calls.values().forEach(way -> way.sort(Comparator.comparingInt(StopTimetable.Call::sequence)));
        return calls;
    }

    private static Map<String, TripRow> trips(GtfsZip zip, Set<String> tripIds) throws IOException {
        Map<String, TripRow> trips = new LinkedHashMap<>();
        try (Csv csv = zip.table("trips.txt")) {
            int trip = csv.require("trip_id");
            int route = csv.require("route_id");
            int service = csv.require("service_id");
            while (csv.next()) {
                String tripId = csv.get(trip);
                if (tripIds.contains(tripId)) {
                    trips.put(tripId, new TripRow(csv.get(route), csv.get(service)));
                }
            }
        }
        return trips;
    }

    private static Map<String, Route> routes(GtfsZip zip, Set<String> routeIds) throws IOException {
        Map<String, String> agencies = agencies(zip);
        Map<String, Route> routes = new HashMap<>();
        try (Csv csv = zip.table("routes.txt")) {
            int id = csv.require("route_id");
            int type = csv.require("route_type");
            int shortName = csv.column("route_short_name");
            int longName = csv.column("route_long_name");
            int agency = csv.column("agency_id");
            while (csv.next()) {
                String routeId = csv.get(id);
                if (routeIds.contains(routeId)) {
                    String line = csv.get(shortName).isEmpty() ? csv.get(longName) : csv.get(shortName);
                    int routeType = Integer.parseInt(csv.get(type));
                    routes.put(routeId, new Route(line, mode(routeType, line),
                            longDistance(routeType, agencies.getOrDefault(csv.get(agency), ""), line)));
                }
            }
        }
        return routes;
    }

    private static Map<String, Calendar> calendars(GtfsZip zip, Set<String> serviceIds) throws IOException {
        Map<String, Calendar> calendars = new HashMap<>();
        Optional<Csv> weekly = zip.optionalTable("calendar.txt");
        if (weekly.isPresent()) {
            try (Csv csv = weekly.get()) {
                int id = csv.require("service_id");
                int start = csv.require("start_date");
                int end = csv.require("end_date");
                int[] days = new int[7];
                for (DayOfWeek day : DayOfWeek.values()) {
                    days[day.ordinal()] = csv.require(day.name().toLowerCase(Locale.ROOT));
                }
                while (csv.next()) {
                    String serviceId = csv.get(id);
                    if (!serviceIds.contains(serviceId)) {
                        continue;
                    }
                    Calendar calendar = calendars.computeIfAbsent(serviceId, key -> new Calendar());
                    for (int day = 0; day < days.length; day++) {
                        if ("1".equals(csv.get(days[day]))) {
                            calendar.weekdays |= 1 << day;
                        }
                    }
                    calendar.start = epochDay(csv.get(start));
                    calendar.end = epochDay(csv.get(end));
                }
            }
        }
        Optional<Csv> exceptions = zip.optionalTable("calendar_dates.txt");
        if (exceptions.isPresent()) {
            try (Csv csv = exceptions.get()) {
                int id = csv.require("service_id");
                int date = csv.require("date");
                int type = csv.require("exception_type");
                while (csv.next()) {
                    String serviceId = csv.get(id);
                    if (serviceIds.contains(serviceId)) {
                        Calendar calendar = calendars.computeIfAbsent(serviceId, key -> new Calendar());
                        ("2".equals(csv.get(type)) ? calendar.removed : calendar.added).add(epochDay(csv.get(date)));
                    }
                }
            }
        }
        if (weekly.isEmpty() && exceptions.isEmpty()) {
            throw new GtfsException("no calendar");
        }
        return calendars;
    }

    private static long epochDay(String date) {
        return LocalDate.parse(date, DateTimeFormatter.BASIC_ISO_DATE).toEpochDay();
    }

    private static int seconds(String time) throws GtfsException {
        if (time.isEmpty()) {
            return -1;
        }
        var parts = TIME.matcher(time);
        if (!parts.matches()) {
            throw new GtfsException("unreadable time");
        }
        return Integer.parseInt(parts.group(1)) * 3600 + Integer.parseInt(parts.group(2)) * 60
                + Integer.parseInt(parts.group(3));
    }

    /** Whether these are long-distance trains; in doubt they are not, so that no regional train is missing. */
    private static boolean longDistance(int type, String agency, String line) {
        return switch (type) {
            case 101, 102, 105 -> true;
            case 2, 100 -> agency.equals(LONG_DISTANCE_AGENCY) || LONG_DISTANCE_LINE.matcher(line).matches()
                    || LONG_DISTANCE_NUMBER.matcher(agency + " " + line).matches();
            default -> false;
        };
    }

    /** The GTFS route type, basic or extended, as the screen's mode of transport. */
    static String mode(int type, String line) {
        boolean rail = type == 2 || type >= 100 && type < 200;
        if (rail && SUBURBAN_LINE.matcher(line).matches()) {
            return "SUBURBAN";
        }
        if (rail && REGIONAL_LINE.matcher(line).matches()) {
            return "REGIONAL_RAIL";
        }
        return switch (type) {
            case 0 -> "TRAM";
            case 1, 401, 402 -> "SUBWAY";
            case 3, 11 -> "BUS";
            case 4 -> "FERRY";
            case 5 -> "CABLE_CAR";
            case 6 -> "AERIAL_LIFT";
            case 7 -> "FUNICULAR";
            case 2, 12 -> "RAIL";
            case 101 -> "HIGHSPEED_RAIL";
            case 102 -> "LONG_DISTANCE";
            case 105 -> "NIGHT_RAIL";
            case 103, 106 -> "REGIONAL_RAIL";
            case 109 -> "SUBURBAN";
            case 715 -> "ODM";
            default -> switch (type / 100) {
                case 1 -> "RAIL";
                case 2 -> "COACH";
                case 4 -> "SUBWAY";
                case 7, 8 -> "BUS";
                case 9 -> "TRAM";
                case 10, 12 -> "FERRY";
                case 13 -> "AERIAL_LIFT";
                case 14 -> "FUNICULAR";
                case 15 -> "ODM";
                default -> "OTHER";
            };
        };
    }
}

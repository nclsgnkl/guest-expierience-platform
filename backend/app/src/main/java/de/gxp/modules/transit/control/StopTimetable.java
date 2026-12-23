package de.gxp.modules.transit.control;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * What the box keeps of a feed: the trips calling at one stop, as
 * {@code stop.json.gz}.
 *
 * @param builtAt when the feed was built, epoch seconds; bounds how long it holds
 * @param stopIds the ids of the stored stop in this feed
 * @param stops   every stop the trips call at, by id
 */
record StopTimetable(String name, double lat, double lon, String timeZone, long builtAt, Set<String> stopIds,
        Map<String, Stop> stops, List<Service> services, List<Trip> trips) {

    record Stop(String name, String platform) {
    }

    /**
     * The days a trip runs; dates as epoch days.
     *
     * @param weekdays bit 0 is Monday
     */
    record Service(int weekdays, long start, long end, Set<Long> added, Set<Long> removed) {

        boolean runsOn(LocalDate date) {
            long day = date.toEpochDay();
            if (removed.contains(day)) {
                return false;
            }
            return added.contains(day) || day >= start && day <= end
                    && (weekdays & 1 << date.getDayOfWeek().ordinal()) != 0;
        }
    }

    /**
     * @param service index into {@link StopTimetable#services()}
     * @param calls   in travel order
     */
    record Trip(String id, String routeId, String line, String mode, int service, List<Call> calls) {
    }

    /**
     * Times are seconds into the service day, past 24 hours for the night after;
     * -1 when the feed gives none.
     *
     * @param pickup whether one may board here
     */
    record Call(int sequence, String stopId, int arrival, int departure, boolean pickup) {
    }

    /** Replaces the file in one step: a reader sees the old content or the new. */
    void write(Path file, ObjectMapper mapper) throws IOException {
        Path part = file.resolveSibling(file.getFileName() + ".part");
        try {
            try (OutputStream out = new GZIPOutputStream(Files.newOutputStream(part))) {
                mapper.writeValue(out, this);
            }
            Files.move(part, file, StandardCopyOption.ATOMIC_MOVE);
        } finally {
            Files.deleteIfExists(part);
        }
    }

    static StopTimetable read(Path file, ObjectMapper mapper) throws IOException {
        try (InputStream in = new GZIPInputStream(Files.newInputStream(file))) {
            return mapper.readValue(in, StopTimetable.class);
        }
    }
}

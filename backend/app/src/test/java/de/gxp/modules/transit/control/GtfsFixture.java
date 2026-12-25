package de.gxp.modules.transit.control;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import de.gxp.api.model.TransitStopDto;

/**
 * A small synthetic feed. Station "Musterdorf, Markt" with two platforms, a
 * namesake far away, and line 1 from there to "Bahnhof".
 */
final class GtfsFixture {

    static final String STOP = "Musterdorf, Markt";
    static final double LAT = 49.0;
    static final double LON = 12.0;

    private final Map<String, StringBuilder> tables = new LinkedHashMap<>();

    /** A stored stop as the content holds it. */
    static TransitStopDto stop(String name, double lat, double lon) {
        return new TransitStopDto().name(name).lat(lat).lon(lon);
    }

    /** Only {@link #STOP}. */
    static List<TransitStopDto> stops() {
        return List.of(stop(STOP, LAT, LON));
    }

    static Optional<StopTimetable> read(Path zip, List<TransitStopDto> wanted, Instant builtAt,
            GtfsZip.Limits limits) throws IOException {
        try (GtfsZip archive = new GtfsZip(zip, limits)) {
            return TimetableImport.read(archive, wanted, builtAt);
        }
    }

    static GtfsFixture feed() {
        GtfsFixture feed = new GtfsFixture();
        feed.table("agency.txt", "agency_id,agency_name,agency_url,agency_timezone",
                "a,Testverkehr,http://localhost,Europe/Berlin");
        feed.table("stops.txt", "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station,platform_code",
                "st,\"Musterdorf, Markt\",49.0,12.0,1,,",
                "p1,\"Musterdorf, Markt\",49.0001,12.0,0,st,1",
                "p2,Markt Steig B,49.0002,12.0,,st,2",
                "gate,\"Musterdorf, Markt\",49.0,12.0,2,st,",
                "far,\"Musterdorf, Markt\",50.0,12.0,0,,",
                "mid,Müllerstraße,49.01,12.0,0,,",
                "end,Musterdorf Bahnhof,49.02,12.0,0,,",
                "other,Anderswo,49.5,12.5,0,,");
        feed.table("routes.txt", "route_id,route_short_name,route_long_name,route_type", "r1,1,,3");
        feed.table("trips.txt", "route_id,service_id,trip_id", "r1,daily,t1", "r1,daily,elsewhere");
        feed.table("stop_times.txt",
                "trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type",
                "t1,08:00:00,08:00:00,p1,1,0",
                "t1,08:05:00,08:06:00,mid,2,0",
                "t1,08:10:00,08:10:00,end,3,0",
                "elsewhere,09:00:00,09:00:00,other,1,0",
                "elsewhere,09:10:00,09:10:00,far,2,0");
        feed.table("calendar.txt",
                "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date",
                "daily,1,1,1,1,1,1,1,20260101,20281231");
        return feed;
    }

    /** Replaces a table: the header line, then the rows. */
    GtfsFixture table(String name, String... lines) {
        tables.put(name, new StringBuilder(String.join("\r\n", lines)).append("\r\n"));
        return this;
    }

    GtfsFixture rows(String name, String... lines) {
        for (String line : lines) {
            tables.get(name).append(line).append("\r\n");
        }
        return this;
    }

    GtfsFixture without(String name) {
        tables.remove(name);
        return this;
    }

    Path zip(Path directory) throws IOException {
        Path file = Files.createTempFile(directory, "feed", ".zip");
        try (OutputStream out = Files.newOutputStream(file); ZipOutputStream zip = new ZipOutputStream(out)) {
            for (Map.Entry<String, StringBuilder> table : tables.entrySet()) {
                zip.putNextEntry(new ZipEntry(table.getKey()));
                zip.write(table.getValue().toString().getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        return file;
    }
}

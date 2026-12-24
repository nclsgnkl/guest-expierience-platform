package de.gxp.modules.weather.control;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.IntFunction;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** Builds MOSMIX files in the shape of the real ones. */
final class MosmixFixture {

    private final Instant issuedAt;
    private final Instant firstStep;
    private final int steps;
    private String station = "K2100";
    private final Map<String, String> rows = new LinkedHashMap<>();

    /** Rain all along at 5 °C, until a row is replaced. */
    MosmixFixture(Instant issuedAt, Instant firstStep, int steps) {
        this.issuedAt = issuedAt;
        this.firstStep = firstStep;
        this.steps = steps;
        // one the module does not read
        row("Td", i -> "274.15");
        row("TTT", i -> "278.15");
        row("ww", i -> "61.00");
        row("Neff", i -> "100.00");
        row("R101", i -> "80.00");
        row("FF", i -> "5.00");
        row("FX1", i -> "10.00");
    }

    /** @param values one per step, separated by spaces */
    MosmixFixture row(String element, String values) {
        rows.put(element, values);
        return this;
    }

    MosmixFixture row(String element, IntFunction<String> value) {
        return row(element, IntStream.range(0, steps).mapToObj(value).collect(Collectors.joining("     ")));
    }

    MosmixFixture station(String id) {
        station = id;
        return this;
    }

    MosmixFixture without(String element) {
        rows.remove(element);
        return this;
    }

    String kml() {
        String times = IntStream.range(0, steps)
                .mapToObj(i -> firstStep.plus(Duration.ofHours(i)).toString().replace("Z", ".000Z"))
                .map(step -> "<dwd:TimeStep>" + step + "</dwd:TimeStep>\n")
                .collect(Collectors.joining());
        String forecasts = rows.entrySet().stream()
                .map(row -> "<dwd:Forecast dwd:elementName=\"" + row.getKey() + "\">\n<dwd:value>    "
                        + row.getValue() + " </dwd:value>\n</dwd:Forecast>\n")
                .collect(Collectors.joining());
        return """
                <?xml version="1.0" encoding="ISO-8859-1" standalone="yes"?>
                <kml:kml xmlns:dwd="https://opendata.dwd.de/weather/lib/pointforecast_dwd_extension_V1_0.xsd"\
                 xmlns:kml="http://www.opengis.net/kml/2.2"><kml:Document><kml:ExtendedData>
                <dwd:ProductDefinition><dwd:IssueTime>%s</dwd:IssueTime>
                <dwd:ForecastTimeSteps>
                %s</dwd:ForecastTimeSteps></dwd:ProductDefinition></kml:ExtendedData>
                <kml:Placemark><kml:name>%s</kml:name><kml:description>KÖLN</kml:description><kml:ExtendedData>
                %s</kml:ExtendedData></kml:Placemark></kml:Document></kml:kml>
                """.formatted(issuedAt.toString().replace("Z", ".000Z"), times, station, forecasts);
    }

    byte[] kmz() {
        return zip(kml());
    }

    static byte[] zip(String kml) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            zip.putNextEntry(new ZipEntry("MOSMIX_L.kml"));
            zip.write(kml.getBytes(StandardCharsets.ISO_8859_1));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return bytes.toByteArray();
    }
}

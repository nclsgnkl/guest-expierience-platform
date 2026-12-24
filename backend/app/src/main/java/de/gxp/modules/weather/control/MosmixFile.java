package de.gxp.modules.weather.control;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.zip.ZipInputStream;

import javax.xml.stream.XMLInputFactory;
import javax.xml.stream.XMLStreamConstants;
import javax.xml.stream.XMLStreamException;
import javax.xml.stream.XMLStreamReader;

import de.gxp.api.model.WeatherHourDto;

/** Reads a MOSMIX file: a zip with one KML that holds a row of values per weather element. */
final class MosmixFile {

    /**
     * @param station   the id it is for, as the file says; {@code null} when it does not
     * @param firstStep of the run; the hour before it is only half known
     * @param hours     in order
     */
    record Run(String station, Instant issuedAt, Instant firstStep, List<Hour> hours) {
    }

    /** Unpacked; the real files have 350 KB. */
    static final int MAX_BYTES = 10 << 20;

    private static final Duration HOUR = Duration.ofHours(1);
    /** The source looks 10 days ahead. What lies further off is no forecast and would blow up the list. */
    private static final Duration MAX_REACH = Duration.ofDays(16);

    private static final String TEMPERATURE = "TTT";
    private static final String WEATHER = "ww";
    private static final String CLOUDS = "Neff";
    private static final String PRECIPITATION = "R101";
    private static final String WIND = "FF";
    private static final String GUST = "FX1";
    private static final Set<String> ELEMENTS = Set.of(TEMPERATURE, WEATHER, CLOUDS, PRECIPITATION, WIND, GUST);

    private MosmixFile() {
    }

    /** @throws ForecastException when it is anything else than a usable run */
    static Run read(byte[] kmz, int maxBytes) throws ForecastException {
        try {
            return parse(unpack(kmz, maxBytes));
        } catch (ForecastException e) {
            throw e;
        } catch (IOException | XMLStreamException | RuntimeException e) {
            // the class only: a message may quote the file
            throw invalid(e.getClass().getSimpleName());
        }
    }

    private static byte[] unpack(byte[] kmz, int maxBytes) throws IOException {
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(kmz))) {
            if (zip.getNextEntry() == null) {
                throw invalid("no zip");
            }
            byte[] kml = zip.readNBytes(maxBytes + 1);
            if (kml.length > maxBytes) {
                throw invalid("too large");
            }
            return kml;
        }
    }

    private static Run parse(byte[] kml) throws XMLStreamException, IOException {
        XMLInputFactory factory = XMLInputFactory.newDefaultFactory();
        factory.setProperty(XMLInputFactory.SUPPORT_DTD, false);
        factory.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES, false);
        XMLStreamReader xml = factory.createXMLStreamReader(new ByteArrayInputStream(kml));
        String station = null;
        Instant issuedAt = null;
        List<Instant> steps = new ArrayList<>();
        Map<String, String> rows = new HashMap<>();
        String element = null;
        while (xml.hasNext()) {
            int event = xml.next();
            if (event == XMLStreamConstants.DTD || event == XMLStreamConstants.ENTITY_REFERENCE) {
                throw invalid("document type or entity");
            }
            if (event != XMLStreamConstants.START_ELEMENT) {
                continue;
            }
            switch (xml.getLocalName()) {
                case "IssueTime" -> issuedAt = Instant.parse(xml.getElementText().strip());
                case "TimeStep" -> steps.add(Instant.parse(xml.getElementText().strip()));
                case "name" -> station = xml.getElementText().strip();
                case "Forecast" -> element = xml.getAttributeValue(null, "elementName");
                case "value" -> {
                    if (element != null && ELEMENTS.contains(element)) {
                        rows.put(element, xml.getElementText());
                    }
                }
                default -> {
                    // of no interest here
                }
            }
        }
        requireUsable(issuedAt, steps);
        return new Run(station, issuedAt, steps.getFirst(), hours(steps, rows));
    }

    private static void requireUsable(Instant issuedAt, List<Instant> steps) throws IOException {
        if (issuedAt == null || steps.isEmpty()) {
            throw invalid("no times");
        }
        Instant previous = null;
        for (Instant step : steps) {
            if (!step.equals(step.truncatedTo(ChronoUnit.HOURS)) || previous != null && !step.isAfter(previous)
                    || Duration.between(issuedAt, step).abs().compareTo(MAX_REACH) > 0) {
                throw invalid("unusable times");
            }
            previous = step;
        }
    }

    /**
     * Temperature and wind are given for a step, the other elements for the hour
     * that ends there: those belong to the hour that begins one step earlier.
     */
    private static List<Hour> hours(List<Instant> steps, Map<String, String> rows) throws IOException {
        Map<Instant, Double> temperature = values(steps, rows.get(TEMPERATURE));
        if (temperature.isEmpty()) {
            throw invalid("no temperatures");
        }
        Map<Instant, Double> weather = values(steps, rows.get(WEATHER));
        Map<Instant, Double> clouds = values(steps, rows.get(CLOUDS));
        Map<Instant, Double> precipitation = values(steps, rows.get(PRECIPITATION));
        Map<Instant, Double> wind = values(steps, rows.get(WIND));
        Map<Instant, Double> gust = values(steps, rows.get(GUST));
        TreeSet<Instant> times = new TreeSet<>(steps);
        steps.forEach(step -> times.add(step.minus(HOUR)));
        return times.stream()
                .map(time -> {
                    Instant end = time.plus(HOUR);
                    return new Hour(time, celsius(temperature.get(time)),
                            condition(weather.get(end), clouds.get(end)), percent(precipitation.get(end)),
                            kilometresPerHour(wind.get(time)), kilometresPerHour(gust.get(end)));
                })
                .toList();
    }

    /** The known values by step. */
    private static Map<Instant, Double> values(List<Instant> steps, String row) throws IOException {
        Map<Instant, Double> values = new TreeMap<>();
        if (row == null) {
            return values;
        }
        String[] fields = row.strip().split("\\s+");
        if (fields.length != steps.size()) {
            throw invalid("values and times differ in number");
        }
        for (int i = 0; i < fields.length; i++) {
            if (!fields[i].equals("-")) {
                double value = Double.parseDouble(fields[i]);
                if (Double.isFinite(value)) {
                    values.put(steps.get(i), value);
                }
            }
        }
        return values;
    }

    /** The codes the source uses, see the design's table; any other says nothing we could show. */
    static WeatherHourDto.ConditionEnum condition(Double code, Double clouds) {
        if (code == null || code != Math.rint(code)) {
            return null;
        }
        return switch (code.intValue()) {
            // these speak of the change in the clouds, not of how many there are
            case 0, 1, 2, 3 -> clouds == null ? null
                    : clouds < 12.5 ? WeatherHourDto.ConditionEnum.CLEAR
                    : clouds < 56.25 ? WeatherHourDto.ConditionEnum.PARTLY_CLOUDY
                    : clouds < 87.5 ? WeatherHourDto.ConditionEnum.CLOUDY
                    : WeatherHourDto.ConditionEnum.OVERCAST;
            case 45, 49 -> WeatherHourDto.ConditionEnum.FOG;
            case 51, 53, 55 -> WeatherHourDto.ConditionEnum.DRIZZLE;
            case 61, 63 -> WeatherHourDto.ConditionEnum.RAIN;
            case 80, 81 -> WeatherHourDto.ConditionEnum.SHOWERS;
            case 65, 82 -> WeatherHourDto.ConditionEnum.HEAVY_RAIN;
            case 68, 69, 83, 84 -> WeatherHourDto.ConditionEnum.SLEET;
            case 71, 73, 75, 85, 86 -> WeatherHourDto.ConditionEnum.SNOW;
            case 56, 57, 66, 67 -> WeatherHourDto.ConditionEnum.FREEZING_RAIN;
            case 95 -> WeatherHourDto.ConditionEnum.THUNDERSTORM;
            default -> null;
        };
    }

    private static Double celsius(Double kelvin) {
        return kelvin == null ? null : hundredths(kelvin - 273.15);
    }

    private static Double kilometresPerHour(Double metresPerSecond) {
        return metresPerSecond == null ? null : hundredths(metresPerSecond * 3.6);
    }

    private static Integer percent(Double value) {
        return value == null || value < 0 || value > 100 ? null : (int) Math.round(value);
    }

    /** As exact as the source: whole numbers are for whoever shows them, rounding twice would be wrong. */
    private static Double hundredths(double value) {
        return Math.round(value * 100) / 100.0;
    }

    private static ForecastException invalid(String reason) {
        return new ForecastException("forecast-invalid", reason);
    }
}

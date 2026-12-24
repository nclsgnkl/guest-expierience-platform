package de.gxp.modules.weather.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Arrays;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;

import de.gxp.api.model.WeatherHourDto.ConditionEnum;

class MosmixFileTest {

    private static final Instant ISSUED = Instant.parse("2026-12-24T09:00:00Z");
    private static final Instant FIRST = Instant.parse("2026-12-24T10:00:00Z");

    private static MosmixFixture threeSteps() {
        return new MosmixFixture(ISSUED, FIRST, 3);
    }

    private static MosmixFile.Run read(MosmixFixture file) throws ForecastException {
        return MosmixFile.read(file.kmz(), MosmixFile.MAX_BYTES);
    }

    @Test
    void whatDescribesTheHourThatEndsAtAStepBelongsToTheHourBefore() throws ForecastException {
        MosmixFile.Run run = read(threeSteps()
                .row("TTT", "273.15 272.65 278.95")
                .row("FF", "1.00 2.00 5.66")
                .row("ww", "61.00 71.00 95.00")
                .row("R101", "10.00 20.00 30.00")
                .row("FX1", "10.00 11.00 12.35"));

        assertEquals("K2100", run.station());
        assertEquals(ISSUED, run.issuedAt());
        assertEquals(FIRST, run.firstStep());
        assertEquals(Arrays.asList(
                new Hour(Instant.parse("2026-12-24T09:00:00Z"), null, ConditionEnum.RAIN, 10, null, 36.0),
                new Hour(FIRST, 0.0, ConditionEnum.SNOW, 20, 3.6, 39.6),
                new Hour(Instant.parse("2026-12-24T11:00:00Z"), -0.5, ConditionEnum.THUNDERSTORM, 30, 7.2, 44.46),
                new Hour(Instant.parse("2026-12-24T12:00:00Z"), 5.8, null, null, 20.38, null)), run.hours());
    }

    @Test
    void missingValuesAndRowsAreUnknown() throws ForecastException {
        MosmixFile.Run run = read(threeSteps()
                .row("TTT", "- 278.15 -")
                .row("ww", "61.00 - 2.00")
                .row("Neff", "0.00 0.00 -")
                .row("R101", "- - 101")
                .without("FF")
                .row("FX1", "- NaN -"));

        assertEquals(Arrays.asList(null, null, 5.0, null), run.hours().stream().map(Hour::temperature).toList());
        assertEquals(Arrays.asList(ConditionEnum.RAIN, null, null, null),
                run.hours().stream().map(Hour::condition).toList());
        run.hours().forEach(hour -> assertEquals(new Hour(hour.time(), hour.temperature(), hour.condition(), null,
                null, null), hour));
    }

    @ParameterizedTest
    @CsvSource(nullValues = "-", value = { "0,0,CLEAR", "3,12.4,CLEAR", "1,12.5,PARTLY_CLOUDY", "2,56.2,PARTLY_CLOUDY",
            "3,56.25,CLOUDY", "3,87.4,CLOUDY", "0,87.5,OVERCAST", "3,-,-", "45,0,FOG", "49,-,FOG", "51,0,DRIZZLE",
            "53,0,DRIZZLE", "55,0,DRIZZLE", "61,0,RAIN", "63,0,RAIN", "80,0,SHOWERS", "81,0,SHOWERS",
            "65,0,HEAVY_RAIN", "82,0,HEAVY_RAIN", "68,0,SLEET", "69,0,SLEET", "83,0,SLEET", "84,0,SLEET",
            "71,0,SNOW", "73,0,SNOW", "75,0,SNOW", "85,0,SNOW", "86,0,SNOW", "56,0,FREEZING_RAIN",
            "57,0,FREEZING_RAIN", "66,0,FREEZING_RAIN", "67,0,FREEZING_RAIN", "95,0,THUNDERSTORM",
            // no code of the source: "dry" would be a guess
            "4,0,-", "10,0,-", "61.5,0,-", "99,0,-", "-1,0,-", "-,0,-" })
    void theCodeSaysTheConditionAndTheCloudsWhereItSaysNothing(Double code, Double clouds, ConditionEnum condition) {
        assertEquals(condition, MosmixFile.condition(code, clouds));
    }

    static Stream<Arguments> unusableFiles() {
        String kml = threeSteps().kml();
        byte[] kmz = threeSteps().kmz();
        return Stream.of(
                Arguments.of("nothing", new byte[0]),
                Arguments.of("no zip", "<html>Wartungsarbeiten</html>".getBytes()),
                Arguments.of("half a zip", Arrays.copyOf(kmz, kmz.length / 2)),
                Arguments.of("half the XML", MosmixFixture.zip(kml.substring(0, kml.length() / 2))),
                Arguments.of("other XML", MosmixFixture.zip("<kml/>")),
                Arguments.of("no time of issue", MosmixFixture.zip(kml.replace("IssueTime", "Time"))),
                Arguments.of("no time at all", MosmixFixture.zip(kml.replace("10:00:00.000Z", "10 Uhr"))),
                Arguments.of("not on the hour", MosmixFixture.zip(kml.replace("10:00:00", "10:30:00"))),
                Arguments.of("times out of order", MosmixFixture.zip(kml.replace("11:00:00", "09:00:00"))),
                Arguments.of("a time far off", MosmixFixture.zip(kml.replace("2026-12-24T12", "2996-12-24T12"))),
                Arguments.of("a value too few", threeSteps().row("TTT", "278.15 278.15").kmz()),
                Arguments.of("no number", threeSteps().row("ww", "61.00 x 61.00").kmz()),
                Arguments.of("no temperatures", threeSteps().without("TTT").kmz()),
                Arguments.of("only unknown temperatures", threeSteps().row("TTT", "- - -").kmz()));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("unusableFiles")
    void aBrokenFileIsRefused(String name, byte[] file) {
        assertInvalid(file, MosmixFile.MAX_BYTES);
    }

    private static ForecastException assertInvalid(byte[] file, int maxBytes) {
        ForecastException refused = assertThrows(ForecastException.class, () -> MosmixFile.read(file, maxBytes));
        assertEquals("forecast-invalid", refused.code);
        return refused;
    }

    @Test
    void entitiesAreNeitherReadNorResolved(@TempDir Path directory) throws IOException {
        Path secret = Files.writeString(directory.resolve("secret"), "278.15 278.15 278.15");
        String root = "standalone=\"yes\"?>";
        for (String declaration : new String[] {
                "<!ENTITY e SYSTEM \"" + secret.toUri() + "\">",
                "<!ENTITY e \"278.15 278.15 278.15\">",
                "<!ENTITY % p SYSTEM \"http://127.0.0.1:1/p.dtd\"> %p;" }) {
            String kml = threeSteps().row("TTT", "&e;").kml()
                    .replace(root, root + "<!DOCTYPE kml [" + declaration + "]>");

            ForecastException refused = assertInvalid(MosmixFixture.zip(kml), MosmixFile.MAX_BYTES);
            assertFalse(refused.getMessage().contains("278"));
        }
        // without a declaration too
        assertInvalid(threeSteps().row("TTT", "&e;").kmz(), MosmixFile.MAX_BYTES);
    }

    @Test
    void aFileThatUnpacksBeyondTheLimitIsRefused() throws ForecastException {
        int size = threeSteps().kml().length();

        assertEquals(4, MosmixFile.read(threeSteps().kmz(), size).hours().size());
        assertInvalid(threeSteps().kmz(), size - 1);
    }
}

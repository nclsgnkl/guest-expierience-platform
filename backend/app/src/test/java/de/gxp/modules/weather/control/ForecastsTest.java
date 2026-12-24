package de.gxp.modules.weather.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import de.gxp.api.model.WeatherHourDto;
import de.gxp.api.model.WeatherHourDto.ConditionEnum;
import de.gxp.api.model.WeatherLiveDto;
import de.gxp.api.model.WeatherStationDto;
import de.gxp.api.model.WeatherSunDto;

class ForecastsTest {

    private static final ZoneId BERLIN = ZoneId.of("Europe/Berlin");
    private static final WeatherStationDto STATION = new WeatherStationDto()
            .id("K2100").name("KOELN").lat(50.9).lon(7.0).elevation(50);

    /** Complete hours of one temperature, as an earlier load left them. */
    private static ForecastStore.State stored(String issuedAt, String from, int hours, double temperature) {
        Instant first = Instant.parse(from);
        return new ForecastStore.State("K2100", "\"v1\"", Instant.parse(issuedAt), Instant.parse(issuedAt), null,
                IntStream.range(0, hours)
                        .mapToObj(i -> new Hour(first.plus(Duration.ofHours(i)), temperature, ConditionEnum.FOG, 7,
                                3.0, 4.0))
                        .toList());
    }

    private static MosmixFile.Run run(String issuedAt, String firstStep, int steps) throws ForecastException {
        return MosmixFile.read(new MosmixFixture(Instant.parse(issuedAt), Instant.parse(firstStep), steps).kmz(),
                MosmixFile.MAX_BYTES);
    }

    private static WeatherLiveDto answer(ForecastStore.State state, ZoneId zone, String now) {
        return Forecasts.answer(state, false, STATION, zone, Instant.parse(now));
    }

    @Test
    void aNewRunKeepsTheHoursSinceLocalMidnightThatItNoLongerHas() throws ForecastException {
        // 23:00 UTC is midnight in Berlin
        List<Hour> merged = Forecasts.merged(run("2026-12-24T09:00:00Z", "2026-12-24T10:00:00Z", 24),
                stored("2026-12-23T21:00:00Z", "2026-12-23T21:00:00Z", 240, 1), BERLIN,
                Instant.parse("2026-12-24T10:30:00Z"));

        assertEquals(Instant.parse("2026-12-23T23:00:00Z"), merged.getFirst().time());
        assertEquals(Instant.parse("2026-12-25T09:00:00Z"), merged.getLast().time());
        assertEquals(35, merged.size());
        assertEquals(new Hour(Instant.parse("2026-12-24T08:00:00Z"), 1.0, ConditionEnum.FOG, 7, 3.0, 4.0),
                merged.get(9));
        // the hour before the first step: its temperature only the old run knows
        assertEquals(new Hour(Instant.parse("2026-12-24T09:00:00Z"), 1.0, ConditionEnum.RAIN, 80, 3.0, 36.0),
                merged.get(10));
        assertEquals(new Hour(Instant.parse("2026-12-24T10:00:00Z"), 5.0, ConditionEnum.RAIN, 80, 18.0, 36.0),
                merged.get(11));
        // what the new run does not know is not filled up with older forecasts
        assertNull(merged.getLast().condition());
    }

    @Test
    void afterMidnightYesterdayIsDropped() throws ForecastException {
        List<Hour> merged = Forecasts.merged(run("2026-12-24T21:00:00Z", "2026-12-24T22:00:00Z", 24),
                stored("2026-12-24T15:00:00Z", "2026-12-23T23:00:00Z", 240, 1), BERLIN,
                Instant.parse("2026-12-24T23:10:00Z"));

        assertEquals(Instant.parse("2026-12-24T23:00:00Z"), merged.getFirst().time());
        assertEquals(5.0, merged.getFirst().temperature());
    }

    @Test
    void anExpiredForecastLendsNothing() throws ForecastException {
        List<Hour> merged = Forecasts.merged(run("2026-12-24T09:00:00Z", "2026-12-24T10:00:00Z", 24),
                stored("2026-12-22T09:00:00Z", "2026-12-22T09:00:00Z", 240, 1), BERLIN,
                Instant.parse("2026-12-24T10:30:00Z"));

        assertEquals(Instant.parse("2026-12-24T09:00:00Z"), merged.getFirst().time());
        assertNull(merged.getFirst().temperature());
    }

    @Test
    void theHoursBeginAtMidnightWithoutGapsAndSayWhatIsUnknown() {
        ForecastStore.State afternoon = stored("2026-12-24T15:00:00Z", "2026-12-24T16:00:00Z", 10, 1);
        List<Hour> gap = afternoon.hours().stream()
                .filter(hour -> !hour.time().equals(Instant.parse("2026-12-24T18:00:00Z"))).toList();

        WeatherLiveDto answer = answer(new ForecastStore.State("K2100", null, afternoon.issuedAt(),
                afternoon.checkedAt(), null, gap), BERLIN, "2026-12-24T16:20:30Z");

        assertEquals("Europe/Berlin", answer.getTimeZone());
        assertEquals(OffsetDateTime.parse("2026-12-24T15:00:00Z"), answer.getIssuedAt());
        assertUnbroken(answer.getHours(), "2026-12-23T23:00:00Z", 27);
        for (int unknown : new int[] { 0, 16, 19 }) {
            assertEquals(new WeatherHourDto().time(answer.getHours().get(unknown).getTime()),
                    answer.getHours().get(unknown));
        }
        assertEquals(1.0, answer.getHours().get(17).getTemperature());
        assertEquals(List.of(LocalDate.of(2026, 12, 24), LocalDate.of(2026, 12, 25)),
                answer.getSun().stream().map(WeatherSunDto::getDate).toList());
        assertNotNull(answer.getSun().getFirst().getSunset());
    }

    private static void assertUnbroken(List<WeatherHourDto> hours, String first, int number) {
        assertEquals(IntStream.range(0, number)
                .mapToObj(i -> OffsetDateTime.parse(first).plusHours(i)).toList(),
                hours.stream().map(WeatherHourDto::getTime).toList());
    }

    @ParameterizedTest
    @CsvSource({ "2026-03-29T10:00:00Z, 2026-03-28T23:00:00Z, 23", "2026-10-25T10:00:00Z, 2026-10-24T22:00:00Z, 25" })
    void aDayTheClocksChangeHasAnHourLessOrMore(String now, String midnight, int hours) {
        WeatherLiveDto answer = answer(stored(now, midnight, 240, 1), BERLIN, now);

        assertUnbroken(answer.getHours(), midnight, 240);
        LocalDate today = Instant.parse(now).atZone(BERLIN).toLocalDate();
        assertEquals(hours, answer.getHours().stream()
                .filter(hour -> hour.getTime().atZoneSameInstant(BERLIN).toLocalDate().equals(today)).count());
        assertEquals(today, answer.getSun().getFirst().getDate());
    }

    @Test
    void whereMidnightIsBetweenTwoHoursTheDayBeginsWithTheNext() {
        WeatherLiveDto answer = answer(stored("2026-12-24T09:00:00Z", "2026-12-23T00:00:00Z", 72, 1),
                ZoneId.of("Asia/Kolkata"), "2026-12-24T10:00:00Z");

        assertEquals(OffsetDateTime.parse("2026-12-23T19:00:00Z"), answer.getHours().getFirst().getTime());
        assertEquals(1.0, answer.getHours().getFirst().getTemperature());
    }

    @Test
    void aForecastIsGoodFor48Hours() {
        ForecastStore.State state = stored("2026-12-24T09:00:00Z", "2026-12-24T09:00:00Z", 240, 1);

        assertNotNull(answer(state, BERLIN, "2026-12-26T09:00:00Z").getHours());

        // also when the box's clock is far behind: the list would begin at its today
        for (String now : new String[] { "2026-12-26T09:00:01Z", "1970-01-01T00:00:00Z" }) {
            WeatherLiveDto answer = answer(state, BERLIN, now);
            assertNull(answer.getHours());
            assertNull(answer.getSun());
            assertNull(answer.getIssuedAt());
            assertFalse(answer.getLoading());
        }
    }

    @Test
    void loadingIsOnlySaidWhileThereIsNothingToShow() {
        Instant now = Instant.parse("2026-12-24T10:00:00Z");

        assertTrue(Forecasts.answer(ForecastStore.State.NONE, true, STATION, BERLIN, now).getLoading());
        assertFalse(Forecasts.answer(stored("2026-12-24T09:00:00Z", "2026-12-24T09:00:00Z", 9, 1), true, STATION,
                BERLIN, now).getLoading());
    }
}

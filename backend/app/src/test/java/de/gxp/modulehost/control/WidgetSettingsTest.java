package de.gxp.modulehost.control;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import de.gxp.api.model.ApiError;
import de.gxp.api.model.WidgetFieldDto;
import de.gxp.modulespi.WidgetField;
import de.gxp.modulespi.WidgetField.Choice;
import de.gxp.modulespi.WidgetField.Kind;
import de.gxp.text.control.TemplateControl;
import jakarta.ws.rs.WebApplicationException;

/** Which values of a widget's fields count and which are accepted. */
class WidgetSettingsTest {

    private static final Map<String, String> TEXT = Map.of("de", "Text", "en", "Text");
    private static final WidgetField TOGGLE = new WidgetField("big", Kind.TOGGLE, TEXT, null, null, List.of());
    private static final WidgetField STOP = new WidgetField("stop", Kind.SINGLE, TEXT, null, null,
            List.of(choice("a"), choice("b")));
    private static final WidgetField LINES = new WidgetField("lines", Kind.MULTIPLE, TEXT, TEXT, "stop",
            List.of(choice("1", "a", "b"), choice("2", "a"), choice("3", "b")));

    private static Choice choice(String value, String... availableFor) {
        return Choice.named(value, value, availableFor.length == 0 ? null : List.of(availableFor));
    }

    private static WidgetSettings settings(WidgetField... fields) {
        return new WidgetSettings("module", Arrays.asList(fields),
                new ModuleTextControl(null, new TemplateControl())::complete);
    }

    private static Map<String, List<String>> values(String stop, String... lines) {
        return Map.of("stop", List.of(stop), "lines", List.of(lines));
    }

    static Stream<Arguments> applying() {
        Map<String, List<String>> none = Map.of();
        return Stream.of(
                Arguments.of("nothing set: the first and none", none, none, values("a")),
                Arguments.of("only start values", values("b", "3"), none, values("b", "3")),
                Arguments.of("the guest's go first", values("b", "3"), values("a", "2"), values("a", "2")),
                Arguments.of("the guest chose none", values("a", "2"), values("a"), values("a")),
                Arguments.of("the guest's line is gone", values("a", "2"), values("a", "9"), values("a")),
                Arguments.of("one of them is", none, values("a", "9", "2"), values("a", "2")),
                Arguments.of("the guest's stop is gone, line 1 was meant for it",
                        values("b", "3"), values("gone", "1"), values("b", "3")),
                Arguments.of("the start stop is gone", values("gone", "1"), none, values("a")),
                Arguments.of("both are", values("gone", "1"), values("gone too", "1"), values("a")),
                Arguments.of("a line the stop does not have", none, values("a", "3", "1"), values("a", "1")),
                Arguments.of("the guest chose a stop, the start line is for another",
                        values("b", "1"), Map.of("stop", List.of("a")), values("a")));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("applying")
    void aDependentFieldFollowsTheOneItDependsOn(String name, Map<String, List<String>> start,
            Map<String, List<String>> guest, Map<String, List<String>> expected) {
        assertEquals(expected, settings(STOP, LINES).effective(start, guest));
    }

    @Test
    void theGuestCanTakeAlongWhatIsOnlyOfferedWithAnotherChoice() {
        WidgetSettings settings = settings(STOP, LINES);
        Map<String, List<String>> stored = values("a", "3", "1", "9");

        assertEquals(values("a", "1", "3"), settings.toChooseFrom(Map.of(), stored));
        assertEquals(values("a", "1"), settings.effective(Map.of(), stored));
        // not what was meant for a stop that is gone
        assertEquals(values("a"), settings.toChooseFrom(Map.of(), values("gone", "1")));
    }

    @Test
    void aFieldOfItsOwnKeepsItsSourceWhateverTheOthersDo() {
        WidgetSettings settings = settings(TOGGLE, STOP);

        assertEquals(Map.of("big", List.of("true"), "stop", List.of("b")), settings.effective(
                Map.of("big", List.of("true")), Map.of("stop", List.of("b"))));
        assertEquals(Map.of("big", List.of(), "stop", List.of("a")), settings.effective(
                Map.of("big", List.of("true")), Map.of("big", List.of())));
    }

    @Test
    void choicesThatAreNotKnownStayApartFromNone() {
        WidgetField unknown = new WidgetField("lines", Kind.MULTIPLE, TEXT, TEXT, "stop", null);
        WidgetField none = new WidgetField("lines", Kind.MULTIPLE, TEXT, TEXT, "stop", List.of());

        assertNull(settings(STOP, unknown).toDtos().get(1).getChoices());
        assertEquals(List.of(), settings(STOP, none).toDtos().get(1).getChoices());
        assertEquals(values("a"), settings(STOP, unknown).effective(Map.of(), values("a", "2")));
        assertThrows(WebApplicationException.class,
                () -> settings(STOP, unknown).requireValid(values("a", "2")));
    }

    static Stream<Arguments> refused() {
        return Stream.of(
                Arguments.of("an unknown field", Map.of("secret", List.of("x")), "validation-failed"),
                Arguments.of("null", Collections.singletonMap("lines", null), "validation-failed"),
                Arguments.of("null as a value", Map.of("big", Collections.singletonList(null)), "validation-failed"),
                Arguments.of("a value twice", values("a", "2", "2"), "validation-failed"),
                Arguments.of("two stops", Map.of("stop", List.of("a", "b")), "validation-failed"),
                Arguments.of("no stop", Map.of("stop", List.of()), "validation-failed"),
                Arguments.of("an unknown stop", values("secret"), "value-not-offered"),
                Arguments.of("a line of the other stop", values("a", "1", "3"), "value-not-offered"),
                Arguments.of("a line without a stop", Map.of("lines", List.of("1")), "value-not-offered"),
                Arguments.of("anything but true", Map.of("big", List.of("false")), "value-not-offered"));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("refused")
    void whatIsNotOfferedIsRefusedWithoutQuotingIt(String name, Map<String, List<String>> values, String code) {
        WebApplicationException refused = assertThrows(WebApplicationException.class,
                () -> settings(TOGGLE, STOP, LINES).requireValid(values));

        ApiError error = (ApiError) refused.getResponse().getEntity();
        assertEquals(400, refused.getResponse().getStatus());
        assertEquals(code, error.getCode());
        assertFalse(error.getMessage().contains("secret"));
    }

    @Test
    void whatIsOfferedIsAccepted() {
        WidgetSettings settings = settings(TOGGLE, STOP, LINES);

        assertDoesNotThrow(() -> settings.requireValid(Map.of()));
        assertDoesNotThrow(() -> settings.requireValid(
                Map.of("big", List.of("true"), "stop", List.of("b"), "lines", List.of("3", "1"))));
        // a single choice without choices has no value to send
        assertDoesNotThrow(() -> settings(new WidgetField("stop", Kind.SINGLE, TEXT, null, null, List.of()))
                .requireValid(Map.of("stop", List.of())));
    }

    @Test
    void aWrongDeclarationIsLeftOutAlone() {
        WidgetField second = new WidgetField("second", Kind.SINGLE, TEXT, null, "stop", List.of(choice("x", "a")));
        WidgetSettings settings = settings(
                new WidgetField("early", Kind.MULTIPLE, TEXT, null, "stop", List.of()),
                STOP,
                null,
                new WidgetField("stop", Kind.MULTIPLE, TEXT, null, null, List.of()),
                new WidgetField(" ", Kind.TOGGLE, TEXT, null, null, List.of()),
                new WidgetField("german", Kind.TOGGLE, Map.of("de", "Nur Deutsch"), null, null, List.of()),
                second,
                new WidgetField("chain", Kind.MULTIPLE, TEXT, null, "second", List.of()),
                new WidgetField("choices", Kind.MULTIPLE, TEXT, null, null, Arrays.asList(
                        choice("1"), null, choice(" "), choice("1"),
                        new Choice("2", Map.of("de", "Nur Deutsch"), null),
                        // a proper name is no template
                        Choice.named("3", "{stay.unknown}", null))),
                TOGGLE);

        List<WidgetFieldDto> fields = settings.toDtos();
        assertEquals(List.of("stop", "second", "choices", "big"),
                fields.stream().map(WidgetFieldDto::getName).toList());
        assertEquals(List.of("1", "3"),
                fields.get(2).getChoices().stream().map(choice -> choice.getValue()).toList());
    }
}

package de.gxp.modulehost.control;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Predicate;

import org.jboss.logging.Logger;

import de.gxp.api.model.WidgetChoiceDto;
import de.gxp.api.model.WidgetFieldDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.WidgetField;
import de.gxp.modulespi.WidgetField.Choice;
import de.gxp.modulespi.WidgetField.Kind;
import de.gxp.text.control.TemplateControl;

/**
 * The fields of one widget and what holds for their values. Neither a log line
 * nor an error message quotes a value.
 */
final class WidgetSettings {

    private static final Logger LOG = Logger.getLogger(WidgetSettings.class);
    private static final String ON = "true";

    private final List<WidgetField> fields = new ArrayList<>();

    /**
     * Leaves out a field or choice that is declared wrongly, alone.
     *
     * @param complete whether a text is there in every language
     */
    WidgetSettings(String module, List<WidgetField> declared, Predicate<Map<String, String>> complete) {
        for (WidgetField field : declared) {
            if (field == null || TemplateControl.missing(field.name()) || field.kind() == null
                    || find(field.name()) != null || !complete.test(field.label())
                    || field.hint() != null && !complete.test(field.hint())
                    || field.dependsOn() != null && !decides(find(field.dependsOn()))) {
                LOG.warnf("A widget field of module '%s' left out: incomplete, duplicate or a wrong dependency",
                        module);
                continue;
            }
            if (field.kind() != Kind.TOGGLE && field.choices() == null) {
                fields.add(field);
                continue;
            }
            List<Choice> choices = new ArrayList<>();
            Set<String> values = new HashSet<>();
            for (Choice choice : field.kind() == Kind.TOGGLE ? List.<Choice>of() : field.choices()) {
                if (choice != null && !TemplateControl.missing(choice.value()) && complete.test(choice.label())
                        && (field.dependsOn() == null || choice.availableFor() != null)
                        && values.add(choice.value())) {
                    choices.add(choice);
                } else {
                    LOG.warnf("A choice of the widget field '%s' of module '%s' left out: incomplete or duplicate",
                            field.name(), module);
                }
            }
            fields.add(new WidgetField(field.name(), field.kind(), field.label(), field.hint(), field.dependsOn(),
                    choices));
        }
    }

    private static boolean decides(WidgetField field) {
        return field != null && field.kind() == Kind.SINGLE && field.dependsOn() == null;
    }

    private WidgetField find(String name) {
        return fields.stream().filter(field -> field.name().equals(name)).findFirst().orElse(null);
    }

    /**
     * The value of every field: the guest's, else the start value, else the first
     * of a single choice or nothing. A field that depends on another one takes its
     * value from where that one has its own, or lines of one stop would be shown for
     * another. What is no longer offered does not count.
     */
    Map<String, List<String>> effective(Map<String, List<String>> start, Map<String, List<String>> guest) {
        return values(start, guest, false);
    }

    /**
     * The same for the guest to change, with what was chosen in a multiple choice but is
     * only offered with another value of the field it depends on: the lines of a stop without
     * data are not known, and would be lost with the change to another one.
     */
    Map<String, List<String>> toChooseFrom(Map<String, List<String>> start, Map<String, List<String>> guest) {
        return values(start, guest, true);
    }

    private Map<String, List<String>> values(Map<String, List<String>> start, Map<String, List<String>> guest,
            boolean withDormant) {
        Map<String, List<String>> values = new LinkedHashMap<>();
        Map<String, Map<String, List<String>>> takenFrom = new HashMap<>();
        for (WidgetField field : fields) {
            List<String> offered = withDormant && field.kind() == Kind.MULTIPLE && field.choices() != null
                    ? field.choices().stream().map(Choice::value).toList()
                    : offered(field, values);
            List<String> value = field.kind() == Kind.SINGLE ? offered.stream().limit(1).toList() : List.of();
            Map<String, List<String>> source = Map.of();
            for (Map<String, List<String>> candidate : field.dependsOn() == null
                    ? List.of(guest, start)
                    : List.of(takenFrom.get(field.dependsOn()))) {
                List<String> stored = candidate.get(field.name());
                if (stored == null) {
                    continue;
                }
                List<String> left = offered.stream().filter(stored::contains).toList();
                if (field.kind() != Kind.SINGLE || !left.isEmpty()) {
                    value = left;
                    source = candidate;
                    break;
                }
            }
            values.put(field.name(), value);
            takenFrom.put(field.name(), source);
        }
        return values;
    }

    /** Answers {@code 400} unless every value is offered and fits its field; a field may be left out. */
    void requireValid(Map<String, List<String>> values) {
        values.forEach((name, value) -> {
            WidgetField field = find(name);
            if (field == null) {
                throw ApiErrors.badRequest("validation-failed", "The widget has no such field");
            }
            if (value == null || value.stream().anyMatch(Objects::isNull)
                    || new HashSet<>(value).size() < value.size()) {
                throw ApiErrors.badRequest("validation-failed", field.name() + " must list each value once, not null");
            }
            List<String> offered = offered(field, values);
            if (!new HashSet<>(offered).containsAll(value)) {
                throw ApiErrors.badRequest("value-not-offered", field.name() + " has a value that is not offered"
                        + (field.dependsOn() == null ? "" : " with the one of " + field.dependsOn()));
            }
            if (field.kind() == Kind.SINGLE && value.size() != Math.min(1, offered.size())) {
                throw ApiErrors.badRequest("validation-failed", field.name() + " needs exactly one value");
            }
        });
    }

    /** What can be chosen, given the values of the other fields. */
    private static List<String> offered(WidgetField field, Map<String, List<String>> values) {
        if (field.kind() == Kind.TOGGLE) {
            return List.of(ON);
        }
        if (field.choices() == null) {
            return List.of();
        }
        List<String> decisive = field.dependsOn() == null ? null : values.get(field.dependsOn());
        return field.choices().stream()
                .filter(choice -> field.dependsOn() == null
                        || decisive != null && decisive.stream().anyMatch(choice.availableFor()::contains))
                .map(Choice::value)
                .toList();
    }

    List<WidgetFieldDto> toDtos() {
        return fields.stream()
                .map(field -> new WidgetFieldDto()
                        .name(field.name())
                        .kind(WidgetFieldDto.KindEnum.valueOf(field.kind().name()))
                        .label(field.label())
                        .hint(field.hint())
                        .dependsOn(field.dependsOn())
                        .choices(field.choices() == null ? null : field.choices().stream()
                                .map(choice -> new WidgetChoiceDto()
                                        .value(choice.value())
                                        .label(choice.label())
                                        .availableFor(field.dependsOn() == null ? null : choice.availableFor()))
                                .toList()))
                .toList();
    }
}

package de.gxp.modulehost.control;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import de.gxp.api.model.ApiErrorDetail;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.ModuleTexts;
import de.gxp.property.control.PropertyControl;
import de.gxp.text.control.TemplateControl;
import jakarta.enterprise.context.ApplicationScoped;

/** Control: the {@link ModuleTexts} rules. Messages name fields, never texts. */
@ApplicationScoped
public class ModuleTextControl implements ModuleTexts {

    private static final Set<String> SUPPORTED_LANGUAGES = Set.of("de", "en");

    private final PropertyControl propertyControl;
    private final TemplateControl templateControl;

    ModuleTextControl(PropertyControl propertyControl, TemplateControl templateControl) {
        this.propertyControl = propertyControl;
        this.templateControl = templateControl;
    }

    /** Whether a template a module brings along can be shown to every guest. */
    boolean usable(Map<String, String> texts) {
        return complete(texts) && SUPPORTED_LANGUAGES.stream().map(texts::get)
                .allMatch(text -> templateControl
                        .findInvalidPlaceholders(text, TemplateControl.ALL_PLACEHOLDERS).isEmpty());
    }

    /** The same for a text without placeholders. */
    boolean complete(Map<String, String> texts) {
        return texts != null && SUPPORTED_LANGUAGES.stream().map(texts::get).noneMatch(TemplateControl::missing);
    }

    @Override
    public void requireValid(Map<String, Map<String, String>> fields, int maxLength) {
        String mainLanguage = propertyControl.guestView().getMainLanguage().toString();
        List<ApiErrorDetail> placeholders = new ArrayList<>();
        fields.forEach((field, texts) -> {
            if (texts == null || !SUPPORTED_LANGUAGES.containsAll(texts.keySet())) {
                throw ApiErrors.badRequest("invalid-language-key",
                        field + " must map the language keys de and en to texts");
            }
            if (!texts.containsKey(mainLanguage)) {
                throw ApiErrors.badRequest("missing-main-language",
                        field + " needs a text in the main language '" + mainLanguage + "'");
            }
            texts.forEach((language, text) -> {
                // PostgreSQL's jsonb cannot hold U+0000
                if (text == null || text.isBlank() || text.length() > maxLength || text.indexOf('\0') >= 0) {
                    throw ApiErrors.badRequest("invalid-text",
                            field + "." + language + " must hold 1 to " + maxLength + " characters");
                }
                for (String placeholder : templateControl.findInvalidPlaceholders(text,
                        TemplateControl.ALL_PLACEHOLDERS)) {
                    placeholders.add(new ApiErrorDetail(field + "." + language + " uses " + placeholder)
                            .reference(placeholder));
                }
            });
        });
        if (!placeholders.isEmpty()) {
            throw ApiErrors.badRequest("unknown-placeholder",
                    "A text uses a placeholder that is unknown", placeholders);
        }
    }
}

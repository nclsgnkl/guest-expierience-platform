package de.gxp.modulespi;

import java.util.Map;

/** Save-time rules for a module's translated texts, implemented by the host. */
public interface ModuleTexts {

    /**
     * Answers {@code 400} unless every field (name to language-keyed templates)
     * uses only supported languages, carries the property's main language, has
     * no blank or oversized text and only known placeholders.
     */
    void requireValid(Map<String, Map<String, String>> fields, int maxLength);
}

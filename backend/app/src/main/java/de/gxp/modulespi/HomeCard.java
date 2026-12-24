package de.gxp.modulespi;

import java.util.Map;

/**
 * A card on the home screen.
 *
 * @param key         names the card within its module; stored with the manager's
 *                    choice, so it must not change
 * @param icon        a name the kiosk has registered
 * @param title       a template for each supported language, with the placeholders
 *                    of {@link ModuleContext#resolve}
 * @param description like {@code title}
 */
public record HomeCard(String key, String icon, Map<String, String> title, Map<String, String> description) {
}

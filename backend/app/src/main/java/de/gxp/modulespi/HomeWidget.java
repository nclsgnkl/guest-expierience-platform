package de.gxp.modulespi;

import java.util.Map;

/**
 * A widget on the home screen.
 *
 * @param key   names the widget within its module and the kiosk's component for
 *              it; stored with the manager's choice, so it must not change
 * @param title a template for each supported language, with the placeholders of
 *              {@link ModuleContext#resolve}
 */
public record HomeWidget(String key, Map<String, String> title) {
}

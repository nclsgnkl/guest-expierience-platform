package de.gxp.update.control;

import java.util.Optional;

import io.smallrye.config.ConfigMapping;
import io.smallrye.config.Secret;
import io.smallrye.config.WithParentName;

/**
 * The optional access token for a private manifest store. A mapping instead of
 * an injected property because {@link Secret} makes the configuration refuse
 * to hand out or print the value by its name. An empty value counts as not set.
 */
@ConfigMapping(prefix = "gxp.update.token")
interface UpdateToken {

    @WithParentName
    Optional<Secret<String>> value();
}

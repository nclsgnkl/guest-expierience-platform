package de.gxp.update.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.util.Map;

import org.junit.jupiter.api.Test;

import de.gxp.update.ManifestServer;
import io.smallrye.config.PropertiesConfigSource;
import io.smallrye.config.SmallRyeConfig;
import io.smallrye.config.SmallRyeConfigBuilder;

/** What a box gets from the shipped properties; every other test runs with the values of the profile {@code test}. */
class UpdateConfigTest {

    @Test
    void theChannelDecidesWhichKeysAreTrusted() throws IOException {
        assertEquals("update/stable-public-keys.pem", box(Map.of()).getRawValue("gxp.update.public-key-resource"));
        assertEquals("update/int-public-keys.pem",
                box(Map.of("GXP_UPDATE_CHANNEL", "int")).getRawValue("gxp.update.public-key-resource"));
    }

    @Test
    void theTokenGoesToGitHubOverHttpsOnlyAndAnEmptyOneIsNone() throws IOException {
        SmallRyeConfig box = box(Map.of("GXP_UPDATE_TOKEN", ""));
        assertEquals("api.github.com", box.getRawValue("gxp.update.token-host"));
        assertEquals("false", box.getRawValue("gxp.update.allow-plain-http"));
        assertTrue(box.getOptionalValue("gxp.update.token", String.class).isEmpty());
    }

    private static SmallRyeConfig box(Map<String, String> environment) throws IOException {
        return new SmallRyeConfigBuilder().addDefaultInterceptors()
                .withSources(new PropertiesConfigSource(ManifestServer.moduleRoot()
                        .resolve("src/main/resources/application.properties").toUri().toURL()))
                .withSources(new PropertiesConfigSource(environment, "environment", 300))
                .build();
    }
}

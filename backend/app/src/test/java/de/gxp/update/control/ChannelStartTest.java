package de.gxp.update.control;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.Map;

import org.eclipse.microprofile.config.ConfigProvider;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.update.ManifestServer;
import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;

/** A box on the channel int, started with a token but with an image that carries no key file. */
@QuarkusTest
@QuarkusTestResource(ManifestServer.class)
@TestProfile(ChannelStartTest.IntWithoutKeys.class)
class ChannelStartTest {

    private static final String TOKEN = "github_pat_START-MARKER";

    public static class IntWithoutKeys implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of("GXP_UPDATE_CHANNEL", "int", "GXP_UPDATE_TOKEN", TOKEN,
                    "gxp.update.public-key-resource", "update/does-not-exist.pem");
        }
    }

    @Test
    void theAppIsReadyAndReportsNoTrustedKeysWithoutARequest() {
        given().when().get("/api/system/ready").then().statusCode(200).body("status", equalTo("READY"));

        int before = ManifestServer.hits();
        given().header("Authorization", "Bearer " + ManagerFixtures.login())
                .when().post("/api/manager/updates/check").then().statusCode(200)
                .body("channel", equalTo("int"))
                .body("configured", equalTo(false))
                .body("lastCheckOutcome", equalTo("no-trusted-keys"))
                .body(not(containsString(TOKEN)));
        assertEquals(before, ManifestServer.hits());
    }

    @Test
    void theConfigurationDoesNotHandOutTheToken() {
        assertThrows(SecurityException.class, () -> ConfigProvider.getConfig().getValue("gxp.update.token", String.class));
    }
}

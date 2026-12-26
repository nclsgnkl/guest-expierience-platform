package de.gxp.device;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.startsWith;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;

/** {@code GET /api/pairing/ca} is public. Tests have no TLS material of their own. */
@QuarkusTest
class PairingCaTest {

    @ConfigProperty(name = "gxp.tls.ca-pem-path")
    Path caPem;

    @AfterEach
    void removeTheCa() throws IOException {
        Files.deleteIfExists(caPem);
    }

    @Test
    void withoutTlsMaterialTheCaEndpointAnswersAClearlyCoded404() {
        given()
                .when().get("/api/pairing/ca")
                .then().statusCode(404)
                .body("code", equalTo("ca-not-available"));
    }

    @Test
    void theCaIsSentAsACertificateThatDevicesOfferToInstall() throws IOException {
        Files.writeString(caPem, "the CA");
        // what a browser sends when it follows a link
        given().accept("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
                .when().get("/api/pairing/ca")
                .then().statusCode(200)
                .header("Content-Type", startsWith("application/x-x509-ca-cert"))
                .body(equalTo("the CA"));
    }
}

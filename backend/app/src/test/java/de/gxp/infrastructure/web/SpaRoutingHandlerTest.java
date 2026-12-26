package de.gxp.infrastructure.web;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.endsWith;
import static org.hamcrest.Matchers.not;

import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;

/**
 * Deep links of the two bundled apps, against the fixtures
 * {@code META-INF/resources/index.html} and {@code META-INF/resources/manage/index.html}.
 */
@QuarkusTest
class SpaRoutingHandlerTest {

    private static final String MARKER = "gxp-spa-test-fixture";
    private static final String MANAGER_MARKER = "gxp-manager-test-fixture";

    @Test
    void guestDeepLinkServesIndexHtml() {
        given().header("Accept", "text/html")
                .when().get("/einstellungen")
                .then().statusCode(200)
                .header("Cache-Control", containsString("no-cache"))
                .body(containsString(MARKER));
    }

    @Test
    void nestedDeepLinkServesIndexHtmlToo() {
        given().header("Accept", "text/html")
                .when().get("/some/future/route")
                .then().statusCode(200)
                .body(containsString(MARKER));
    }

    @Test
    void unknownApiPathKeepsAnsweringAsTheApi_neverHtml() {
        given().header("Accept", "text/html")
                .when().get("/api/nonsense")
                .then().statusCode(404)
                .body(not(containsString(MARKER)));
    }

    @Test
    void realApiBehaviorIsByteForByteUntouched() {
        // Anonymous guest call: the API's own 401 challenge, not the app shell.
        given().header("Accept", "application/json")
                .when().get("/api/guest/content")
                .then().statusCode(401)
                .body(not(containsString(MARKER)));
        // Even an html-only Accept gets the API's own answer (REST's 406
        // content negotiation) — never the rewritten app shell.
        given().header("Accept", "text/html")
                .when().get("/api/guest/content")
                .then().statusCode(406)
                .body(not(containsString(MARKER)));
    }

    @Test
    void managementPathsAreNeverRewritten() {
        // No health extension is installed, so /q/health is a genuine 404 —
        // which is exactly the proof: a dot-less, html-accepting GET under
        // /q/ did NOT become the app shell.
        given().header("Accept", "text/html")
                .when().get("/q/health")
                .then().statusCode(404)
                .body(not(containsString(MARKER)));
    }

    @Test
    void managerStartAndDeepLinksServeTheManagerApp() {
        for (String path : new String[] {"/manage/", "/manage/rooms", "/manage/some/future/route"}) {
            given().header("Accept", "text/html")
                    .when().get(path)
                    .then().statusCode(200)
                    .body(containsString(MANAGER_MARKER));
        }
    }

    @Test
    void managerDeepLinkIsNotCached() {
        given().header("Accept", "text/html")
                .when().get("/manage/rooms")
                .then().header("Cache-Control", containsString("no-cache"));
    }

    @Test
    void managerWithoutTrailingSlashRedirects() {
        given().header("Accept", "text/html").redirects().follow(false)
                .when().get("/manage")
                .then().statusCode(302)
                .header("Location", endsWith("/manage/"));
    }

    @Test
    void aMissingManagerFileStaysNotFound() {
        given().header("Accept", "text/html")
                .when().get("/manage/main-OLD.js")
                .then().statusCode(404)
                .body(not(containsString(MANAGER_MARKER)));
    }

    @Test
    void aPathThatOnlyStartsLikeTheManagerIsTheGuestApp() {
        given().header("Accept", "text/html")
                .when().get("/management")
                .then().statusCode(200)
                .body(containsString(MARKER));
    }

    @Test
    void exactApiRootIsNeverRewritten() {
        given().header("Accept", "text/html")
                .when().get("/api")
                .then().statusCode(404)
                .body(not(containsString(MARKER)));
    }

    @Test
    void exactManagementRootIsNeverRewritten() {
        given().header("Accept", "text/html")
                .when().get("/q")
                .then().statusCode(404)
                .body(not(containsString(MARKER)));
    }

    @Test
    void dottedPathsFallThroughToRealFilesOrRealNotFound() {
        given().header("Accept", "text/html")
                .when().get("/logo.png")
                .then().statusCode(404)
                .body(not(containsString(MARKER)));
    }

    @Test
    void nonHtmlAcceptFallsThrough() {
        given().header("Accept", "application/json")
                .when().get("/einstellungen")
                .then().statusCode(404)
                .body(not(containsString(MARKER)));
    }
}

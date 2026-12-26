package de.gxp.modules.surroundings.control;

import static io.restassured.RestAssured.given;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;

import javax.imageio.ImageIO;

/** Uploaded images for tests; they go with {@code delete from asset where kind = 'PLACE'}. */
final class PlaceImages {

    private PlaceImages() {
    }

    static int upload(String token) {
        return upload(token, "PLACE");
    }

    static int upload(String token, String kind) {
        ByteArrayOutputStream png = new ByteArrayOutputStream();
        try {
            ImageIO.write(new BufferedImage(4, 4, BufferedImage.TYPE_INT_RGB), "png", png);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return given().header("Authorization", "Bearer " + token).contentType("image/png").body(png.toByteArray())
                .when().post("/api/manager/assets?kind=" + kind).then().statusCode(201).extract().path("id");
    }
}

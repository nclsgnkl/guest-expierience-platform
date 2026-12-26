package de.gxp.asset.control;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.color.ColorSpace;
import java.awt.color.ICC_Profile;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.zip.CRC32;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import de.gxp.asset.control.ImageProcessor.ProcessedImage;

class ImageProcessorTest {

    private static final String SECRET = "GPS 47.123 N 11.456 E";

    /** Per orientation the corners of the stored file that show, upright, red, green, blue, white. */
    @ParameterizedTest
    @CsvSource({"1,RGBW", "2,GRWB", "3,WBGR", "4,BWRG", "5,RBGW", "6,GWRB", "7,WGBR", "8,BRWG"})
    void aPhotoIsStoredUpright(int orientation, String corners) throws IOException {
        boolean onItsSide = orientation >= 5;
        BufferedImage asTaken = corners(onItsSide ? 40 : 80, onItsSide ? 80 : 40, corners);
        for (ByteOrder order : new ByteOrder[] {ByteOrder.LITTLE_ENDIAN, ByteOrder.BIG_ENDIAN}) {
            byte[] exif = exif(orientation, order);
            assertUpright(ImageProcessor.process(withSegment(encode(asTaken, "jpeg"), 0xE1, exif("Exif\0\0", exif)),
                    "jpeg", 100), 80, 40);
            assertUpright(ImageProcessor.process(withChunk(encode(asTaken, "png"), "eXIf", exif), "png", 100), 80, 40);
        }
    }

    @Test
    void aLargePhotoIsTurnedAndDownscaled() throws IOException {
        byte[] photo = withSegment(encode(corners(300, 400, "GWRB"), "jpeg"), 0xE1,
                exif("Exif\0\0", exif(6, ByteOrder.BIG_ENDIAN)));
        assertUpright(ImageProcessor.process(photo, "jpeg", 200), 200, 150);
    }

    /** 48 megapixels, which the box does not decode in full. */
    @Test
    void thePhotoOfAPhoneBecomesAnImageAndAThumbnailOfItsProportions() throws IOException {
        byte[] photo = withSegment(encode(corners(8064, 6048, "GWRB"), "jpeg"), 0xE1,
                exif("Exif\0\0", exif(6, ByteOrder.BIG_ENDIAN)));
        ProcessedImage stored = ImageProcessor.process(photo, "jpeg", 2560);
        assertUpright(stored, 1920, 2560);
        BufferedImage thumbnail = ImageIO.read(new ByteArrayInputStream(stored.thumbnail()));
        assertEquals(240, thumbnail.getWidth());
        assertEquals(320, thumbnail.getHeight());
    }

    @Test
    void theThumbnailOfALogoStaysTransparentHoweverNarrowItIs() throws IOException {
        byte[] logo = encode(new BufferedImage(2000, 3, BufferedImage.TYPE_INT_ARGB), "png");
        BufferedImage thumbnail = ImageIO.read(new ByteArrayInputStream(
                ImageProcessor.process(logo, "png", 2560).thumbnail()));
        assertEquals(320, thumbnail.getWidth());
        assertEquals(1, thumbnail.getHeight());
        assertEquals(0, thumbnail.getRGB(160, 0));
    }

    @Test
    void aJpegLosesItsMetadataButNoQuality() throws IOException {
        byte[] plain = encode(corners(80, 40, "RGBW"), "jpeg");
        byte[] upload = withSegment(plain, 0xE1, exif("Exif\0\0", exif(1, ByteOrder.BIG_ENDIAN)));
        upload = withSegment(upload, 0xE1, bytes("http://ns.adobe.com/xap/1.0/\0" + SECRET));
        upload = withSegment(upload, 0xE2, bytes("MPF\0" + SECRET));
        upload = withSegment(upload, 0xED, bytes("Photoshop 3.0\0" + SECRET));
        upload = withSegment(upload, 0xFE, bytes(SECRET));
        upload = concat(upload, plain, bytes(SECRET)); // a further picture after the first

        assertArrayEquals(plain, ImageProcessor.process(upload, "jpeg", 100).bytes());
    }

    /** Kept with the bytes, applied where the pixels are written anew. */
    @Test
    void aColourProfileStillCounts() throws IOException {
        BufferedImage grey = new BufferedImage(80, 40, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = grey.createGraphics();
        g.setColor(new Color(55, 55, 55));
        g.fillRect(0, 0, 80, 40);
        g.dispose();
        byte[] profile = concat(bytes("ICC_PROFILE\0\1\1"),
                ICC_Profile.getInstance(ColorSpace.CS_LINEAR_RGB).getData());
        byte[] upload = withSegment(encode(grey, "jpeg"), 0xE2, profile);
        assertArrayEquals(upload, ImageProcessor.process(upload, "jpeg", 100).bytes());

        byte[] turned = withSegment(upload, 0xE1, exif("Exif\0\0", exif(6, ByteOrder.BIG_ENDIAN)));
        for (int maxEdge : new int[] {100, 50}) {
            int red = new Color(decode(ImageProcessor.process(turned, "jpeg", maxEdge)).getRGB(5, 5)).getRed();
            assertEquals(128, red, 3); // 55 in linear light
        }
    }

    @Test
    void aPngLosesItsMetadataAndKeepsItsTransparency() throws IOException {
        BufferedImage image = new BufferedImage(80, 40, BufferedImage.TYPE_INT_ARGB);
        image.setRGB(3, 4, 0x80FF0000);
        byte[] plain = encode(image, "png");
        byte[] upload = withChunk(withChunk(plain, "iTXt", bytes(SECRET)), "tIME", new byte[7]);
        assertArrayEquals(plain, ImageProcessor.process(concat(upload, bytes(SECRET)), "png", 100).bytes());

        ProcessedImage turned = ImageProcessor.process(
                withChunk(plain, "eXIf", exif(3, ByteOrder.BIG_ENDIAN)), "png", 100);
        BufferedImage stored = decode(turned);
        assertEquals(0x80FF0000, stored.getRGB(76, 35));
        assertEquals(0, stored.getRGB(3, 4) >>> 24);
    }

    /** Each a TIFF block that lies about itself. */
    @ParameterizedTest
    @ValueSource(strings = {
        "", "4D4D", "4D4D002A", "4D4D002AFFFFFFFF", "4D4D002A7FFFFFFF", "4D4D002A00000008FFFF",
        "4D4D002A00000000", "4D4D002A00000008000101120003", "4D4D002A000000080001011200030000000100090000",
        "4D4D002A00000008000101120004FFFFFFFFFFFFFFFF", "58580000000000080001"})
    void brokenExifIsDroppedAndTheImageStored(String hex) throws IOException {
        byte[] broken = java.util.HexFormat.of().parseHex(hex);
        byte[] jpeg = encode(corners(80, 40, "RGBW"), "jpeg");
        assertArrayEquals(jpeg, ImageProcessor.process(
                withSegment(jpeg, 0xE1, exif("Exif\0\0", broken)), "jpeg", 100).bytes());
        byte[] png = encode(corners(80, 40, "RGBW"), "png");
        assertArrayEquals(png, ImageProcessor.process(withChunk(png, "eXIf", broken), "png", 100).bytes());
    }

    /** Decoders forgive a missing end; what cannot be taken apart is compressed anew, never stored as it came. */
    @Test
    void aFileOfUnclearStructureLosesItsMetadataToo() throws IOException {
        byte[] jpeg = withSegment(encode(corners(80, 40, "RGBW"), "jpeg"), 0xE1, bytes("Exif\0\0" + SECRET));
        ProcessedImage stored = ImageProcessor.process(Arrays.copyOf(jpeg, jpeg.length - 2), "jpeg", 100);
        assertFalse(new String(stored.bytes(), StandardCharsets.ISO_8859_1).contains(SECRET));
        assertUpright(stored, 80, 40);
    }

    private static void assertUpright(ProcessedImage stored, int width, int height) throws IOException {
        BufferedImage image = decode(stored);
        assertEquals(width, image.getWidth());
        assertEquals(height, image.getHeight());
        assertEquals(width, stored.width());
        assertEquals(height, stored.height());
        assertCorners(image);
        assertCorners(ImageIO.read(new ByteArrayInputStream(stored.thumbnail())));
        String file = new String(stored.bytes(), StandardCharsets.ISO_8859_1);
        assertFalse(file.contains("Exif") || file.contains("eXIf"));
    }

    private static void assertCorners(BufferedImage image) {
        int width = image.getWidth();
        int height = image.getHeight();
        assertColour(Color.RED, image.getRGB(1, 1));
        assertColour(Color.GREEN, image.getRGB(width - 2, 1));
        assertColour(Color.BLUE, image.getRGB(1, height - 2));
        assertColour(Color.WHITE, image.getRGB(width - 2, height - 2));
    }

    private static void assertColour(Color expected, int actual) {
        Color colour = new Color(actual);
        assertTrue(Math.abs(expected.getRed() - colour.getRed()) < 40
                && Math.abs(expected.getGreen() - colour.getGreen()) < 40
                && Math.abs(expected.getBlue() - colour.getBlue()) < 40, "expected " + expected + ", got " + colour);
    }

    /** Four areas, given from the top left to the bottom right. */
    private static BufferedImage corners(int width, int height, String colours) {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        for (int i = 0; i < 4; i++) {
            g.setColor(switch (colours.charAt(i)) {
                case 'R' -> Color.RED;
                case 'G' -> Color.GREEN;
                case 'B' -> Color.BLUE;
                default -> Color.WHITE;
            });
            g.fillRect(i % 2 * width / 2, i / 2 * height / 2, width / 2, height / 2);
        }
        g.dispose();
        return image;
    }

    private static byte[] exif(int orientation, ByteOrder order) {
        return ByteBuffer.allocate(26 + SECRET.length()).order(order)
                .put(bytes(order == ByteOrder.LITTLE_ENDIAN ? "II" : "MM")).putShort((short) 42).putInt(8)
                .putShort((short) 1)
                .putShort((short) 0x0112).putShort((short) 3).putInt(1).putShort((short) orientation).putShort((short) 0)
                .putInt(0).put(bytes(SECRET)).array();
    }

    private static byte[] exif(String head, byte[] tiff) {
        return concat(bytes(head), tiff);
    }

    private static byte[] withSegment(byte[] jpeg, int marker, byte[] data) {
        byte[] head = {jpeg[0], jpeg[1]};
        int firstEnd = 2;
        if ((jpeg[3] & 0xFF) == 0xE0) { // JFIF comes first
            firstEnd = 4 + ((jpeg[4] & 0xFF) << 8 | jpeg[5] & 0xFF);
            head = Arrays.copyOf(jpeg, firstEnd);
        }
        int length = data.length + 2;
        return concat(head, new byte[] {(byte) 0xFF, (byte) marker, (byte) (length >> 8), (byte) length}, data,
                Arrays.copyOfRange(jpeg, firstEnd, jpeg.length));
    }

    private static byte[] withChunk(byte[] png, String type, byte[] data) {
        CRC32 crc = new CRC32();
        crc.update(bytes(type));
        crc.update(data);
        int afterHeader = 33;
        return concat(Arrays.copyOf(png, afterHeader),
                ByteBuffer.allocate(data.length + 12).putInt(data.length).put(bytes(type)).put(data)
                        .putInt((int) crc.getValue()).array(),
                Arrays.copyOfRange(png, afterHeader, png.length));
    }

    private static byte[] bytes(String text) {
        return text.getBytes(StandardCharsets.ISO_8859_1);
    }

    private static byte[] concat(byte[]... parts) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (byte[] part : parts) {
            out.writeBytes(part);
        }
        return out.toByteArray();
    }

    private static byte[] encode(BufferedImage image, String format) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, format, out);
        return out.toByteArray();
    }

    private static BufferedImage decode(ProcessedImage image) throws IOException {
        return ImageIO.read(new ByteArrayInputStream(image.bytes()));
    }
}

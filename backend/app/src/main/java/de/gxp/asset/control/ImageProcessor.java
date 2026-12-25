package de.gxp.asset.control;

import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Iterator;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;

/**
 * JDK-only image pipeline: content-type verification by decoding, removal of
 * all metadata, turning photos upright and downscaling of anything over the given
 * longest edge. PNG and JPEG only: both are ImageIO-verifiable; SVG is a
 * stored-XSS vector and WebP has no JDK decoder.
 */
final class ImageProcessor {

    private static final float QUALITY_DOWNSCALED = 0.85f;
    /** Nothing hides the traces of the second compression here. */
    private static final float QUALITY_SAME_SIZE = 0.95f;

    /** The stored form of an accepted upload. */
    record ProcessedImage(byte[] bytes, int width, int height, String sha256) {
    }

    private ImageProcessor() {
    }

    /**
     * ImageIO's format name for the bytes ("png"/"JPEG"/…), or {@code null}
     * when no reader recognizes them.
     */
    static String detectFormat(byte[] bytes) {
        try (ImageInputStream stream = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(stream);
            if (!readers.hasNext()) {
                return null;
            }
            return readers.next().getFormatName().toLowerCase();
        } catch (IOException e) {
            return null;
        }
    }

    /**
     * Compresses anew only what must be turned or downscaled, or whose metadata
     * cannot be cut out; the hash, size and dimensions are those of the stored bytes.
     *
     * @param formatName "png" or "jpeg"
     * @return the stored image, or {@code null} when the bytes do not decode
     */
    static ProcessedImage process(byte[] uploadedBytes, String formatName, int maxEdge) throws IOException {
        ImageMetadata.Cleaned cleaned = ImageMetadata.remove(uploadedBytes, formatName);
        BufferedImage image = ImageIO.read(new ByteArrayInputStream(
                cleaned.bytes() == null ? uploadedBytes : cleaned.bytes()));
        if (image == null) {
            return null;
        }
        int longestEdge = Math.max(image.getWidth(), image.getHeight());
        boolean fits = longestEdge <= maxEdge;
        if (fits && cleaned.orientation() == ImageMetadata.UPRIGHT && cleaned.bytes() != null) {
            return new ProcessedImage(cleaned.bytes(), image.getWidth(), image.getHeight(),
                    sha256Hex(cleaned.bytes()));
        }
        double scale = fits ? 1 : (double) maxEdge / longestEdge;
        int width = Math.max(1, (int) Math.round(image.getWidth() * scale));
        int height = Math.max(1, (int) Math.round(image.getHeight() * scale));
        boolean onItsSide = cleaned.orientation() >= 5;

        boolean png = "png".equals(formatName);
        BufferedImage upright = new BufferedImage(onItsSide ? height : width, onItsSide ? width : height,
                png ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = upright.createGraphics();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, fits
                    ? RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR
                    : RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            graphics.transform(turnUpright(cleaned.orientation(), width, height));
            graphics.drawImage(image, 0, 0, width, height, null);
        } finally {
            graphics.dispose();
        }
        byte[] stored = png ? encodePng(upright) : encodeJpeg(upright, fits ? QUALITY_SAME_SIZE : QUALITY_DOWNSCALED);
        return new ProcessedImage(stored, upright.getWidth(), upright.getHeight(), sha256Hex(stored));
    }

    /** For an image of this size with this EXIF orientation. */
    private static AffineTransform turnUpright(int orientation, int width, int height) {
        return switch (orientation) {
            case 2 -> new AffineTransform(-1, 0, 0, 1, width, 0);
            case 3 -> new AffineTransform(-1, 0, 0, -1, width, height);
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, height);
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> new AffineTransform(0, 1, -1, 0, height, 0);
            case 7 -> new AffineTransform(0, -1, -1, 0, height, width);
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, width);
            default -> new AffineTransform();
        };
    }

    private static byte[] encodePng(BufferedImage image) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }

    private static byte[] encodeJpeg(BufferedImage image, float quality) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ImageWriteParam param = writer.getDefaultWriteParam();
        param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
        param.setCompressionQuality(quality);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ImageOutputStream stream = ImageIO.createImageOutputStream(out)) {
            writer.setOutput(stream);
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return out.toByteArray();
    }

    static String sha256Hex(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}

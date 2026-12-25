package de.gxp.asset.control;

import java.io.ByteArrayOutputStream;
import java.nio.BufferUnderflowException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Set;

/**
 * What a PNG or JPEG file carries besides its pixels. Works on the bytes, so that
 * an image needs no second lossy compression to lose its metadata. Kept is only
 * what decoders need for the right picture, colour profile included; also dropped
 * is whatever follows the end of the image, where phones put further pictures and
 * videos with metadata of their own.
 */
final class ImageMetadata {

    static final int UPRIGHT = 1;

    /**
     * @param bytes       the file without metadata, or {@code null} when its
     *                    structure is not understood
     * @param orientation as in EXIF, 1 to 8; {@link #UPRIGHT} when unknown
     */
    record Cleaned(byte[] bytes, int orientation) {
    }

    private static final byte[] PNG_SIGNATURE = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};
    private static final Set<String> PNG_KEPT = Set.of("IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB",
            "iCCP", "cICP", "sBIT", "bKGD", "pHYs", "acTL", "fcTL", "fdAT");

    private static final byte[] EXIF = ascii("Exif\0\0");
    private static final byte[] JFIF = ascii("JFIF\0");
    private static final byte[] ICC = ascii("ICC_PROFILE\0");
    private static final byte[] ADOBE = ascii("Adobe");
    private static final int JFIF_BYTES_BEFORE_THUMBNAIL = 12;
    private static final int ADOBE_BYTES = 12;

    private static final int TAG_ORIENTATION = 0x0112;
    private static final int TYPE_SHORT = 3;
    private static final int IFD_ENTRY_BYTES = 12;

    private ImageMetadata() {
    }

    static Cleaned remove(byte[] file, String formatName) {
        ByteArrayOutputStream kept = new ByteArrayOutputStream(file.length);
        int[] orientation = {0};
        boolean complete;
        try {
            complete = "png".equals(formatName) ? png(file, kept, orientation) : jpeg(file, kept, orientation);
        } catch (IndexOutOfBoundsException e) {
            complete = false; // cut off
        }
        return new Cleaned(complete ? kept.toByteArray() : null, orientation[0] == 0 ? UPRIGHT : orientation[0]);
    }

    private static boolean png(byte[] file, ByteArrayOutputStream kept, int[] orientation) {
        kept.write(file, 0, PNG_SIGNATURE.length);
        int at = PNG_SIGNATURE.length;
        while (true) {
            int length = ByteBuffer.wrap(file).getInt(at);
            if (length < 0 || length > file.length - at - 12) {
                return false;
            }
            String type = new String(file, at + 4, 4, StandardCharsets.ISO_8859_1);
            if (PNG_KEPT.contains(type)) {
                kept.write(file, at, length + 12);
            } else if ("eXIf".equals(type) && orientation[0] == 0) {
                orientation[0] = orientationOf(file, at + 8, length);
            }
            if ("IEND".equals(type)) {
                return true;
            }
            at += length + 12;
        }
    }

    private static boolean jpeg(byte[] file, ByteArrayOutputStream kept, int[] orientation) {
        kept.write(file, 0, 2);
        int at = 2;
        while (true) {
            if (unsigned(file, at) != 0xFF) {
                return false;
            }
            int marker = unsigned(file, at + 1);
            if (marker == 0xFF) { // padding
                at++;
                continue;
            }
            if (marker == 0xD9) {
                kept.write(file, at, 2);
                return true;
            }
            int length = unsigned(file, at + 2) << 8 | unsigned(file, at + 3);
            int data = at + 4;
            int end = at + 2 + length;
            if (length < 2 || end > file.length) {
                return false;
            }
            if (marker >= 0xC0 && marker <= 0xCF || marker >= 0xDA && marker <= 0xDF) {
                if (marker == 0xDA) {
                    end = endOfScan(file, end);
                }
                kept.write(file, at, end - at);
            } else if (marker == 0xE0 && startsWith(file, data, end, JFIF)
                    && end - data >= JFIF_BYTES_BEFORE_THUMBNAIL + 2) {
                segment(kept, marker, file, data, JFIF_BYTES_BEFORE_THUMBNAIL, 2);
            } else if (marker == 0xE2 && startsWith(file, data, end, ICC)) {
                kept.write(file, at, end - at);
            } else if (marker == 0xEE && startsWith(file, data, end, ADOBE) && end - data >= ADOBE_BYTES) {
                segment(kept, marker, file, data, ADOBE_BYTES, 0);
            } else if (marker == 0xE1 && startsWith(file, data, end, EXIF) && orientation[0] == 0) {
                orientation[0] = orientationOf(file, data + EXIF.length, end - data - EXIF.length);
            }
            at = end;
        }
    }

    /** Writes the first {@code length} bytes at {@code from} as a segment of their own, then zeros. */
    private static void segment(ByteArrayOutputStream kept, int marker, byte[] file, int from, int length,
            int zeros) {
        kept.write(0xFF);
        kept.write(marker);
        kept.write(0);
        kept.write(2 + length + zeros);
        kept.write(file, from, length);
        kept.write(new byte[zeros], 0, zeros);
    }

    /** Where the next marker is that ends the compressed data. */
    private static int endOfScan(byte[] file, int from) {
        int at = from;
        while (true) {
            if (file[at] == (byte) 0xFF) {
                int next = unsigned(file, at + 1);
                if (next != 0 && next != 0xFF && (next < 0xD0 || next > 0xD7)) {
                    return at;
                }
            }
            at++;
        }
    }

    /** 0: unknown. Follows no offset but that of the first directory. */
    private static int orientationOf(byte[] file, int from, int length) {
        try {
            ByteBuffer tiff = ByteBuffer.wrap(file, from, length).slice();
            byte first = tiff.get(0);
            if (first != tiff.get(1) || first != 'I' && first != 'M') {
                return 0;
            }
            tiff.order(first == 'I' ? ByteOrder.LITTLE_ENDIAN : ByteOrder.BIG_ENDIAN);
            int directory = tiff.getInt(4);
            int entries = Short.toUnsignedInt(tiff.getShort(directory));
            for (int i = 0; i < entries; i++) {
                int entry = directory + 2 + i * IFD_ENTRY_BYTES;
                if (Short.toUnsignedInt(tiff.getShort(entry)) == TAG_ORIENTATION) {
                    int value = tiff.getShort(entry + 8);
                    return tiff.getShort(entry + 2) == TYPE_SHORT && value >= 1 && value <= 8 ? value : 0;
                }
            }
            return 0;
        } catch (IndexOutOfBoundsException | BufferUnderflowException e) {
            return 0;
        }
    }

    private static boolean startsWith(byte[] file, int from, int to, byte[] prefix) {
        return to - from >= prefix.length
                && Arrays.equals(file, from, from + prefix.length, prefix, 0, prefix.length);
    }

    private static int unsigned(byte[] file, int at) {
        return file[at] & 0xFF;
    }

    private static byte[] ascii(String text) {
        return text.getBytes(StandardCharsets.US_ASCII);
    }
}

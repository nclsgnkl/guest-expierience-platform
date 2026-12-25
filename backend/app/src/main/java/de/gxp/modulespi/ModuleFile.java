package de.gxp.modulespi;

/**
 * @param data as it is sent
 * @param gzip whether {@code data} is compressed with gzip; the browser unpacks it
 */
public record ModuleFile(byte[] data, String mediaType, boolean gzip) {
}

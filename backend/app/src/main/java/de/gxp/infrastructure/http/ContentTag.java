package de.gxp.infrastructure.http;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.MapperFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;

import de.gxp.api.model.DeviceDto;

/**
 * The ETag of something a manager edits, calculated from its content, and the check of
 * an {@code If-Match}. {@link ContentTagFilter} sends it with the answer.
 */
public final class ContentTag {

    private static final ObjectMapper MAPPER = JsonMapper.builder()
            .addModule(new JavaTimeModule())
            .enable(MapperFeature.SORT_PROPERTIES_ALPHABETICALLY)
            .enable(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS)
            .build();

    private ContentTag() {
    }

    /** The tag with its quotes, as it stands in the header. */
    public static String of(Object content) {
        // a screen reports every minute, and only its name is edited
        Object edited = content instanceof DeviceDto device ? device.getName() : content;
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(MAPPER.writeValueAsBytes(edited));
            return '"' + HexFormat.of().formatHex(hash) + '"';
        } catch (JsonProcessingException e) {
            // without the cause: its message may quote the content
            throw new IllegalStateException("No tag for " + content.getClass().getSimpleName());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    /**
     * Answers {@code 412} unless {@code ifMatch} names the stored content. Only certain
     * inside the transaction that writes, with the row already locked: otherwise two
     * writers can both pass.
     *
     * @param ifMatch the header, null when it was not sent: then everything passes
     */
    public static void requireMatch(String ifMatch, Object stored) {
        if (ifMatch == null || ifMatch.isBlank() || ifMatch.strip().equals("*")) {
            return;
        }
        String current = of(stored);
        for (String tag : ifMatch.split(",")) {
            if (tag.strip().equals(current)) {
                return;
            }
        }
        throw ApiErrors.preconditionFailed("changed-meanwhile", "Somebody else saved in the meantime");
    }
}

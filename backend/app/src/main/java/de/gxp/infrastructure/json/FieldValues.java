package de.gxp.infrastructure.json;

import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

/** Values by field as a column holds them: {@code {"<field>": ["<value>", ...]}}. */
public final class FieldValues {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private FieldValues() {
    }

    public static Map<String, List<String>> read(String json) {
        try {
            return MAPPER.readValue(json, new TypeReference<Map<String, List<String>>>() {
            });
        } catch (JsonProcessingException e) {
            // without the cause: its message can quote the values
            throw new IllegalStateException("stored field values cannot be read");
        }
    }

    public static String write(Map<String, List<String>> values) {
        try {
            return MAPPER.writeValueAsString(values);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("field values cannot be written");
        }
    }
}

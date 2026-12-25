package de.gxp.modules.umgebung.control;

import java.io.IOException;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.deser.DeserializationProblemHandler;
import com.fasterxml.jackson.databind.exc.UnrecognizedPropertyException;

import de.gxp.api.model.UmgebungAdditionDto;
import de.gxp.api.model.UmgebungExtrasDto;
import de.gxp.api.model.UmgebungPlaceDto;
import io.quarkus.jackson.ObjectMapperCustomizer;
import jakarta.inject.Singleton;

/**
 * What the generated types of this module cannot say themselves. An addition
 * refuses every property it does not have, instead of dropping it in silence:
 * whoever sends a name with it expects it to count. That holds for stored content
 * too, so a property removed later needs a new {@code schemaVersion}.
 */
@Singleton
class UmgebungJson implements ObjectMapperCustomizer {

    /** There may be a thousand of them in one answer. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private interface WithoutUnknown {
    }

    @Override
    public void customize(ObjectMapper mapper) {
        mapper.addMixIn(UmgebungPlaceDto.class, WithoutUnknown.class);
        mapper.addHandler(new DeserializationProblemHandler() {
            @Override
            public boolean handleUnknownProperty(DeserializationContext context, JsonParser parser,
                    JsonDeserializer<?> deserializer, Object target, String property) throws IOException {
                if (target instanceof UmgebungAdditionDto || target instanceof UmgebungExtrasDto) {
                    throw UnrecognizedPropertyException.from(parser, target, property, null);
                }
                return false;
            }
        });
    }
}

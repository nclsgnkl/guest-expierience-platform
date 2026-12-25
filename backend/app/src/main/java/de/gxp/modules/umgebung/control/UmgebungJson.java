package de.gxp.modules.umgebung.control;

import java.io.IOException;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.deser.DeserializationProblemHandler;
import com.fasterxml.jackson.databind.exc.UnrecognizedPropertyException;

import de.gxp.api.model.UmgebungAdoptedPlaceDto;
import de.gxp.api.model.UmgebungExtrasDto;
import io.quarkus.jackson.ObjectMapperCustomizer;
import jakarta.inject.Singleton;

/**
 * What the generated types of this module cannot say themselves. An adopted place
 * refuses every property it does not have, instead of dropping it in silence:
 * whoever sends a name with it expects it to count. That holds for stored content
 * too, so a property removed later needs a migration or a new {@code schemaVersion}.
 */
@Singleton
class UmgebungJson implements ObjectMapperCustomizer {

    @Override
    public void customize(ObjectMapper mapper) {
        mapper.addHandler(new DeserializationProblemHandler() {
            @Override
            public boolean handleUnknownProperty(DeserializationContext context, JsonParser parser,
                    JsonDeserializer<?> deserializer, Object target, String property) throws IOException {
                if (target instanceof UmgebungAdoptedPlaceDto || target instanceof UmgebungExtrasDto) {
                    throw UnrecognizedPropertyException.from(parser, target, property, null);
                }
                return false;
            }
        });
    }
}

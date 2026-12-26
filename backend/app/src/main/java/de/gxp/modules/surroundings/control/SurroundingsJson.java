package de.gxp.modules.surroundings.control;

import java.io.IOException;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.deser.DeserializationProblemHandler;
import com.fasterxml.jackson.databind.exc.UnrecognizedPropertyException;

import de.gxp.api.model.SurroundingsAdoptedPlaceDto;
import de.gxp.api.model.SurroundingsExtrasDto;
import de.gxp.api.model.SurroundingsModuleContentDto;
import io.quarkus.jackson.ObjectMapperCustomizer;
import jakarta.inject.Singleton;

/**
 * What the generated types of this module cannot say themselves. The settings and an
 * adopted place refuse every property they do not have, instead of dropping it in
 * silence: whoever sends a name with a place expects it to count, and a misspelt list
 * would empty the stored one. That holds for stored content
 * too, so a property removed later needs a migration or a new {@code schemaVersion}.
 */
@Singleton
class SurroundingsJson implements ObjectMapperCustomizer {

    @Override
    public void customize(ObjectMapper mapper) {
        mapper.addHandler(new DeserializationProblemHandler() {
            @Override
            public boolean handleUnknownProperty(DeserializationContext context, JsonParser parser,
                    JsonDeserializer<?> deserializer, Object target, String property) throws IOException {
                if (target instanceof SurroundingsModuleContentDto || target instanceof SurroundingsAdoptedPlaceDto
                        || target instanceof SurroundingsExtrasDto) {
                    throw UnrecognizedPropertyException.from(parser, target, property, null);
                }
                return false;
            }
        });
    }
}

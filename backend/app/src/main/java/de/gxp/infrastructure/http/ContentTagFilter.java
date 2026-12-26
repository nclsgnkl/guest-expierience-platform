package de.gxp.infrastructure.http;

import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.List;
import java.util.Set;

import de.gxp.api.model.ActionCardDto;
import de.gxp.api.model.DeviceDto;
import de.gxp.api.model.MenuItemConfigEntryDto;
import de.gxp.api.model.PropertyDto;
import de.gxp.api.model.RoomCardsDto;
import de.gxp.api.model.RoomDto;
import de.gxp.api.model.RoomWidgetsDto;
import de.gxp.api.model.StayDto;
import de.gxp.api.model.WidgetConfigDto;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.container.ContainerResponseContext;
import jakarta.ws.rs.container.ContainerResponseFilter;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.ext.Provider;

/** Sends the {@link ContentTag} of what can be saved with an {@code If-Match}. */
@Provider
class ContentTagFilter implements ContainerResponseFilter {

    /** Saved as a whole list, so the list has the tag; that of the rooms or stays has none. */
    private static final Set<Type> SAVED_AS_LIST = Set.of(MenuItemConfigEntryDto.class, ActionCardDto.class,
            WidgetConfigDto.class);

    @Override
    public void filter(ContainerRequestContext request, ContainerResponseContext response) {
        Object entity = response.getEntity();
        if (entity instanceof PropertyDto || entity instanceof RoomDto || entity instanceof StayDto
                || entity instanceof DeviceDto || entity instanceof RoomCardsDto || entity instanceof RoomWidgetsDto
                || isSavedAsList(response.getEntityType())) {
            response.getHeaders().putSingle(HttpHeaders.ETAG, ContentTag.of(entity));
        }
    }

    private static boolean isSavedAsList(Type type) {
        return type instanceof ParameterizedType list && list.getRawType() == List.class
                && SAVED_AS_LIST.contains(list.getActualTypeArguments()[0]);
    }
}

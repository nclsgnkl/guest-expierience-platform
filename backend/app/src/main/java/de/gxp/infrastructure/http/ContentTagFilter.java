package de.gxp.infrastructure.http;

import de.gxp.api.model.DeviceDto;
import de.gxp.api.model.PropertyDto;
import de.gxp.api.model.RoomDto;
import de.gxp.api.model.StayDto;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.container.ContainerResponseContext;
import jakarta.ws.rs.container.ContainerResponseFilter;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.ext.Provider;

/** Sends the {@link ContentTag} of what can be saved with an {@code If-Match}. */
@Provider
class ContentTagFilter implements ContainerResponseFilter {

    @Override
    public void filter(ContainerRequestContext request, ContainerResponseContext response) {
        Object entity = response.getEntity();
        if (entity instanceof PropertyDto || entity instanceof RoomDto || entity instanceof StayDto
                || entity instanceof DeviceDto) {
            response.getHeaders().putSingle(HttpHeaders.ETAG, ContentTag.of(entity));
        }
    }
}

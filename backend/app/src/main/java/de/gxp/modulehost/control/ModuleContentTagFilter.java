package de.gxp.modulehost.control;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import de.gxp.infrastructure.http.ContentTag;
import de.gxp.modulespi.SectionModule;
import io.quarkus.arc.All;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.container.ContainerResponseContext;
import jakarta.ws.rs.container.ContainerResponseFilter;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.ext.Provider;

/** Sends the {@link ContentTag} with the content of a module, for {@link ModuleContentControl} to check. */
@Provider
class ModuleContentTagFilter implements ContainerResponseFilter {

    private final Set<Class<?>> contents;

    ModuleContentTagFilter(@All List<SectionModule<?>> modules) {
        this.contents = modules.stream().map(SectionModule::contentClass).collect(Collectors.toUnmodifiableSet());
    }

    @Override
    public void filter(ContainerRequestContext request, ContainerResponseContext response) {
        if (response.getEntity() != null && contents.contains(response.getEntity().getClass())) {
            response.getHeaders().putSingle(HttpHeaders.ETAG, ContentTag.of(response.getEntity()));
        }
    }
}

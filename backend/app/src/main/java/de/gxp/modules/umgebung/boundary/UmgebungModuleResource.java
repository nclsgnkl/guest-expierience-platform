package de.gxp.modules.umgebung.boundary;

import java.util.List;

import org.jboss.resteasy.reactive.ResponseStatus;

import de.gxp.api.ManagerModuleUmgebungApi;
import de.gxp.api.model.UmgebungCategoryCountDto;
import de.gxp.api.model.UmgebungModuleContentDto;
import de.gxp.api.model.UmgebungPlaceHitDto;
import de.gxp.api.model.UmgebungStateDto;
import de.gxp.api.model.UmgebungVanishedPlaceDto;
import de.gxp.modules.umgebung.control.UmgebungModuleControl;
import jakarta.annotation.security.RolesAllowed;

/** Boundary: manager access to the {@code umgebung} module. */
@RolesAllowed("admin")
public class UmgebungModuleResource implements ManagerModuleUmgebungApi {

    private final UmgebungModuleControl umgebungModuleControl;

    UmgebungModuleResource(UmgebungModuleControl umgebungModuleControl) {
        this.umgebungModuleControl = umgebungModuleControl;
    }

    @Override
    public UmgebungModuleContentDto getUmgebungModuleContent() {
        return umgebungModuleControl.get();
    }

    @Override
    public UmgebungModuleContentDto updateUmgebungModuleContent(UmgebungModuleContentDto umgebungModuleContentDto) {
        return umgebungModuleControl.replace(umgebungModuleContentDto);
    }

    @Override
    public List<UmgebungPlaceHitDto> searchUmgebungPlaces(String query) {
        return umgebungModuleControl.search(query);
    }

    @Override
    public List<UmgebungCategoryCountDto> getUmgebungCategoryCounts() {
        return umgebungModuleControl.counts();
    }

    @Override
    public List<UmgebungVanishedPlaceDto> getVanishedUmgebungPlaces() {
        return umgebungModuleControl.vanished();
    }

    @Override
    public UmgebungStateDto getUmgebungState() {
        return umgebungModuleControl.state();
    }

    @Override
    @ResponseStatus(202)
    public UmgebungStateDto startUmgebungUpdate() {
        return umgebungModuleControl.update();
    }
}

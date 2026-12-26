package de.gxp.modules.surroundings.boundary;

import java.util.List;

import org.jboss.resteasy.reactive.ResponseStatus;

import de.gxp.api.ManagerModuleSurroundingsApi;
import de.gxp.api.model.SurroundingsMapPlaceDto;
import de.gxp.api.model.SurroundingsModuleContentDto;
import de.gxp.api.model.SurroundingsStateDto;
import de.gxp.modules.surroundings.control.SurroundingsModuleControl;
import jakarta.annotation.security.RolesAllowed;

/** Boundary: manager access to the {@code surroundings} module. */
@RolesAllowed("admin")
public class SurroundingsModuleResource implements ManagerModuleSurroundingsApi {

    private final SurroundingsModuleControl surroundingsModuleControl;

    SurroundingsModuleResource(SurroundingsModuleControl surroundingsModuleControl) {
        this.surroundingsModuleControl = surroundingsModuleControl;
    }

    @Override
    public SurroundingsModuleContentDto getSurroundingsModuleContent() {
        return surroundingsModuleControl.get();
    }

    @Override
    public SurroundingsModuleContentDto updateSurroundingsModuleContent(
            SurroundingsModuleContentDto surroundingsModuleContentDto,
            String ifMatch) {
        return surroundingsModuleControl.replace(surroundingsModuleContentDto, ifMatch);
    }

    @Override
    public List<SurroundingsMapPlaceDto> searchSurroundingsPlaces(String query, String category) {
        return surroundingsModuleControl.search(query, category);
    }

    @Override
    public List<SurroundingsMapPlaceDto> getAdoptedSurroundingsPlaces() {
        return surroundingsModuleControl.adopted();
    }

    @Override
    public SurroundingsStateDto getSurroundingsState() {
        return surroundingsModuleControl.state();
    }

    @Override
    @ResponseStatus(202)
    public SurroundingsStateDto startSurroundingsUpdate() {
        return surroundingsModuleControl.update();
    }
}

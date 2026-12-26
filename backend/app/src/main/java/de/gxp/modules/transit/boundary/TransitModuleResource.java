package de.gxp.modules.transit.boundary;

import java.util.List;

import de.gxp.api.ManagerModuleTransitApi;
import de.gxp.api.model.TransitLiveDto;
import de.gxp.api.model.TransitModuleContentDto;
import de.gxp.api.model.TransitStopDto;
import de.gxp.api.model.TransitTimetableStatusDto;
import de.gxp.modules.transit.control.TransitModuleControl;
import jakarta.annotation.security.RolesAllowed;

/** Boundary: manager access to the {@code transit} module. */
@RolesAllowed("admin")
public class TransitModuleResource implements ManagerModuleTransitApi {

    private final TransitModuleControl transitModuleControl;

    TransitModuleResource(TransitModuleControl transitModuleControl) {
        this.transitModuleControl = transitModuleControl;
    }

    @Override
    public TransitModuleContentDto getTransitModuleContent() {
        return transitModuleControl.get();
    }

    @Override
    public TransitModuleContentDto updateTransitModuleContent(TransitModuleContentDto transitModuleContentDto,
            String ifMatch) {
        return transitModuleControl.replace(transitModuleContentDto, ifMatch);
    }

    @Override
    public List<TransitStopDto> searchTransitStops(String query, String region) {
        return transitModuleControl.search(query, region);
    }

    @Override
    public TransitLiveDto getTransitPreview() {
        return transitModuleControl.preview();
    }

    @Override
    public TransitTimetableStatusDto getTransitTimetableStatus() {
        return transitModuleControl.status();
    }
}

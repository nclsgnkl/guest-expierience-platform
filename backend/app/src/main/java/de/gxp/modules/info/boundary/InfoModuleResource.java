package de.gxp.modules.info.boundary;

import de.gxp.api.ManagerModuleInfoApi;
import de.gxp.api.model.InfoModuleContentDto;
import de.gxp.modules.info.control.InfoModuleControl;
import jakarta.annotation.security.RolesAllowed;

/** Boundary: manager access to the {@code info} module's content. */
@RolesAllowed("admin")
public class InfoModuleResource implements ManagerModuleInfoApi {

    private final InfoModuleControl infoModuleControl;

    InfoModuleResource(InfoModuleControl infoModuleControl) {
        this.infoModuleControl = infoModuleControl;
    }

    @Override
    public InfoModuleContentDto getInfoModuleContent() {
        return infoModuleControl.get();
    }

    @Override
    public InfoModuleContentDto updateInfoModuleContent(InfoModuleContentDto infoModuleContentDto, String ifMatch) {
        return infoModuleControl.replace(infoModuleContentDto, ifMatch);
    }
}

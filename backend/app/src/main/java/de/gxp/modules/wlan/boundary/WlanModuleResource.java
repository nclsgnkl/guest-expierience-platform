package de.gxp.modules.wlan.boundary;

import de.gxp.api.ManagerModuleWlanApi;
import de.gxp.api.model.WlanModuleContentDto;
import de.gxp.modules.wlan.control.WlanModuleControl;
import jakarta.annotation.security.RolesAllowed;

/** Boundary: manager access to the {@code wlan} module's content. */
@RolesAllowed("admin")
public class WlanModuleResource implements ManagerModuleWlanApi {

    private final WlanModuleControl wlanModuleControl;

    WlanModuleResource(WlanModuleControl wlanModuleControl) {
        this.wlanModuleControl = wlanModuleControl;
    }

    @Override
    public WlanModuleContentDto getWlanModuleContent() {
        return wlanModuleControl.get();
    }

    @Override
    public WlanModuleContentDto updateWlanModuleContent(WlanModuleContentDto wlanModuleContentDto, String ifMatch) {
        return wlanModuleControl.replace(wlanModuleContentDto, ifMatch);
    }
}

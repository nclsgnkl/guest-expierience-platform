package de.gxp.guest.boundary;

import java.io.File;
import java.util.List;
import java.util.Map;

import de.gxp.api.GuestApi;
import de.gxp.api.model.GuestContent;
import de.gxp.api.model.GuestPreferencesUpdate;
import de.gxp.api.model.GuestWidgetSettings;
import de.gxp.api.model.GuestWidgetSettingsUpdate;
import de.gxp.guest.control.GuestControl;
import jakarta.annotation.security.RolesAllowed;

/**
 * Boundary — JAX-RS adapter over the generated {@link GuestApi} (tag
 * {@code guest}, bearer token of a device or, for reading, of a preview). Every
 * method body is ONE delegating line. No method carries a room/stay/device
 * parameter — checkable on the contract itself.
 */
public class GuestResource implements GuestApi {

    private final GuestControl guestControl;

    GuestResource(GuestControl guestControl) {
        this.guestControl = guestControl;
    }

    @Override
    @RolesAllowed({ "device", "preview" })
    public File getGuestAsset(Long assetId, String ifNoneMatch) {
        return guestControl.asset(assetId, ifNoneMatch);
    }

    @Override
    @RolesAllowed({ "device", "preview" })
    public GuestContent getGuestContent(String ifNoneMatch) {
        return guestControl.content(ifNoneMatch);
    }

    @Override
    @RolesAllowed({ "device", "preview" })
    public Map<String, Object> getGuestModuleData(String key, List<String> filter) {
        return guestControl.moduleData(key, filter);
    }

    @Override
    @RolesAllowed({ "device", "preview" })
    public File getGuestModuleFile(String key, String version, String name) {
        return guestControl.moduleFile(key, version, name);
    }

    @Override
    @RolesAllowed({ "device", "preview" })
    public Map<String, Object> getGuestWidgetData(String module, String widget) {
        return guestControl.widgetData(module, widget);
    }

    @Override
    @RolesAllowed("device")
    public void putGuestPreferences(GuestPreferencesUpdate guestPreferencesUpdate) {
        guestControl.writePreferences(guestPreferencesUpdate);
    }

    @Override
    @RolesAllowed({ "device", "preview" })
    public GuestWidgetSettings getGuestWidgetSettings(String module, String widget) {
        return guestControl.widgetSettings(module, widget);
    }

    @Override
    @RolesAllowed("device")
    public void putGuestWidgetSettings(String module, String widget,
            GuestWidgetSettingsUpdate guestWidgetSettingsUpdate) {
        guestControl.writeWidgetSettings(module, widget, guestWidgetSettingsUpdate);
    }
}

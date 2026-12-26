package de.gxp.menu.boundary;

import java.util.List;

import de.gxp.api.ManagerMenuApi;
import de.gxp.api.model.ActionCardDto;
import de.gxp.api.model.HomeCatalogueDto;
import de.gxp.api.model.MenuItemConfigEntryDto;
import de.gxp.api.model.MenuItemDefinitionDto;
import de.gxp.api.model.RoomCardsDto;
import de.gxp.api.model.RoomOverridesDto;
import de.gxp.api.model.RoomWidgetsDto;
import de.gxp.api.model.WidgetConfigDto;
import de.gxp.menu.control.MenuControl;
import jakarta.annotation.security.RolesAllowed;

/**
 * Boundary — JAX-RS adapter over the generated {@link ManagerMenuApi}.
 * Every method body is ONE delegating line (spec §4, binding);
 * {@code null} is the Control's property-scope marker.
 */
@RolesAllowed("admin")
public class MenuResource implements ManagerMenuApi {

    private final MenuControl menuControl;

    MenuResource(MenuControl menuControl) {
        this.menuControl = menuControl;
    }

    @Override
    public List<ActionCardDto> getActionCards() {
        return menuControl.getCards(null);
    }

    @Override
    public HomeCatalogueDto getHomeCatalogue() {
        return menuControl.getHomeCatalogue();
    }

    @Override
    public List<MenuItemDefinitionDto> getMenuCatalogue() {
        return menuControl.getCatalogue();
    }

    @Override
    public List<MenuItemConfigEntryDto> getMenuConfig() {
        return menuControl.getConfig(null);
    }

    @Override
    public List<ActionCardDto> getRoomActionCards(Long roomId) {
        return menuControl.getCards(roomId);
    }

    @Override
    public List<MenuItemConfigEntryDto> getRoomMenuConfig(Long roomId) {
        return menuControl.getConfig(roomId);
    }

    @Override
    public RoomCardsDto getRoomOwnCards(Long roomId) {
        return menuControl.getOwnCards(roomId);
    }

    @Override
    public RoomWidgetsDto getRoomOwnWidgets(Long roomId) {
        return menuControl.getOwnWidgets(roomId);
    }

    @Override
    public List<WidgetConfigDto> getRoomWidgets(Long roomId) {
        return menuControl.getWidgets(roomId);
    }

    @Override
    public List<WidgetConfigDto> getWidgets() {
        return menuControl.getWidgets(null);
    }

    @Override
    public List<RoomOverridesDto> listRoomOverrides() {
        return menuControl.getRoomOverrides();
    }

    @Override
    public List<ActionCardDto> updateActionCards(List<ActionCardDto> actionCardDto, String ifMatch) {
        return menuControl.putCards(null, actionCardDto, ifMatch);
    }

    @Override
    public List<MenuItemConfigEntryDto> updateMenuConfig(List<MenuItemConfigEntryDto> menuItemConfigEntryDto,
            String ifMatch) {
        return menuControl.putConfig(null, menuItemConfigEntryDto, ifMatch);
    }

    @Override
    public List<ActionCardDto> updateRoomActionCards(Long roomId, List<ActionCardDto> actionCardDto, String ifMatch) {
        return menuControl.putCards(roomId, actionCardDto, ifMatch);
    }

    @Override
    public List<MenuItemConfigEntryDto> updateRoomMenuConfig(Long roomId,
            List<MenuItemConfigEntryDto> menuItemConfigEntryDto, String ifMatch) {
        return menuControl.putConfig(roomId, menuItemConfigEntryDto, ifMatch);
    }

    @Override
    public RoomCardsDto updateRoomOwnCards(Long roomId, RoomCardsDto roomCardsDto, String ifMatch) {
        return menuControl.putOwnCards(roomId, roomCardsDto, ifMatch);
    }

    @Override
    public RoomWidgetsDto updateRoomOwnWidgets(Long roomId, RoomWidgetsDto roomWidgetsDto, String ifMatch) {
        return menuControl.putOwnWidgets(roomId, roomWidgetsDto, ifMatch);
    }

    @Override
    public List<WidgetConfigDto> updateRoomWidgets(Long roomId, List<WidgetConfigDto> widgetConfigDto, String ifMatch) {
        return menuControl.putWidgets(roomId, widgetConfigDto, ifMatch);
    }

    @Override
    public List<WidgetConfigDto> updateWidgets(List<WidgetConfigDto> widgetConfigDto, String ifMatch) {
        return menuControl.putWidgets(null, widgetConfigDto, ifMatch);
    }
}

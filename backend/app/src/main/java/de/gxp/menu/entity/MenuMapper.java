package de.gxp.menu.entity;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import de.gxp.api.model.ActionCardDto;
import de.gxp.api.model.HomeCardDto;
import de.gxp.api.model.HomeWidgetDto;
import de.gxp.api.model.MenuItemConfigEntryDto;
import de.gxp.api.model.MenuItemDefinitionDto;
import de.gxp.api.model.MenuItemUseDto;
import de.gxp.api.model.SectionContent;
import de.gxp.api.model.WidgetConfigDto;
import de.gxp.api.model.WidgetFieldDto;
import de.gxp.infrastructure.json.FieldValues;
import de.gxp.modulespi.HomeCard;
import de.gxp.modulespi.HomeWidget;

/**
 * Hand-written mappers (spec §4) — static, no mapping framework. Public only
 * because {@code de.gxp.menu.control} invokes them; they are still
 * {@code de.gxp.menu} internals.
 */
public final class MenuMapper {

    private MenuMapper() {
    }

    public static MenuItemDefinitionDto toDto(MenuItemDefinition definition,
            List<MenuItemDefinitionTranslation> translations, boolean mandatory, SectionContent content,
            List<MenuItemUseDto> usedBy) {
        Map<String, String> label = new LinkedHashMap<>();
        for (MenuItemDefinitionTranslation translation : translations) {
            if (translation.key.equals(definition.key)) {
                label.put(translation.language, translation.label);
            }
        }
        return new MenuItemDefinitionDto()
                .key(definition.key)
                .route(definition.route)
                .defaultIcon(definition.defaultIcon)
                .defaultSortIndex(definition.defaultSortIndex)
                .label(label)
                .introducedRelease(definition.introducedRelease)
                .mandatory(mandatory)
                .content(content)
                .usedBy(usedBy);
    }

    public static MenuItemConfigEntryDto toDto(MenuItemConfig config, List<MenuItemConfigTranslation> translations) {
        Map<String, String> label = new LinkedHashMap<>();
        for (MenuItemConfigTranslation translation : translations) {
            if (translation.configId.equals(config.id)) {
                label.put(translation.language, translation.label);
            }
        }
        return new MenuItemConfigEntryDto()
                .menuItemKey(config.menuItemKey)
                .enabled(config.enabled)
                .sortIndex(config.sortIndex)
                .iconOverride(config.iconOverride)
                .label(label.isEmpty() ? null : label);
    }

    public static MenuItemConfig toEntity(MenuItemConfigEntryDto dto, Long roomId) {
        MenuItemConfig config = new MenuItemConfig();
        config.menuItemKey = dto.getMenuItemKey();
        config.roomId = roomId;
        config.enabled = dto.getEnabled();
        config.sortIndex = dto.getSortIndex();
        config.iconOverride = dto.getIconOverride();
        return config;
    }

    /** An empty name counts as none, like one that is left out. */
    public static List<MenuItemConfigTranslation> toTranslations(MenuItemConfigEntryDto dto) {
        List<MenuItemConfigTranslation> rows = new ArrayList<>();
        if (dto.getLabel() != null) {
            for (Map.Entry<String, String> entry : dto.getLabel().entrySet()) {
                if (entry.getValue() == null || entry.getValue().isBlank()) {
                    continue;
                }
                MenuItemConfigTranslation row = new MenuItemConfigTranslation();
                row.language = entry.getKey();
                row.label = entry.getValue();
                rows.add(row);
            }
        }
        return rows;
    }

    public static ActionCardDto toDto(ActionCardConfig card) {
        return new ActionCardDto().module(card.moduleKey).card(card.cardKey);
    }

    public static MenuItemUseDto toUse(ActionCardConfig card) {
        return new MenuItemUseDto().kind(MenuItemUseDto.KindEnum.CARD).name(card.cardKey).roomId(card.roomId);
    }

    public static MenuItemUseDto toUse(WidgetConfig widget) {
        return new MenuItemUseDto().kind(MenuItemUseDto.KindEnum.WIDGET).name(widget.widgetKey)
                .roomId(widget.roomId);
    }

    public static ActionCardConfig toEntity(ActionCardDto dto, Long roomId, int sortIndex) {
        ActionCardConfig card = new ActionCardConfig();
        card.roomId = roomId;
        card.sortIndex = sortIndex;
        card.moduleKey = dto.getModule();
        card.cardKey = dto.getCard();
        return card;
    }

    public static HomeCardDto toDto(String module, HomeCard card) {
        return new HomeCardDto()
                .module(module)
                .card(card.key())
                .icon(card.icon())
                .title(card.title())
                .description(card.description());
    }

    public static WidgetConfigDto toDto(WidgetConfig widget) {
        return new WidgetConfigDto()
                .module(widget.moduleKey)
                .widget(widget.widgetKey)
                .settings(FieldValues.read(widget.settings));
    }

    public static WidgetConfig toEntity(WidgetConfigDto dto, Long roomId, int sortIndex) {
        WidgetConfig widget = new WidgetConfig();
        widget.roomId = roomId;
        widget.sortIndex = sortIndex;
        widget.moduleKey = dto.getModule();
        widget.widgetKey = dto.getWidget();
        widget.settings = FieldValues.write(dto.getSettings() == null ? Map.of() : dto.getSettings());
        return widget;
    }

    public static HomeWidgetDto toDto(String module, HomeWidget widget, List<WidgetFieldDto> fields) {
        return new HomeWidgetDto().module(module).widget(widget.key()).title(widget.title()).fields(fields);
    }
}

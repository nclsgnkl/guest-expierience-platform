package de.gxp.asset.control;

import java.util.Map;

import de.gxp.api.model.AssetUseDto;
import de.gxp.api.model.AssetUsePlace;

/**
 * One place that shows an image.
 *
 * @param reference what the refusal to delete the image calls it
 * @param roomId    and {@code roomName}: only for a room
 * @param module    and {@code moduleLabel}, its shipped name by language: only for a module
 */
record AssetUse(long assetId, AssetUsePlace place, String reference, Long roomId, String roomName, String module,
        Map<String, String> moduleLabel) {

    AssetUseDto toDto() {
        return new AssetUseDto().place(place).roomId(roomId).roomName(roomName).module(module)
                .moduleLabel(moduleLabel);
    }
}

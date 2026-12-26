package de.gxp.guest.boundary;

import de.gxp.api.ManagerPreviewApi;
import de.gxp.api.model.RoomPreview;
import de.gxp.api.model.RoomPreviewRequest;
import de.gxp.guest.control.PreviewControl;
import jakarta.annotation.security.RolesAllowed;

/** Boundary of the {@code manager-preview} operations. */
@RolesAllowed("admin")
public class PreviewResource implements ManagerPreviewApi {

    private final PreviewControl previewControl;

    PreviewResource(PreviewControl previewControl) {
        this.previewControl = previewControl;
    }

    @Override
    public RoomPreview startRoomPreview(Long roomId, RoomPreviewRequest roomPreviewRequest) {
        return previewControl.start(roomId, roomPreviewRequest);
    }
}

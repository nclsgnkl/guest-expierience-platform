package de.gxp.guest.control;

import de.gxp.api.model.RoomPreview;
import de.gxp.api.model.RoomPreviewRequest;
import de.gxp.api.model.StayDto;
import de.gxp.auth.control.AuthControl;
import de.gxp.room.control.RoomControl;
import de.gxp.stay.control.StayControl;
import jakarta.enterprise.context.ApplicationScoped;

/** Lets a manager look at the guest screen of a room. Writes nothing, so nothing is audited. */
@ApplicationScoped
public class PreviewControl {

    private final RoomControl roomControl;
    private final StayControl stayControl;
    private final AuthControl authControl;

    PreviewControl(RoomControl roomControl, StayControl stayControl, AuthControl authControl) {
        this.roomControl = roomControl;
        this.stayControl = stayControl;
        this.authControl = authControl;
    }

    public RoomPreview start(long roomId, RoomPreviewRequest request) {
        roomControl.requireExists(roomId);
        StayDto stay = stayControl.activeStayOf(roomId);
        return new RoomPreview()
                .token(authControl.startPreview(roomId, request.getExampleGuest()))
                .currentGuest(stay == null ? null : stay.getDisplayName());
    }
}

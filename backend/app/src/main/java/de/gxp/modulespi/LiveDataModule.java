package de.gxp.modulespi;

import java.util.Map;

/** A module whose section also shows data that changes by itself; kiosks ask for it while it is open. */
public interface LiveDataModule<C> extends SectionModule<C> {

    /**
     * The current data for the kiosk, or {@code null} when the content is not
     * configured. Every guest device can call this at any rate, so a module
     * limits its own outbound requests. Never called inside a transaction.
     *
     * @param filter what the guest narrows the data to, by name; empty for all
     *               of it. Untrusted: a name or value the module does not accept
     *               is an {@code ApiErrors.badRequest} that does not quote it.
     * @param places what other modules offer in this room; asked only when used
     */
    Object liveData(C content, Map<String, String> filter, RoomPlaces places);
}

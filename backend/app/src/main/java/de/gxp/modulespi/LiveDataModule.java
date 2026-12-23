package de.gxp.modulespi;

/** A module whose section also shows data that changes by itself; kiosks ask for it while it is open. */
public interface LiveDataModule<C> extends SectionModule<C> {

    /**
     * The current data for the kiosk, or {@code null} when the content is not
     * configured. Every guest device can call this at any rate, so a module
     * limits its own outbound requests. Never called inside a transaction.
     */
    Object liveData(C content);
}

package de.gxp.modulespi;

import java.util.List;

/** A module with widgets for the home screen; kiosks ask for their data while it shows. */
public interface WidgetModule<C> extends SectionModule<C> {

    /**
     * The widgets a manager can choose from; each leads to the module's section.
     * The same for every property: it does not depend on the stored content. A
     * widget the host cannot use is left out.
     */
    List<HomeWidget> widgets();

    /**
     * The current data of one of {@link #widgets}, or {@code null} when the content
     * is not configured. Every guest device can call this at any rate, so a module
     * limits its own outbound requests. Never called inside a transaction.
     *
     * @param widget the key of an offered widget
     */
    Object widgetData(C content, String widget);
}

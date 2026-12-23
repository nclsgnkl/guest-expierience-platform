package de.gxp.modulespi;

import java.util.List;

/** A module with something to offer for the home screen, next to being a {@link SectionModule}. */
public interface HomeModule {

    /**
     * The cards a manager can choose from; each leads to the module's section. The
     * same for every property: it does not depend on the stored content. A card the
     * host cannot use is left out.
     */
    List<HomeCard> cards();
}

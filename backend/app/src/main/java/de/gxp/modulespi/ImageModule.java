package de.gxp.modulespi;

import java.util.Set;

/**
 * A module whose content names uploaded images by their asset ids. The host stores
 * such content only when each image exists and has the kind {@code PLACE}, and
 * keeps them from being deleted while the content names them.
 */
public interface ImageModule<C> extends SectionModule<C> {

    /** Every image the content names, also those no guest sees at the moment. */
    Set<Long> images(C content);

    /**
     * Those of {@link #images} the guest view names; guests get no other. Called for
     * each image a kiosk asks for, inside a transaction: it answers from what the
     * box has stored.
     */
    Set<Long> guestImages(C content);
}

package de.gxp.modulespi;

/** A module with files of its own that the kiosk fetches one by one, such as map tiles. */
public interface FileModule<C> extends SectionModule<C> {

    /**
     * One file, or {@code null} when there is none by this name or the version is not
     * the current one. A kiosk keeps a file for long and never asks again under the
     * same version, so what a file holds may only change with it. Kiosks ask for
     * dozens at once, inside a transaction: it answers from what the box has stored.
     *
     * @param version the one the module hands out in its guest view
     * @param name    untrusted: letters, digits, dots, dashes and underscores, not
     *                starting with a sign
     */
    ModuleFile file(C content, String version, String name);
}

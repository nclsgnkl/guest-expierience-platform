package de.gxp.modulespi;

import java.util.Optional;

/** The content of a module, implemented by the host. A module passes itself. */
public interface ModuleContentStore {

    /**
     * Empty when nothing is stored; content that cannot be read answers
     * {@code 409 module-content-unreadable}.
     */
    <C> Optional<C> read(SectionModule<C> module);

    /**
     * Replaces the content and records the change. Validate before calling; only what
     * an {@link ImageModule} names is checked here and answers {@code 400}.
     *
     * @param ifMatch the header of the request, {@code null} without one: when it names another
     *                version than the stored one, this answers {@code 412} and writes nothing
     */
    <C> void write(SectionModule<C> module, C content, String ifMatch);
}

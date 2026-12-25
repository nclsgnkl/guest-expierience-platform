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
     */
    <C> void write(SectionModule<C> module, C content);
}

package de.gxp.modulespi;

/** A module with work of its own once a night, next to being a {@link SectionModule}. */
public interface NightlyModule {

    /** Must return quickly: long work goes to the module's own thread. */
    void runNightly();
}

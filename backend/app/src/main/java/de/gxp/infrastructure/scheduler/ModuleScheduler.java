package de.gxp.infrastructure.scheduler;

import org.jboss.logging.Logger;

import de.gxp.modulehost.control.ModuleHostControl;
import io.quarkus.scheduler.Scheduled;
import jakarta.enterprise.context.ApplicationScoped;

/** The nightly work of the section modules. */
@ApplicationScoped
class ModuleScheduler {

    private static final Logger LOG = Logger.getLogger(ModuleScheduler.class);

    private final ModuleHostControl moduleHostControl;

    ModuleScheduler(ModuleHostControl moduleHostControl) {
        this.moduleHostControl = moduleHostControl;
    }

    /** Daily at 03:00 local time: a new timetable build is published by then. */
    @Scheduled(cron = "0 0 3 * * ?", concurrentExecution = Scheduled.ConcurrentExecution.SKIP)
    void runModuleNightlyWork() {
        try {
            moduleHostControl.runNightly();
        } catch (RuntimeException e) {
            LOG.warnf("Nightly module work failed: %s", e.getClass().getName());
        }
    }
}

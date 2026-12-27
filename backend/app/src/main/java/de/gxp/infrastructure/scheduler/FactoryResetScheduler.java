package de.gxp.infrastructure.scheduler;

import org.jboss.logging.Logger;

import de.gxp.factoryreset.control.FactoryResetControl;
import io.quarkus.scheduler.Scheduled;
import jakarta.enterprise.context.ApplicationScoped;

/** Notes that a reset has failed, where the start itself could not, for example on a full disk. */
@ApplicationScoped
class FactoryResetScheduler {

    private static final Logger LOG = Logger.getLogger(FactoryResetScheduler.class);

    private final FactoryResetControl factoryResetControl;

    FactoryResetScheduler(FactoryResetControl factoryResetControl) {
        this.factoryResetControl = factoryResetControl;
    }

    /** Every minute: a restart before it is noted would carry the reset out after all. */
    @Scheduled(cron = "0 * * * * ?", concurrentExecution = Scheduled.ConcurrentExecution.SKIP)
    void abandonLeftBehind() {
        try {
            factoryResetControl.abandonLeftBehind();
        } catch (RuntimeException e) {
            LOG.warnf("Noting a failed factory reset failed: %s", e.getClass().getName());
        }
    }
}

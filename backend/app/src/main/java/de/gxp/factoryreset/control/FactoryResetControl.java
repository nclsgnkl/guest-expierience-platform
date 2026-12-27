package de.gxp.factoryreset.control;

import java.nio.file.Path;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.flywaydb.core.Flyway;
import org.jboss.logging.Logger;

import de.gxp.api.model.FactoryResetDto;
import de.gxp.api.model.FactoryResetState;
import de.gxp.api.model.PasswordConfirmationRequest;
import de.gxp.auth.control.AuthControl;
import de.gxp.factoryreset.entity.FactoryResetRequest;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.infrastructure.http.ClientAttribution;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.runtime.StartupEvent;
import jakarta.annotation.Priority;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.ws.rs.WebApplicationException;

/**
 * Control: takes the request for a reset to factory settings, ends the process, and carries the
 * reset out when the box starts again.
 */
@ApplicationScoped
public class FactoryResetControl {

    private static final Logger LOG = Logger.getLogger(FactoryResetControl.class);

    private final FactoryReset reset;
    private final FactoryResetRepository repository;
    private final AuthControl authControl;
    private final ClientAttribution clientAttribution;
    private final Restart restart;

    FactoryResetControl(FactoryResetRepository repository, AuthControl authControl,
            ClientAttribution clientAttribution, Restart restart, Flyway flyway,
            @ConfigProperty(name = "quarkus.datasource.jdbc.url") String url,
            @ConfigProperty(name = "quarkus.datasource.username") String username,
            @ConfigProperty(name = "quarkus.datasource.password") String password) {
        this.repository = repository;
        this.authControl = authControl;
        this.clientAttribution = clientAttribution;
        this.restart = restart;
        this.reset = new FactoryReset(flyway.getConfiguration(), url, username, password,
                Path.of(System.getProperty("java.io.tmpdir")), FactoryReset.LOCK_TIMEOUT);
    }

    /**
     * After the migrations and before everything else that starts: the scheduler (priority 0), the
     * first account, the modules. None of them may write while the tables are exchanged.
     */
    void onStart(@Observes @Priority(Integer.MIN_VALUE) StartupEvent event) {
        reset.runIfRequested();
    }

    // The four below hold the monitor until their transaction has ended, which @Transactional
    // would not: nobody may dismiss a request between its commit and the end of the process.

    /**
     * A request that is still there although this process has not taken it comes from a start that
     * could not even note its failure, for example on a full disk.
     */
    public synchronized FactoryResetDto state() {
        FactoryResetRequest row = QuarkusTransaction.requiringNew().call(repository::theRow);
        if (restart.pending()) {
            return new FactoryResetDto().state(FactoryResetState.REQUESTED);
        }
        if (row == null) {
            return new FactoryResetDto().state(FactoryResetState.NONE);
        }
        if (FactoryResetRequest.REQUESTED.equals(row.state)) {
            try {
                abandonLeftBehind();
            } catch (RuntimeException e) {
                LOG.errorf("Factory reset: noting the failure failed (%s)", e.getClass().getSimpleName());
            }
        }
        return new FactoryResetDto().state(FactoryResetState.FAILED);
    }

    /**
     * What is said to have failed must not take place at some later start. Tried every minute until
     * the database takes it; a request that this process has taken itself stays for the next start.
     */
    public synchronized void abandonLeftBehind() {
        if (!restart.pending()) {
            QuarkusTransaction.requiringNew().run(repository::markFailed);
        }
    }

    /**
     * Not audited: the log goes with the reset, which begins the new one with an entry; and one
     * that fails has changed nothing.
     */
    public FactoryResetDto request(PasswordConfirmationRequest confirmation) {
        ClientAttribution.Attribution attribution = clientAttribution.attribution();
        if (attribution.viaTrustedProxy()) {
            throw ApiErrors.forbidden("factory-reset-on-site-only", "A reset is only possible on site");
        }
        note(authControl.confirmPassword(confirmation.getPassword()), attribution.address());
        return new FactoryResetDto().state(FactoryResetState.REQUESTED);
    }

    private synchronized void note(long userId, String address) {
        if (restart.pending()) {
            FactoryResetRequest row = QuarkusTransaction.requiringNew().call(repository::theRow);
            if (row == null || row.userId != userId) {
                throw inProgress();
            }
            return;
        }
        QuarkusTransaction.requiringNew().run(() -> repository.replace(userId, address));
        restart.afterResponse();
    }

    public synchronized void dismiss() {
        if (restart.pending()) {
            throw inProgress();
        }
        QuarkusTransaction.requiringNew().run(repository::deleteAll);
    }

    private static WebApplicationException inProgress() {
        return ApiErrors.conflict("factory-reset-in-progress", "The box is about to restart and reset itself");
    }
}
